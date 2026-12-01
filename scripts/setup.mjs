import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const config = [
  'PORT=4173',
  'HOST=127.0.0.1',
  'APP_ORIGIN=http://localhost:4173',
  'DB_PATH=data/orbita.sqlite',
  'COOKIE_SECURE=false',
  'APP_KEY=' + randomBytes(32).toString('hex'),
].join('\n');

try {
  writeFileSync('.env', config + '\n', { flag: 'wx', mode: 0o600 });
  console.log('Configuración local creada.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('Se conserva el archivo .env existente.');
}
