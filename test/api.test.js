import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { createApp, reportError } from '../backend/src/app.js';
import { openDatabase } from '../backend/src/database/index.js';
import { authenticator, sha256, totpStep } from '../backend/src/security/crypto.js';
import { matchRules } from '../backend/src/services/game.js';

const password = 'Contraseña de prueba 2026';
const slotOne = { name: 'Iris', avatar: 'sol' };
const slotTwo = { name: 'Vega', avatar: 'luna' };

test('TOTP · vector SHA-1 del RFC 6238 reducido a seis dígitos', () => {
  const totp = authenticator('vector', 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(totpStep(totp, '287082', 59_000), 1);
  assert.equal(totpStep(totp, '287082', 59_000, 1), null);
  assert.equal(totpStep(totp, '287082', 120_000), null);
});

async function fixture(t, { persistent = false, secure = false } = {}) {
  const directory = persistent ? mkdtempSync(join(tmpdir(), 'orbita-api-')) : null;
  const path = directory ? join(directory, 'test.sqlite') : ':memory:';
  const config = { key: randomBytes(32), origin: secure ? 'https://example.test' : 'http://localhost:4173', secure };
  let db;
  let server;
  let base;
  let now = 1_800_000_030_000;
  const clock = () => now;

  async function start() {
    db = openDatabase(path);
    const app = await createApp({ db, config, clock });
    app.use(reportError);
    server = await new Promise((resolve) => {
      const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
    });
    base = 'http://127.0.0.1:' + server.address().port + '/api';
  }
  async function stop() {
    if (!server) return;
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    server = null;
    db.close();
  }

  await start();
  t.after(async () => {
    await stop();
    if (directory) rmSync(directory, { recursive: true, force: true });
  });

  function client() {
    let cookie;
    async function request(path, body, options = {}) {
      const response = await fetch(base + path, {
        method: options.method ?? (body === undefined ? 'GET' : 'POST'),
        headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : {
          Origin: config.origin, 'Content-Type': 'application/json',
        }), ...options.headers },
        body: body === undefined ? undefined : options.raw ? body : JSON.stringify(body),
      });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      return { code: response.status, data: await response.json(), headers: response.headers, cookie: setCookie };
    }
    return { request, getCookie: () => cookie, setCookie: (value) => { cookie = value; } };
  }
  return { client, get db() { return db; }, clock, tick: (ms) => { now += ms; }, restart: async () => { await stop(); await start(); } };
}

async function register(client, user = 'piloto') {
  const email = user + '@example.test';
  const result = await client.request('/auth/register', { email, password, handle: user });
  assert.equal(result.code, 201, JSON.stringify(result.data));
  return { email, user: result.data.user };
}

async function begin(client) {
  const created = await client.request('/games', slotOne);
  assert.equal(created.code, 201, JSON.stringify(created.data));
  const path = '/games/' + created.data.id;
  assert.equal(created.data.status, 'lobby');
  assert.equal((await client.request(path + '/start', { turn: 0 })).code, 409);
  assert.equal((await client.request(path + '/join', { ...slotTwo, avatar: slotOne.avatar })).code, 409);
  assert.equal((await client.request(path + '/join', slotTwo)).data.status, 'ready');
  return path;
}

test('Confidencialidad · registro, cookies, origen, sesiones y recursos privados', async (t) => {
  const f = await fixture(t, { secure: true });
  const a = f.client();
  const b = f.client();
  const anonymous = f.client();
  assert.equal((await anonymous.request('/games/history')).code, 401);
  const created = await a.request('/auth/register', { email: 'a@example.test', password, handle: 'Iris' });
  assert.equal(created.code, 201);
  assert.match(created.cookie, /^__Host-orbita=/);
  assert.match(created.cookie, /HttpOnly/);
  assert.match(created.cookie, /Secure/);
  assert.match(created.cookie, /SameSite=Strict/);
  assert.match(created.cookie, /Path=\//);
  assert.equal(created.headers.get('cache-control'), 'no-store');
  assert.ok(created.headers.get('content-security-policy'));
  assert.equal(created.data.user.email, 'a@example.test');
  const savedCookie = a.getCookie();
  const row = f.db.prepare('SELECT password_hash FROM users').get();
  assert.match(row.password_hash, /^\$argon2id\$/);
  assert.notEqual(row.password_hash, password);
  const stored = f.db.prepare('SELECT digest FROM sessions').get();
  assert.equal(stored.digest, sha256(savedCookie.split('=')[1]));
  assert.equal((await a.request('/auth/logout', {}, { headers: { Origin: 'https://other.example.test' } })).code, 403);
  assert.equal((await a.request('/auth/logout', 'hello', { raw: true, headers: { 'Content-Type': 'text/plain' } })).code, 415);
  assert.equal((await a.request('/games', '{', { raw: true })).code, 400);
  assert.equal((await a.request('/games', { name: 'x'.repeat(5000) })).code, 413);
  const path = await begin(a);
  await register(b, 'visitante');
  assert.equal((await b.request(path)).code, 404);
  assert.equal((await b.request(path + '/abandon', {})).code, 404);
  assert.equal((await b.request('/games/active')).data.game, null);
  const notFound = await b.request('/games/' + randomUUID());
  assert.equal(notFound.code, 404);
  assert.equal(notFound.data.code, 'PRIVATE_RESOURCE');
  assert.deepEqual((await b.request('/auth/session')).data.user.email, 'visitante@example.test');
  assert.equal((await a.request('/auth/logout', {})).code, 200);
  a.setCookie(savedCookie);
  assert.equal((await a.request(path)).code, 401);
  assert.equal((await a.request('/auth/login', { email: 'a@example.test', password: 'wrong' })).code, 401);
  assert.equal((await a.request('/auth/login', { email: 'A@EXAMPLE.TEST', password })).code, 200);
  f.tick(12 * 60 * 60_000 + 1);
  assert.equal((await a.request(path)).code, 401);
  const events = f.db.prepare('SELECT kind FROM security_events').all().map((event) => event.kind);
  assert.ok(events.includes('game_access_denied'));
  assert.ok(events.includes('login_rejected'));
});

test('MFA · alta, QR, secreto cifrado, segundo factor, recuperación y restablecimiento', async (t) => {
  const f = await fixture(t);
  const a = f.client();
  const { email, user } = await register(a);
  const before = a.getCookie();
  assert.equal((await a.request('/auth/mfa/enroll', { password: 'incorrecta' })).code, 401);
  const enroll = await a.request('/auth/mfa/enroll', { password });
  assert.match(enroll.data.qr, /^data:image\/png;base64,/);
  assert.match(enroll.data.manual, /^[A-Z2-7]{32}$/);
  assert.notEqual(f.db.prepare('SELECT secret FROM enrollments').get().secret, enroll.data.manual);
  const totp = authenticator(email, enroll.data.manual);
  const code = () => totp.generate({ timestamp: f.clock() });
  const wrong = () => {
    const nearby = [-30_000, 0, 30_000].map((shift) => totp.generate({ timestamp: f.clock() + shift }));
    return ['123456', '234567', '345678', '456789'].find((candidate) => !nearby.includes(candidate));
  };
  assert.equal((await a.request('/auth/mfa/confirm', { code: wrong() })).code, 401);
  const activation = await a.request('/auth/mfa/confirm', { code: code() });
  assert.equal(activation.data.user.mfa, true);
  assert.equal(activation.data.codes.length, 8);
  assert.equal(new Set(activation.data.codes).size, 8);
  const [recovery, reset] = activation.data.codes;
  const stored = f.db.prepare('SELECT mfa_secret FROM users WHERE id=?').get(user.id).mfa_secret;
  assert.notEqual(stored, enroll.data.manual);
  assert.match(stored, /^[\w-]+\.[\w-]+\.[\w-]+$/);
  const recoveryRows = f.db.prepare('SELECT digest,used_at FROM recovery_codes').all();
  assert.equal(recoveryRows.length, 8);
  assert.ok(recoveryRows.every(({ digest, used_at }) => /^[\da-f]{64}$/.test(digest) && used_at === null));
  const stale = f.client();
  stale.setCookie(before);
  assert.equal((await stale.request('/games/active')).code, 401);
  const credentials = { email, password };
  const login = await a.request('/auth/login', credentials);
  assert.deepEqual(login.data, { user: null, pending: true });
  assert.equal((await a.request('/games/active')).code, 401);
  assert.equal((await a.request('/auth/mfa/login', { method: 'totp', code: code() })).code, 401);
  f.tick(30_000);
  assert.equal((await a.request('/auth/mfa/login', { method: 'totp', code: wrong() })).code, 401);
  const pending = a.getCookie();
  assert.equal((await a.request('/auth/mfa/login', { method: 'totp', code: code() })).code, 200);
  stale.setCookie(pending);
  assert.equal((await stale.request('/auth/mfa/login', { method: 'totp', code: code() })).code, 401);
  assert.equal((await a.request('/games/active')).code, 200);
  await a.request('/auth/login', credentials);
  assert.equal((await a.request('/auth/mfa/login', { method: 'totp', code: code() })).code, 401);
  const factor = { method: 'recovery', code: recovery };
  assert.equal((await a.request('/auth/mfa/login', factor)).code, 200);
  assert.equal((await a.request('/auth/mfa/status')).data.unused, 7);
  await a.request('/auth/login', credentials);
  assert.equal((await a.request('/auth/mfa/login', factor)).code, 401);
  const throttled = await a.request('/auth/mfa/login', factor);
  assert.equal(throttled.code, 429);
  assert.ok(Number(throttled.headers.get('retry-after')) > 0);
  f.tick(5 * 60_000 + 1);
  assert.equal((await a.request('/auth/mfa/login', { method: 'totp', code: code() })).code, 401);
  await a.request('/auth/login', credentials);
  assert.equal((await a.request('/auth/mfa/login', { method: 'totp', code: code() })).code, 200);
  const current = a.getCookie();
  const changed = await a.request('/auth/mfa/reset', { password, factor: { method: 'recovery', code: reset } });
  assert.equal(changed.data.user.mfa, false);
  assert.equal((await a.request('/auth/mfa/status')).data.unused, 0);
  stale.setCookie(current);
  assert.equal((await stale.request('/games/active')).code, 401);
  assert.equal((await a.request('/auth/login', credentials)).data.pending, false);
});

test('Juego · 12 turnos, puntuación del servidor, ganador, persistencia y huella firmada', async (t) => {
  const f = await fixture(t, { persistent: true });
  const a = f.client();
  await register(a);
  const path = await begin(a);
  assert.equal((await a.request('/games', slotOne)).code, 409);
  for (let turn = 1; turn <= matchRules.turns; turn++) {
    const launched = await a.request(path + '/start', { turn: turn - 1 });
    assert.equal(launched.code, 200);
    const { round } = launched.data;
    assert.equal(round.slot, (turn - 1) % 2 + 1);
    assert.equal(round.phase, 'preview');
    const solution = round.route;
    assert.equal(solution.length, 3 + Math.floor((turn - 1) / 4));
    assert.equal(new Set(solution).size, solution.length);
    if (turn === 1) {
      assert.equal((await a.request(path + '/answer', { turn, cells: solution })).code, 409);
      await f.restart();
      assert.equal((await a.request('/games/active')).data.game.round.phase, 'preview');
    }
    f.tick(matchRules.preview + 10);
    const current = await a.request(path);
    assert.equal(current.data.round.phase, 'answer');
    assert.equal('route' in current.data.round, false);
    if (turn === 1) {
      assert.equal((await a.request(path + '/answer', { turn, cells: solution, points: 9999 })).code, 400);
      assert.equal((await a.request(path + '/answer', { turn, cells: [1, 1, 1] })).code, 400);
    }
    if (turn % 2 === 1) {
      const submission = await a.request(path + '/answer', { turn, cells: solution });
      assert.equal(submission.data.round.phase, 'feedback');
      assert.equal(submission.data.round.earned, solution.length * 10 + 20);
      const duplicate = await a.request(path + '/answer', { turn, cells: solution });
      assert.equal(duplicate.data.players[0].points, submission.data.players[0].points);
    }
    f.tick(matchRules.answer + matchRules.feedback - 10);
    const finalRound = await a.request(path);
    assert.equal(finalRound.data.status, turn === matchRules.turns ? 'finished' : 'ready');
  }
  const { data: result } = await a.request(path);
  assert.equal(result.winner, 1);
  assert.equal(result.tieBreak, 'points');
  assert.deepEqual(result.players.map((player) => player.points), [360, 0]);
  assert.equal(result.players[0].perfect, 6);
  assert.equal(result.elapsed, 216_000);
  assert.match(result.integrity, /^[\da-f]{64}$/);
  assert.equal((await a.request('/games/active')).data.game, null);
  await f.restart();
  const history = (await a.request('/games/history')).data.games;
  assert.equal(history.length, 1);
  assert.equal(history[0].verified, true);
  assert.equal((await a.request(path)).data.integrity, result.integrity);
  assert.equal((await a.request('/games', slotOne)).code, 201);
  f.db.prepare('UPDATE players SET points=points+1 WHERE slot=1 AND game_id=?').run(result.id);
  assert.equal((await a.request(path)).data.code, 'RESULT_INTEGRITY');
  const held = (await a.request('/games/history')).data.games[0];
  assert.deepEqual(held, { id: result.id, verified: false });
});

test('Disponibilidad · límites persistentes, recuperación de turno vencido y errores controlados', async (t) => {
  const f = await fixture(t, { persistent: true });
  const a = f.client();
  const { email } = await register(a);
  for (let i = 0; i < 8; i++) {
    assert.equal((await a.request('/auth/login', { email, password: 'wrong' })).code, 401);
  }
  await f.restart();
  assert.equal((await a.request('/auth/login', { email, password })).code, 429);
  f.tick(5 * 60_000 + 1);
  assert.equal((await a.request('/auth/login', { email, password })).code, 200);
  const path = await begin(a);
  assert.equal((await a.request(path + '/start', { turn: 0 })).code, 200);
  f.tick(25_000);
  await f.restart();
  const resumed = (await a.request('/games/active')).data.game;
  assert.equal(resumed.turn, 1);
  assert.equal(resumed.status, 'ready');
  assert.equal(resumed.nextSlot, 2);
  assert.deepEqual((await a.request('/demo/recovery')).data, { state: 'ready', turn: 1 });
  assert.equal((await a.request('/demo/failure')).code, 503);
  assert.equal((await a.request('/health')).code, 200);
  for (let n = 0; n < 3; n++) assert.equal((await a.request('/demo/availability', {})).data.remaining, 2 - n);
  const block = await a.request('/demo/availability', {});
  assert.equal(block.code, 429);
  assert.equal(block.headers.get('retry-after'), '12');
  assert.equal((await a.request(path)).code, 200);
  f.tick(12_001);
  assert.equal((await a.request('/demo/availability', {})).code, 200);
  assert.equal((await a.request(path + '/abandon', {})).code, 200);
  assert.equal((await a.request(path + '/abandon', {})).code, 200);
  assert.equal((await a.request('/games/active')).data.game, null);
});

test('Laboratorio · demostraciones reales con datos sintéticos', async (t) => {
  const f = await fixture(t);
  const a = f.client();
  await register(a);
  assert.equal((await a.request('/demo/access/allow')).code, 200);
  assert.equal((await a.request('/demo/access/deny')).code, 404);
  const hashes = (await a.request('/demo/integrity', { original: 'abc', modified: 'abcd' })).data;
  assert.equal(hashes.changed, true);
  assert.equal(hashes.originalHash, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.notEqual(hashes.originalHash, hashes.modifiedHash);
  assert.equal((await a.request('/demo/integrity', { original: 'abc', modified: 'abc' })).data.changed, false);
  const first = (await a.request('/demo/password', { sample: 'Ficticia' })).data.hash;
  const second = (await a.request('/demo/password', { sample: 'Ficticia' })).data.hash;
  assert.match(first, /^\$argon2id\$/);
  assert.notEqual(first, second);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM users').get().n, 1);
  const factor = (await a.request('/demo/totp')).data;
  assert.deepEqual([factor.verified, factor.replayRejected], [true, true]);
  assert.match(factor.sample, /^\d{6}$/);
  const database = (await a.request('/demo/database')).data;
  assert.equal(database.encrypted, true);
  assert.equal(database.recognized, true);
  assert.ok(database.tables.includes('rounds'));
  assert.ok(database.tables.includes('security_events'));
});
