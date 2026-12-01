import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { loadConfig } from '../backend/src/config.js';

const { dbPath } = loadConfig();
mkdirSync('backups', { recursive: true, mode: 0o700 });
const target = resolve('backups', 'orbita-' + new Date().toISOString().slice(0, 10) + '-' + randomUUID() + '.sqlite');
const db = new DatabaseSync(dbPath, { readOnly: true });
try {
  await backup(db, target);
  console.log('Copia creada en ' + target);
} finally {
  db.close();
}
