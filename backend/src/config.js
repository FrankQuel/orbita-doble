import { resolve } from 'node:path';

export function loadConfig(env = process.env) {
  if (!/^[a-f0-9]{64}$/i.test(env.APP_KEY ?? '')) {
    throw new Error('APP_KEY debe tener 64 caracteres hexadecimales. Ejecuta npm run setup.');
  }
  const origin = new URL(env.APP_ORIGIN ?? 'http://localhost:4173');
  const secure = env.COOKIE_SECURE === 'true';
  const host = env.HOST ?? '127.0.0.1';
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
  if ((origin.protocol === 'https:') !== secure || (!loopback && !secure)) {
    throw new Error('Configura HTTPS y COOKIE_SECURE=true si sales del entorno local.');
  }
  if (!secure && !['localhost', '127.0.0.1', '::1'].includes(host)) {
    throw new Error('El modo HTTP solo escucha en la interfaz local.');
  }
  const port = Number(env.PORT ?? 4173);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT no es válido.');
  return { key: Buffer.from(env.APP_KEY, 'hex'), origin: origin.origin, host, port, secure,
    dbPath: resolve(env.DB_PATH ?? 'data/orbita.sqlite') };
}
