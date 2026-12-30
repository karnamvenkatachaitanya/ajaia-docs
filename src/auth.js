import crypto from 'node:crypto';

const KEY_LEN = 32;

/** Hash a password with scrypt and a per-user random salt. */
export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, KEY_LEN).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

/** Constant-time password check against a stored `scrypt$salt$hash` string. */
export function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = crypto.scryptSync(password, salt, expected.length);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/** Sign a user id into a tamper-evident session token. */
export function signSession(userId, secret) {
  const mac = crypto.createHmac('sha256', secret).update(userId).digest('base64url');
  return `${userId}.${mac}`;
}

/** Return the user id from a session token, or null when it is missing or forged. */
export function verifySession(token, secret) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const idx = token.lastIndexOf('.');
  const userId = token.slice(0, idx);
  const mac = token.slice(idx + 1);
  if (!userId || !mac) return null;
  const expected = crypto.createHmac('sha256', secret).update(userId).digest('base64url');
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return userId;
}
