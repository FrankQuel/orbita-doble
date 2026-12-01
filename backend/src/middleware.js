import { randomBytes } from 'node:crypto';
import { sha256 } from './security/crypto.js';

export class HttpError extends Error {
  constructor(status, code, message, retryAfter) {
    super(message);
    Object.assign(this, { status, code, retryAfter });
  }
}

export function input(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(400, 'INVALID_INPUT', result.error.issues[0]?.message ?? 'Datos no válidos.');
  }
  return result.data;
}

export function audit(db, at, kind, userId = null, resource = null) {
  db.prepare('INSERT INTO security_events (at,kind,user_id,resource) VALUES (?,?,?,?)').run(at, kind, userId, resource);
}

export function assertOwner(db, at, owner, requester, kind) {
  if (owner === requester) return;
  audit(db, at, kind, requester);
  throw new HttpError(404, 'PRIVATE_RESOURCE', 'Recurso no disponible para esta cuenta.');
}

export function createGuards({ db, config, crypto, clock }) {
  const name = config.secure ? '__Host-orbita' : 'orbita';
  const cookie = { httpOnly: true, sameSite: 'strict', secure: config.secure, path: '/' };
  const cookiePattern = new RegExp('(?:^|;\\s*)' + name + '=([A-Za-z0-9_-]{43})(?:;|$)');
  const lifetime = { pending: 5 * 60_000, full: 12 * 60 * 60_000 };

  function tokenDigest(req) {
    const value = cookiePattern.exec(req.headers.cookie ?? '')?.[1];
    return value ? sha256(value) : null;
  }

  function session(req) {
    const digest = tokenDigest(req);
    if (!digest) return null;
    return db.prepare('SELECT s.*, u.handle, u.email, u.mfa_secret IS NOT NULL AS mfa FROM sessions s JOIN users u ON u.id=s.user_id WHERE digest=? AND expires>?')
      .get(digest, clock());
  }

  function requireStage(stage) {
    return (req, _res, next) => {
      req.identity = session(req);
      if (req.identity?.stage !== stage) {
        throw new HttpError(401, 'AUTH_REQUIRED', stage === 'pending' ? 'Vuelve a iniciar sesión.' : 'Inicia sesión para continuar.');
      }
      next();
    };
  }

  function issue(req, res, userId, stage) {
    revoke(req);
    const token = randomBytes(32).toString('base64url');
    db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(sha256(token), userId, stage, clock() + lifetime[stage]);
    res.cookie(name, token, { ...cookie, maxAge: lifetime[stage] });
  }

  function revoke(req, res) {
    const digest = tokenDigest(req);
    if (digest) db.prepare('DELETE FROM sessions WHERE digest=?').run(digest);
    if (res) res.clearCookie(name, cookie);
  }

  function limit(scope, subject, count, windowMs, userId = null) {
    const now = clock();
    const digest = crypto.mac('rate-subject', String(subject));
    const row = db.prepare(`INSERT INTO rate_windows VALUES (?,?,?,1)
      ON CONFLICT(scope,subject) DO UPDATE SET
        hits=CASE WHEN reset_at<=? THEN 1 ELSE min(hits+1,?) END,
        reset_at=CASE WHEN reset_at<=? THEN excluded.reset_at ELSE reset_at END
      RETURNING hits, reset_at`).get(scope, digest, now + windowMs, now, count + 2, now);
    if (row.hits > count) {
      if (row.hits === count + 1) audit(db, now, 'rate_limited', userId, scope);
      throw new HttpError(429, 'RATE_LIMITED', 'Demasiados intentos. Espera para volver a probar.',
        Math.max(1, Math.ceil((row.reset_at - now) / 1000)));
    }
    return { remaining: count - row.hits, resetAt: row.reset_at };
  }

  return { session, requireStage, issue, revoke, limit };
}
