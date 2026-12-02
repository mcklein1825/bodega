import type { Env } from '../types';

/** Falla cerrado: sin secreto válido el Worker no firma ni verifica nada. Solo API_ENV=local usa valor de desarrollo. */
export function requireSecret(env: Env, name: 'JWT_SECRET' | 'PIN_PEPPER'): string {
  const v = env[name];
  if (v && v.length >= 32) return v;
  if (env.API_ENV === 'local') return `dev-${name.toLowerCase()}-solo-local-0123456789abcdef`;
  throw new Error(`${name} no configurado (mínimo 32 caracteres)`);
}
