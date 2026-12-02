/**
 * Acceso a datos. Dos implementaciones:
 * - db-postgres.ts: producción (Neon + Drizzle).
 * - memory.ts: desarrollo/test local (API_ENV=local), misma interfaz de repositorio.
 */
import type { Env } from '../types';

export interface DatabaseHandle {
  /** true cuando hay conexión SQL real configurada */
  readonly kind: 'postgres' | 'memory';
}

let cached: DatabaseHandle | null = null;

export function getDatabase(env: Env): DatabaseHandle {
  if (cached) return cached;
  if (env.DATABASE_URL) {
    // Producción: se instancia perezosamente en los repositories vía drizzle/neon-http.
    cached = { kind: 'postgres' as const };
  } else {
    cached = { kind: 'memory' as const };
  }
  return cached;
}
