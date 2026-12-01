import { Router } from 'express';
import { z } from 'zod';
import { assertOwner, HttpError, input } from '../middleware.js';
import { authenticator, checkPassword, hashPassword, sha256, totpStep } from '../security/crypto.js';

const sampleText = z.string().min(1, 'Añade texto de prueba.').max(600);
const comparison = z.strictObject({ original: sampleText, modified: sampleText });

export function demoRoutes({ db, clock, crypto, guards, runPassword, games }) {
  const router = Router();
  router.use(guards.requireStage('full'));
  const identity = (req) => req.identity.user_id;

  router.get('/access/:mode', (req, res) => {
    if (!['allow', 'deny'].includes(req.params.mode)) throw new HttpError(400, 'INVALID_INPUT', 'Escenario no válido.');
    const id = identity(req);
    const owner = req.params.mode === 'allow' ? id : 'test-account';
    assertOwner(db, clock(), owner, id, 'demo_access_denied');
    res.json({ message: 'Lectura permitida', sample: 'Bitácora ficticia de la expedición.' });
  });

  router.post('/integrity', (req, res) => {
    const { original, modified } = input(comparison, req.body);
    const originalHash = sha256(original);
    const modifiedHash = sha256(modified);
    res.json({ originalHash, modifiedHash, changed: originalHash !== modifiedHash });
  });

  router.post('/password', async (req, res) => {
    const id = identity(req);
    guards.limit('demo-hash', id, 6, 60_000, id);
    const { sample } = input(z.strictObject({ sample: z.string().min(4).max(128) }), req.body);
    const hash = await runPassword(() => hashPassword(sample));
    res.json({ hash });
  });

  router.post('/availability', (req, res) => {
    const id = identity(req);
    const result = guards.limit('demo-availability', id, 3, 12_000, id);
    res.json({ ...result, max: 3 });
  });

  router.get('/failure', (_req, _res) => {
    throw new HttpError(503, 'DEMO_UNAVAILABLE', 'Interrupción simulada. El servicio volvió a responder en las demás rutas.', 1);
  });

  router.get('/recovery', (req, res) => {
    const game = games.active(identity(req));
    res.json({ state: game?.status ?? null, turn: game?.turn ?? null });
  });

  router.get('/totp', (_req, res) => {
    const now = clock();
    const totp = authenticator('demo');
    const code = totp.generate({ timestamp: now });
    const first = totpStep(totp, code, now);
    res.json({ sample: code, verified: first !== null, replayRejected: totpStep(totp, code, now, first) === null });
  });

  router.get('/database', async (req, res) => {
    const id = identity(req);
    guards.limit('demo-database', id, 6, 60_000, id);
    const password = 'Ejemplo de órbita para la exposición';
    const encoded = await runPassword(() => hashPassword(password));
    const testSecret = authenticator('demo').secret.base32;
    const envelope = crypto.encrypt(testSecret, 'demo');
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all().map(({ name }) => name);
    res.json({ tables, sampleHash: encoded,
      recognized: await runPassword(() => checkPassword(encoded, password)),
      encrypted: envelope !== testSecret && crypto.decrypt(envelope, 'demo') === testSecret });
  });
  return router;
}
