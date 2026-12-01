import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { argon2id, hash, verify } from 'argon2';
import { Secret, TOTP } from 'otpauth';

const passwordOptions = { type: argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 };
const stepMs = 30_000;

export const hashPassword = (password) => hash(password, passwordOptions);
export const checkPassword = (encoded, password) => verify(encoded, password);
export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
export const safeHexEqual = (a, b) => /^[a-f0-9]{64}$/.test(a) && /^[a-f0-9]{64}$/.test(b)
  && timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));

export function makeCrypto(key) {
  const derive = (purpose) => createHmac('sha256', key).update('orbita/v1/' + purpose).digest();
  const encryptionKey = derive('totp-storage');
  return {
    mac(purpose, value) {
      return createHmac('sha256', derive(purpose)).update(value).digest('hex');
    },
    encrypt(secret, userId) {
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', encryptionKey, nonce);
      cipher.setAAD(Buffer.from(userId));
      const value = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
      return [nonce, cipher.getAuthTag(), value].map((part) => part.toString('base64url')).join('.');
    },
    decrypt(envelope, userId) {
      const [nonce, tag, value] = envelope.split('.').map((part) => Buffer.from(part, 'base64url'));
      const decipher = createDecipheriv('aes-256-gcm', encryptionKey, nonce);
      decipher.setAAD(Buffer.from(userId));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(value), decipher.final()]).toString('utf8');
    },
  };
}

export function authenticator(label, base32) {
  return new TOTP({ issuer: 'Órbita Doble', label, digits: 6, period: 30, algorithm: 'SHA1',
    secret: base32 ? Secret.fromBase32(base32) : new Secret({ size: 20 }) });
}

export function totpStep(totp, token, now, last = -1) {
  if (!/^\d{6}$/.test(token)) return null;
  const offset = totp.validate({ token, timestamp: now, window: 1 });
  if (offset === null) return null;
  const step = Math.floor(now / stepMs) + offset;
  return step > last ? step : null;
}

export function recoveryCodes() {
  return Array.from({ length: 8 }, () => randomBytes(10).toString('hex').toUpperCase().match(/.{5}/g).join('-'));
}

export const normalizeRecovery = (value) => value.toUpperCase().replaceAll('-', '');
