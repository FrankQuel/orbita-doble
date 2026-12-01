import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createApp, reportError } from './app.js';
import { loadConfig } from './config.js';
import { openDatabase } from './database/index.js';

const development = process.argv.includes('--dev');
const config = loadConfig();
const db = openDatabase(config.dbPath);
const app = await createApp({ db, config, development });
const root = resolve('frontend');
let vite;

if (development) {
  const { createServer } = await import('vite');
  vite = await createServer({ configLoader: 'native', server: { middlewareMode: true }, appType: 'custom' });
  app.use(vite.middlewares);
  app.get('/{*path}', async (req, res) => {
    const html = await vite.transformIndexHtml(req.originalUrl, readFileSync(resolve(root, 'index.html'), 'utf8'));
    res.type('html').send(html);
  });
} else {
  const dist = resolve('dist');
  if (!existsSync(resolve(dist, 'index.html'))) throw new Error('Ejecuta npm run build antes de npm start.');
  app.use(express.static(dist));
  app.get('/{*path}', (_req, res) => res.sendFile(resolve(dist, 'index.html')));
}
app.use(reportError);

const server = app.listen(config.port, config.host, () => console.log('Órbita Doble · ' + config.origin));
server.requestTimeout = 15_000;
server.headersTimeout = 10_000;

async function stop() {
  if (vite) await vite.close();
  server.close(() => db.close());
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
