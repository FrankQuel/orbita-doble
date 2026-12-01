import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import { transaction } from '../database/index.js';
import { audit, HttpError, input } from '../middleware.js';
import { authenticator, checkPassword, hashPassword, normalizeRecovery, recoveryCodes, totpStep } from '../security/crypto.js';

const email = z.email('Introduce un correo válido.').max(254).transform((value) => value.toLowerCase());
const password = z.string().min(1, 'Introduce tu contraseña.').max(128);
const credentials = z.strictObject({ email, password });
const registration = credentials.extend({
  handle: z.string().trim().min(2, 'El alias debe tener al menos 2 caracteres.').max(24)
    .regex(/^[\p{L}\p{N} ._'-]+$/u, 'Usa letras, números o espacios en el alias.'),
  password: password.min(12, 'Elige una contraseña de 12 caracteres o más.'),
});
const onlyPassword = z.strictObject({ password });
const token = z.string().trim().regex(/^\d{6}$/, 'Introduce los 6 dígitos del autenticador.');
const factor = z.discriminatedUnion('method', [
  z.strictObject({ method: z.literal('totp'), code: token }),
  z.strictObject({ method: z.literal('recovery'),
    code: z.string().trim().regex(/^(?:[a-f\d]{5}-){3}[a-f\d]{5}$|^[a-f\d]{20}$/i, 'Revisa el formato del código de recuperación.') }),
]);

const publicUser = (row) => ({ id: row.user_id ?? row.id, handle: row.handle, email: row.email,
  mfa: Boolean(row.mfa ?? row.mfa_secret) });

export async function authRoutes(ctx) {
  const { db, crypto, guards, clock, runPassword } = ctx;
  const dummyHash = await hashPassword(randomUUID());
  const full = guards.requireStage('full');
  const pending = guards.requireStage('pending');
  const router = Router();
  const idLookup = db.prepare('SELECT * FROM users WHERE id=?');
  const clearSessions = db.prepare('DELETE FROM sessions WHERE user_id=?');
  const recoveryDigest = (id, code) => crypto.mac('recovery', id + ':' + normalizeRecovery(code));
  const resetEnrollment = db.prepare('DELETE FROM enrollments WHERE user_id=?');
  const rejectedFactor = () => new HttpError(401, 'BAD_FACTOR', 'Código no válido, vencido o ya utilizado.');

  function protectAccount(req, domain) {
    const id = req.identity.user_id;
    guards.limit(domain + '-ip', req.ip, 30, 15 * 60_000);
    guards.limit(domain + '-user', id, 6, 5 * 60_000, id);
  }

  async function verifyCurrentPassword(req, value) {
    const user = idLookup.get(req.identity.user_id);
    if (await runPassword(() => checkPassword(user.password_hash, value))) {
      if (guards.session(req)?.stage === 'full') return user;
      throw new HttpError(401, 'AUTH_REQUIRED', 'Vuelve a iniciar sesión.');
    }
    audit(db, clock(), 'password_rejected', user.id);
    throw new HttpError(401, 'BAD_PASSWORD', 'La contraseña no coincide.');
  }

  function consumeFactor(user, data, now) {
    if (!user?.mfa_secret) return false;
    if (data.method === 'recovery') {
      return db.prepare('UPDATE recovery_codes SET used_at=? WHERE user_id=? AND digest=? AND used_at IS NULL')
        .run(now, user.id, recoveryDigest(user.id, data.code)).changes === 1;
    }
    const totp = authenticator(user.email, crypto.decrypt(user.mfa_secret, user.id));
    const step = totpStep(totp, data.code, now, user.last_totp_step);
    if (step === null) return false;
    return db.prepare('UPDATE users SET last_totp_step=? WHERE id=? AND last_totp_step<?')
      .run(step, user.id, step).changes === 1;
  }

  router.get('/session', (req, res) => {
    const current = guards.session(req);
    res.json({ user: current?.stage === 'full' ? publicUser(current) : null, pending: current?.stage === 'pending' });
  });

  router.post('/register', async (req, res) => {
    guards.limit('registration-ip', req.ip, 10, 15 * 60_000);
    const data = input(registration, req.body);
    const id = randomUUID();
    const encoded = await runPassword(() => hashPassword(data.password));
    transaction(db, () => {
      const insert = db.prepare('INSERT INTO users (id,handle,email,password_hash,created_at) VALUES (?,?,?,?,?) ON CONFLICT(email) DO NOTHING')
        .run(id, data.handle, data.email, encoded, clock());
      if (!insert.changes) throw new HttpError(409, 'ACCOUNT_UNAVAILABLE', 'No se pudo registrar ese correo.');
      guards.issue(req, res, id, 'full');
      audit(db, clock(), 'registered', id);
    });
    res.status(201).json({ user: publicUser(idLookup.get(id)) });
  });

  router.post('/login', async (req, res) => {
    guards.limit('login-ip', req.ip, 25, 15 * 60_000);
    const data = input(credentials, req.body);
    guards.limit('login-account', data.email, 8, 5 * 60_000);
    const found = db.prepare('SELECT * FROM users WHERE email=?').get(data.email);
    const valid = await runPassword(() => checkPassword(found?.password_hash ?? dummyHash, data.password));
    if (!valid || !found) {
      audit(db, clock(), 'login_rejected', found?.id);
      throw new HttpError(401, 'BAD_CREDENTIALS', 'Correo o contraseña incorrectos.');
    }
    const user = idLookup.get(found.id);
    const next = user.mfa_secret ? 'pending' : 'full';
    transaction(db, () => {
      guards.issue(req, res, user.id, next);
      audit(db, clock(), next === 'pending' ? 'factor_requested' : 'signed_in', user.id);
    });
    res.json({ pending: next === 'pending', user: next === 'full' ? publicUser(user) : null });
  });

  router.post('/logout', (req, res) => {
    guards.revoke(req, res);
    res.json({ ok: true });
  });

  router.post('/mfa/login', pending, (req, res) => {
    protectAccount(req, 'factor-login');
    const data = input(factor, req.body);
    const id = req.identity.user_id;
    const user = idLookup.get(id);
    const allowed = transaction(db, () => {
      if (!guards.session(req) || !consumeFactor(user, data, clock())) return false;
      if (data.method === 'recovery') clearSessions.run(id);
      guards.issue(req, res, id, 'full');
      audit(db, clock(), 'signed_in_' + data.method, id);
      return true;
    });
    if (!allowed) {
      audit(db, clock(), 'factor_rejected', id);
      throw rejectedFactor();
    }
    res.json({ user: publicUser(user) });
  });

  router.get('/mfa/status', full, (req, res) => {
    const id = req.identity.user_id;
    const unused = db.prepare('SELECT count(*) AS count FROM recovery_codes WHERE user_id=? AND used_at IS NULL').get(id).count;
    res.json({ enabled: Boolean(req.identity.mfa), unused });
  });

  router.post('/mfa/enroll', full, async (req, res) => {
    protectAccount(req, 'factor-enroll');
    const data = input(onlyPassword, req.body);
    const user = await verifyCurrentPassword(req, data.password);
    if (user.mfa_secret) throw new HttpError(409, 'ALREADY_ENROLLED', 'El autenticador ya está activo.');
    const totp = authenticator(user.email);
    const manual = totp.secret.base32;
    const qr = await QRCode.toDataURL(totp.toString(), { width: 280, margin: 2, errorCorrectionLevel: 'M' });
    if (guards.session(req)?.stage !== 'full' || idLookup.get(user.id).mfa_secret) {
      throw new HttpError(409, 'AUTH_CHANGED', 'El estado de seguridad cambió. Vuelve a cargar.');
    }
    db.prepare('INSERT INTO enrollments VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET secret=excluded.secret, expires=excluded.expires')
      .run(user.id, crypto.encrypt(manual, user.id), clock() + 10 * 60_000);
    res.json({ qr, manual });
  });

  router.post('/mfa/confirm', full, (req, res) => {
    protectAccount(req, 'factor-confirm');
    const { code } = input(z.strictObject({ code: token }), req.body);
    const id = req.identity.user_id;
    const now = clock();
    const user = idLookup.get(id);
    const enrollment = db.prepare('SELECT * FROM enrollments WHERE user_id=? AND expires>?').get(id, now);
    if (!enrollment || user.mfa_secret) {
      throw new HttpError(409, 'ENROLLMENT_UNAVAILABLE', 'Inicia nuevamente la configuración.');
    }
    const totp = authenticator(user.email, crypto.decrypt(enrollment.secret, id));
    const step = totpStep(totp, code, now);
    if (step === null) {
      audit(db, now, 'enrollment_rejected', id);
      throw rejectedFactor();
    }
    const codes = recoveryCodes();
    transaction(db, () => {
      if (!guards.session(req) || !db.prepare('UPDATE users SET mfa_secret=?, last_totp_step=? WHERE id=? AND mfa_secret IS NULL')
        .run(enrollment.secret, step, id).changes) {
        throw new HttpError(409, 'AUTH_CHANGED', 'El estado de seguridad cambió.');
      }
      resetEnrollment.run(id);
      clearSessions.run(id);
      const store = db.prepare('INSERT INTO recovery_codes (user_id,digest) VALUES (?,?)');
      for (const value of codes) store.run(id, recoveryDigest(id, value));
      guards.issue(req, res, id, 'full');
      audit(db, now, 'mfa_enabled', id);
    });
    res.json({ user: publicUser(idLookup.get(id)), codes });
  });

  router.post('/mfa/reset', full, async (req, res) => {
    protectAccount(req, 'factor-reset');
    const { password: value, factor: supplied } = input(z.strictObject({ password, factor }), req.body);
    const user = await verifyCurrentPassword(req, value);
    const now = clock();
    const allowed = transaction(db, () => {
      if (!guards.session(req) || !consumeFactor(idLookup.get(user.id), supplied, now)) return false;
      db.prepare('UPDATE users SET mfa_secret=NULL, last_totp_step=-1 WHERE id=?').run(user.id);
      db.prepare('DELETE FROM recovery_codes WHERE user_id=?').run(user.id);
      clearSessions.run(user.id);
      resetEnrollment.run(user.id);
      guards.issue(req, res, user.id, 'full');
      audit(db, now, 'mfa_reset', user.id);
      return true;
    });
    if (!allowed) {
      audit(db, now, 'factor_rejected', user.id);
      throw rejectedFactor();
    }
    res.json({ user: publicUser(idLookup.get(user.id)) });
  });

  return router;
}
