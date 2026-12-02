import { requireSecret } from '../lib/secrets';
/**
 * Middleware de autenticación. Resuelve AuthContext desde el Bearer token.
 * El businessId del payload se revalida contra la BD (el token puede ser viejo
 * si el usuario fue movido/revocado).
 */
import { createMiddleware } from 'hono/factory';
import type { Env, AuthContext } from '../types';
import { verifyAccessToken } from '../lib/tokens';
import { AppError } from '../errors/app-error';
import { memoryDb, type MemoryRow } from '../repositories/memory';

export interface Variables {
  auth: AuthContext;
}

export const requireAuth = createMiddleware<{ Bindings: Env; Variables: Variables }>(
  async (c, next) => {
    const header = c.req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw AppError.unauthorized();
    const secret = requireSecret(c.env, 'JWT_SECRET');
    const payload = await verifyAccessToken(token, secret);
    if (!payload) throw AppError.unauthorized('Sesión expirada o inválida');

    // Revalidar usuario/sesión activos (revocación efectiva al reconectar).
    const user = memoryDb.get<MemoryRow & { active: boolean }>('users', payload.userId, payload.businessId);
    if (!user || !user.active) throw AppError.unauthorized('Usuario inactivo');
    const session = memoryDb.get<MemoryRow & { revokedAt: string | null; expiresAt: string }>(
      'user_sessions',
      payload.sessionId,
      payload.businessId,
    );
    if (!session || session.revokedAt || new Date(session.expiresAt) < new Date()) {
      throw AppError.unauthorized('La sesión fue cerrada o caducó');
    }

    c.set('auth', {
      userId: payload.userId,
      businessId: payload.businessId,
      role: payload.role,
      sessionId: payload.sessionId,
      deviceId: payload.deviceId ?? null,
      authKind: payload.authKind,
    });
    await next();
  },
);

/** Exige rol de administrador para endpoints sensibles. */
export const requireAdmin = createMiddleware<{ Bindings: Env; Variables: Variables }>(
  async (c, next) => {
    const auth = c.get('auth');
    if (auth.role !== 'admin') {
      throw AppError.forbidden('Se requieren privilegios de administrador');
    }
    await next();
  },
);
