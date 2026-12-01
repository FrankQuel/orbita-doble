import express from 'express';
import helmet from 'helmet';
import { HttpError, createGuards } from './middleware.js';
import { makeCrypto } from './security/crypto.js';
import { authRoutes } from './routes/auth.js';
import { gameRoutes } from './routes/games.js';
import { demoRoutes } from './routes/demo.js';
import { gameService } from './services/game.js';

export async function createApp({ db, config, clock = Date.now, development = false }) {
  const app = express();
  app.disable('x-powered-by');
  const crypto = makeCrypto(config.key);
  const guards = createGuards({ db, config, crypto, clock });
  let pendingPasswords = 0;
  async function runPassword(operation) {
    if (pendingPasswords >= 4) throw new HttpError(503, 'BUSY', 'El servidor está ocupado. Vuelve a intentarlo.', 2);
    pendingPasswords++;
    try {
      return await operation();
    } finally {
      pendingPasswords--;
    }
  }

  app.use(helmet({
    contentSecurityPolicy: development ? false : { directives: {
      scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:'],
      fontSrc: ["'self'"], objectSrc: ["'none'"], formAction: ["'self'"],
      upgradeInsecureRequests: config.secure ? [] : null,
    } },
    strictTransportSecurity: config.secure ? undefined : false,
    referrerPolicy: { policy: 'no-referrer' },
  }));

  let cleanupAfter = 0;
  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const now = clock();
    if (now >= cleanupAfter) {
      db.prepare('DELETE FROM rate_windows WHERE reset_at<=?').run(now);
      db.prepare('DELETE FROM sessions WHERE expires<=?').run(now);
      db.prepare('DELETE FROM enrollments WHERE expires<=?').run(now);
      cleanupAfter = now + 60_000;
    }
    guards.limit('api-ip', req.ip, 600, 60_000);
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    if (req.get('origin') !== config.origin) {
      throw new HttpError(403, 'ORIGIN_REJECTED', 'Origen de la solicitud no permitido.');
    }
    if (!req.is('application/json')) throw new HttpError(415, 'JSON_REQUIRED', 'Envía datos en formato JSON.');
    next();
  });
  api.use(express.json({ limit: '4kb' }));

  api.get('/health', (_req, res) => {
    db.prepare('SELECT 1 FROM users LIMIT 1').get();
    res.json({ status: 'ok' });
  });
  const ctx = { db, config, crypto, clock, guards, runPassword };
  const games = gameService(ctx);
  api.use('/auth', await authRoutes(ctx));
  api.use('/games', gameRoutes({ games, guards }));
  api.use('/demo', demoRoutes({ ...ctx, games }));
  api.use((_req, _res) => {
    throw new HttpError(404, 'NOT_FOUND', 'Ruta no encontrada.');
  });
  app.use('/api', api);
  return app;
}

export function reportError(error, _req, res, next) {
  if (res.headersSent) return next(error);
  const expected = error instanceof HttpError;
  let status = expected ? error.status : 500;
  let code = expected ? error.code : 'INTERNAL_ERROR';
  let message = expected ? error.message : 'No se pudo completar la operación. Puedes volver a intentarlo.';
  if (error.type === 'entity.parse.failed' || error.type === 'entity.too.large' || error instanceof URIError) {
    status = error.type === 'entity.too.large' ? 413 : 400;
    code = 'INVALID_REQUEST';
    message = 'La solicitud excede el tamaño máximo o tiene un formato inválido.';
  }
  if (status === 500) console.error('Error interno de la API', error.code ?? error.name);
  if (error.retryAfter) res.set('Retry-After', String(error.retryAfter));
  res.status(status).json({ code, message });
}
