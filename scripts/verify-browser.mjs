import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import express from 'express';
import { chromium } from 'playwright';
import { createApp, reportError } from '../backend/src/app.js';
import { openDatabase } from '../backend/src/database/index.js';
import { authenticator } from '../backend/src/security/crypto.js';

const output = 'artifacts/browser';
const desktop = { width: 1440, height: 970 };
const phone = { width: 390, height: 844 };
const db = openDatabase(':memory:');
let now = Date.now();
const config = { key: randomBytes(32), secure: false };
const app = await createApp({ db, config, clock: () => now });
app.use(express.static(resolve('dist')));
app.use(reportError);
const server = await new Promise((done) => {
  const instance = app.listen(0, '127.0.0.1', () => done(instance));
});
config.origin = 'http://127.0.0.1:' + server.address().port;
mkdirSync(output, { recursive: true });

let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.ORBITA_BROWSER_PATH || undefined });
  const page = await browser.newPage({ viewport: desktop, reducedMotion: 'reduce' });
  page.setDefaultTimeout(5500);
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && /Content Security Policy|CSP/i.test(message.text())) problems.push(message.text());
  });
  await page.clock.install();

  async function visit(fragment, heading) {
    await page.goto(config.origin + '/#' + fragment);
    await page.getByRole('heading', { name: heading, exact: true }).first().waitFor();
  }
  const action = (name) => page.getByRole('button', { name, exact: true }).click();
  const heading = (name) => page.getByRole('heading', { name, exact: true }).first().waitFor();
  const assertOverflow = async (name) => {
    const width = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(width <= 1, name + ' presenta desbordamiento de ' + width + ' px');
  };

  async function capture(name, { mobile = true, hidden = '' } = {}) {
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await assertOverflow(name);
    const style = hidden ? hidden + ' { visibility: hidden !important; }' : undefined;
    await page.screenshot({ path: output + '/' + name + '.png', fullPage: true, style });
    if (!mobile) return;
    await page.setViewportSize(phone);
    await page.screenshot({ path: output + '/' + name + '-movil.png', fullPage: true, style });
    await assertOverflow(name + ' en móvil');
    await page.setViewportSize(desktop);
  }

  async function advance(ms) {
    now += ms;
    await page.clock.fastForward(ms + 300);
  }

  const email = 'iris@example.test';
  const password = 'Contraseña ficticia de prueba';
  await visit('/', 'ÓRBITA DOBLE.');
  assert.ok(await page.locator('.hero-art img').evaluate((img) => img.complete && img.naturalWidth > 0));
  await capture('01-inicio');
  await visit('/acceso', 'Entra a la órbita');
  await capture('02-acceso');
  await visit('/registro', 'Crea tu cuenta');
  await capture('03-registro');
  await page.getByLabel('Alias').fill('Iris');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña', { exact: false }).fill(password);
  await action('Crear cuenta');
  await heading('Prepara el duelo');
  await capture('04-pilotos');
  await page.getByRole('region', { name: 'Piloto 2' }).getByLabel('Nombre de piloto').fill('Vega');
  await action('Iniciar duelo');
  await heading('Empezamos');
  await capture('05-relevo');

  for (let turn = 1; turn <= 12; turn++) {
    await action('Abrir turno');
    await heading('Memoriza la ruta');
    const markers = await page.locator('.beacon.lit').evaluateAll((cells) => cells
      .map((cell) => cell.getAttribute('aria-label').match(/Baliza (\d), posición (\d)/).slice(1).map(Number))
      .sort((a, b) => a[1] - b[1]).map(([number]) => number));
    assert.equal(markers.length, 3 + Math.floor((turn - 1) / 4));
    if (turn === 1) {
      await capture('06-memoria');
      await page.reload();
      await heading('Memoriza la ruta');
    }
    await advance(5000);
    await heading('Repite la secuencia');
    if (turn === 1) await capture('07-respuesta');
    const picks = turn % 2 === 1 ? markers : markers.slice(1).concat(markers[0]);
    for (const number of picks) await page.getByRole('button', { name: 'Baliza ' + number, exact: true }).click();
    await action('Confirmar');
    await heading(turn % 2 === 1 ? '+' + (markers.length * 10 + 20) + ' puntos' : '+0 puntos');
    if (turn === 1) await capture('08-acierto');
    if (turn === 2) await capture('09-error');
    await advance(13_000);
    await heading(turn === 12 ? 'Iris' : 'Cambio de piloto');
  }
  await capture('10-resultado');
  await visit('/historial', 'Partidas anteriores');
  await page.getByText('Iris vs. Vega', { exact: true }).waitFor();
  await capture('11-historial');
  await page.getByRole('link', { name: /Iris vs\. Vega/ }).click();
  await heading('Iris');
  await page.getByRole('link', { name: 'Jugar', exact: true }).click();
  await heading('Prepara el duelo');
  await visit('/historial', 'Partidas anteriores');
  await page.getByRole('link', { name: /Iris vs\. Vega/ }).click();
  await heading('Iris');
  await action('Revancha');
  await heading('Prepara el duelo');
  assert.equal(await page.getByRole('region', { name: 'Piloto 2' }).getByLabel('Nombre de piloto').inputValue(), 'Vega');

  await visit('/lab', 'Laboratorio de seguridad');
  await action('Leer recurso propio');
  await page.getByText('HTTP 200', { exact: true }).waitFor();
  await action('Leer recurso ajeno');
  await page.getByText('HTTP 404', { exact: true }).waitFor();
  await capture('12-confidencialidad');
  await action('Integridad');
  await action('Comparar SHA-256');
  await page.getByText('Se detectó una modificación.').waitFor();
  await capture('13-integridad');
  await action('Disponibilidad');
  for (let i = 0; i < 4; i++) {
    const reply = page.waitForResponse('**/api/demo/availability');
    await action('Enviar solicitud de prueba');
    await reply;
  }
  await page.getByText('HTTP 429', { exact: true }).waitFor();
  await capture('14-disponibilidad');
  await action('Simular fallo');
  await page.getByText('HTTP 503', { exact: true }).waitFor();
  await action('Consultar partida activa');
  await page.getByText('La cuenta no tiene una partida en curso.').waitFor();
  await action('Autenticación MFA');
  await action('Comprobar TOTP ficticio');
  await page.getByText('Primer uso: válido. Reutilización: rechazada.').waitFor();
  await capture('15-demo-mfa');
  await action('Contraseñas');
  await action('Generar hash Argon2id');
  await page.locator('.lab-output code').waitFor();
  await capture('16-argon2id');
  await action('Base de datos');
  await action('Consultar y verificar');
  await page.getByText('Cifrado y descifrado AES-256-GCM: correctos.').waitFor();
  await capture('17-base-de-datos');

  await visit('/cuenta', 'Iris');
  await capture('18-cuenta');
  await page.getByLabel('Contraseña').fill(password);
  await action('Generar código QR');
  await heading('Vincula tu aplicación');
  const qr = page.getByRole('img', { name: 'Código QR de vinculación con tu autenticador' });
  await qr.waitFor();
  assert.ok(await qr.evaluate((img) => img.complete && img.naturalWidth > 0));
  await capture('19-qr', { hidden: '.qr-layout img' });
  await page.getByText('Introducir la clave manualmente', { exact: true }).click();
  const manual = await page.locator('.qr-layout details code').textContent();
  const totp = authenticator(email, manual);
  const getToken = () => totp.generate({ timestamp: now });
  await page.getByLabel('Código del autenticador').fill(getToken());
  await action('Activar MFA');
  await heading('Códigos de recuperación');
  const recovery = await page.locator('.code-list code').first().textContent();
  await capture('20-codigos', { hidden: '.code-list code' });
  await action('Ya guardé mis códigos');
  await heading('Autenticador activo');
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await heading('ÓRBITA DOBLE.');
  await visit('/acceso', 'Entra a la órbita');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await action('Iniciar sesión');
  await heading('Verifica el acceso');
  await capture('21-verificacion');
  await page.getByRole('link', { name: 'Usar un código de recuperación' }).click();
  await heading('Recupera el acceso');
  await capture('22-recuperacion');
  await page.getByLabel('Código de recuperación').fill(recovery);
  await action('Usar código de recuperación');
  await heading('Prepara el duelo');
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await heading('ÓRBITA DOBLE.');
  await advance(30_000);
  await visit('/acceso', 'Entra a la órbita');
  await page.getByLabel('Correo electrónico').fill(email);
  await page.getByLabel('Contraseña').fill(password);
  await action('Iniciar sesión');
  await heading('Verifica el acceso');
  await page.getByLabel('Código del autenticador').fill(getToken());
  await action('Verificar código');
  await heading('Prepara el duelo');
  assert.deepEqual(problems, []);
  console.log('Chrome: 12 turnos, resultado, revancha, historial, laboratorio, QR y recuperación. Capturas de escritorio y móvil en ' + output);
} finally {
  if (browser) await browser.close();
  await new Promise((done) => server.close(done));
  db.close();
}
