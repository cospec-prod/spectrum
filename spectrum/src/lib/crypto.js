// Ids, hashing, passwords and signatures using Web Crypto (built into Workers).

const enc = new TextEncoder();

export const now = () => Date.now();

const ALPH = '0123456789abcdefghijklmnopqrstuvwxyz';
export function id(prefix = '') {
  const bytes = crypto.getRandomValues(new Uint8Array(14));
  let s = '';
  for (const b of bytes) s += ALPH[b % 36];
  // time prefix keeps ids roughly sortable
  return prefix + Date.now().toString(36) + s;
}

export const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
export const fromHex = (hex) => new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));

export function randomToken(bytes = 32) {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256(text) {
  return toHex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

export async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

// Constant-time string comparison
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// Passwords: PBKDF2-SHA256, 100,000 rounds (the most Workers allows), random salt.
const ROUNDS = 100000;
export async function hashPassword(password, saltHex) {
  const salt = saltHex ? fromHex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, key, 256);
  return { hash: toHex(bits), salt: toHex(salt) };
}
export async function verifyPassword(password, hash, salt) {
  const h = await hashPassword(password, salt);
  return safeEqual(h.hash, hash);
}

export function sixDigitCode() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  return String(n).padStart(6, '0');
}
