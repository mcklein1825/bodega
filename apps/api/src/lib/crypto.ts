/**
 * Hashing seguro con WebCrypto (disponible en Cloudflare Workers).
 * - Contraseñas: PBKDF2-SHA256, 210k iteraciones (OWASP 2023+), salt aleatorio.
 * - PIN: PBKDF2-SHA256 con "pepper" secreto del Worker para compensar la baja
 *   entropía del PIN. El PIN NUNCA se almacena en texto plano.
 */
const enc = new TextEncoder();

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function randomSalt(bytes = 16): string {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return toHex(a.buffer);
}

async function pbkdf2(password: string, salt: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: enc.encode(salt), iterations, hash: 'SHA-256' },
    key,
    256,
  );
  return toHex(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomSalt();
  const hash = await pbkdf2(password, salt, 210_000);
  return `pbkdf2$210000$${salt}$${hash}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, iters, salt, hash] = stored.split('$');
  if (scheme !== 'pbkdf2' || !iters || !salt || !hash) return false;
  const candidate = await pbkdf2(password, salt, Number(iters));
  return timingSafeEqual(candidate, hash);
}

/** Hash de PIN con pepper: el atacante necesita además el secret del Worker. */
export async function hashPin(pin: string, pepper: string): Promise<string> {
  const salt = randomSalt();
  const hash = await pbkdf2(`${pin}:${pepper}`, salt, 310_000);
  return `pincpt$310000$${salt}$${hash}`;
}

export async function verifyPin(pin: string, pepper: string, stored: string): Promise<boolean> {
  const [scheme, iters, salt, hash] = stored.split('$');
  if (scheme !== 'pincpt' || !iters || !salt || !hash) return false;
  const candidate = await pbkdf2(`${pin}:${pepper}`, salt, Number(iters));
  return timingSafeEqual(candidate, hash);
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
