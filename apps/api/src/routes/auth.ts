import { requireSecret } from '../lib/secrets';
/**
 * Rutas de autenticación.
 * - POST /api/auth/signup  → crea negocio + administrador (contraseña fuerte + PIN)
 * - POST /api/auth/login   → admin por contraseña (única vía para privilegios admin)
 * - POST /api/auth/pin     → acceso operativo por PIN (admin o vendedor)
 * - POST /api/auth/logout  → revoca sesión
 * - GET  /api/auth/me      → identidad actual
 * Protección fuerza bruta: bloqueo temporal por intentos fallidos.
 */
import { Hono } from 'hono';
import {
  loginSchema,
  pinLoginSchema,
  signupSchema,
} from '@bodegacontrol/shared';
import type { Env } from '../types';
import type { Variables } from '../middleware/auth';
import { requireAuth } from '../middleware/auth';
import { AppError } from '../errors/app-error';
import { memoryDb, uuid, type MemoryRow } from '../repositories/memory';
import { hashPassword, verifyPassword, hashPin, verifyPin } from '../lib/crypto';
import { createAccessToken, randomToken } from '../lib/tokens';

interface BusinessRow extends MemoryRow {
  code: string;
  name: string;
  tradeName: string;
  timezone: string;
  currency: string;
  subscriptionStatus: string;
  active: boolean;
  createdAt: string;
}
interface UserRow extends MemoryRow {
  fullName: string;
  email: string | null;
  passwordHash: string | null;
  pinHash: string;
  role: 'admin' | 'cashier';
  active: boolean;
  mustChangePin: boolean;
  failedPinAttempts: number;
  lockedUntil: string | null;
  createdAt: string;
}

const MAX_PIN_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

export const authRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

async function issueSession(
  c: { env: Env },
  user: UserRow,
  business: BusinessRow,
  authKind: 'password' | 'pin',
  deviceId: string | null,
) {
  const secret = requireSecret(c.env, 'JWT_SECRET');
  const sessionId = uuid();
  memoryDb.insert('user_sessions', {
    id: sessionId,
    businessId: user.businessId,
    userId: user.id,
    deviceId,
    tokenFamily: randomToken(16),
    authKind,
    expiresAt: new Date(Date.now() + 12 * 3600_000).toISOString(), // 12 h operativa
    revokedAt: null,
    createdAt: new Date().toISOString(),
  });
  const accessToken = await createAccessToken(
    {
      userId: user.id,
      businessId: user.businessId,
      role: user.role,
      sessionId,
      deviceId,
      authKind,
    },
    secret,
  );
  return {
    accessToken,
    user: publicUser(user),
    business: {
      id: business.id,
      name: business.name,
      tradeName: business.tradeName,
      timezone: business.timezone,
      currency: business.currency,
      subscriptionStatus: business.subscriptionStatus,
      subscriptionExpiresAt: null,
      createdAt: business.createdAt,
    },
  };
}

function publicUser(u: UserRow) {
  return {
    id: u.id,
    businessId: u.businessId,
    fullName: u.fullName,
    email: u.email,
    role: u.role,
    active: u.active,
    mustChangePin: u.mustChangePin,
    createdAt: u.createdAt,
  };
}

authRoutes.post('/signup', async (c) => {
  const input = signupSchema.parse(await c.req.json());
  const existing = memoryDb.findByGlobalKey<BusinessRow>(
    'businesses',
    (b) => b.code === input.businessCode,
  );
  if (existing) throw AppError.conflict('Ese código de negocio ya existe');
  const existingEmail = memoryDb.findByGlobalKey<UserRow>('users', (u) => u.email === input.email);
  if (existingEmail) throw AppError.conflict('Ese correo ya está registrado');

  const now = new Date().toISOString();
  const businessId = uuid();
  const businessRow = {
    id: businessId,
    code: input.businessCode,
    name: input.businessName,
    tradeName: input.tradeName,
    timezone: 'America/Lima',
    currency: 'PEN',
    subscriptionStatus: 'trial',
    active: true,
    createdAt: now,
  };
  memoryDb.insert('businesses', { ...businessRow, businessId });

  const adminId = uuid();
  memoryDb.insert('users', {
    id: adminId,
    businessId,
    fullName: input.fullName,
    email: input.email.toLowerCase(),
    passwordHash: await hashPassword(input.password),
    pinHash: await hashPin(input.pin, requireSecret(c.env, 'PIN_PEPPER')),
    role: 'admin',
    active: true,
    mustChangePin: false,
    failedPinAttempts: 0,
    lockedUntil: null,
    createdAt: now,
  } satisfies UserRow);

  memoryDb.insert('categories', {
    id: uuid(),
    businessId,
    name: 'General',
    active: true,
    createdAt: now,
    updatedAt: now,
  });

  const business = memoryDb.get<BusinessRow>('businesses', businessId, businessId)!;
  const user = memoryDb.get<UserRow>('users', adminId, businessId)!;
  return c.json(await issueSession(c, user, business, 'password', null), 201);
});

authRoutes.post('/login', async (c) => {
  const input = loginSchema.parse(await c.req.json());
  const business = memoryDb.findByGlobalKey<BusinessRow>(
    'businesses',
    (b) => b.code === input.businessCode.toLowerCase(),
  );
  if (!business) throw AppError.unauthorized('Credenciales inválidas');
  const user = memoryDb.findByGlobalKey<UserRow>(
    'users',
    (u) => u.businessId === business.id && u.email === input.email.toLowerCase(),
  );
  if (!user || !user.active || !user.passwordHash) {
    throw AppError.unauthorized('Credenciales inválidas');
  }
  // Solo administradores usan contraseña; el PIN de vendedor nunca da este camino.
  if (user.role !== 'admin') throw AppError.forbidden('Usa el acceso por PIN');
  const ok = await verifyPassword(input.password, user.passwordHash);
  if (!ok) throw AppError.unauthorized('Credenciales inválidas');
  return c.json(await issueSession(c, user, business, 'password', null));
});

authRoutes.post('/pin', async (c) => {
  const input = pinLoginSchema.parse(await c.req.json());
  const business = memoryDb.findByGlobalKey<BusinessRow>(
    'businesses',
    (b) => b.code === input.businessCode.toLowerCase(),
  );
  if (!business) throw AppError.unauthorized('Negocio no encontrado');
  const user = memoryDb.get<UserRow>('users', input.userId, business.id);
  if (!user || !user.active) throw AppError.unauthorized('Usuario no disponible');

  if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
    throw AppError.rateLimited('Cuenta bloqueada temporalmente por intentos fallidos');
  }

  const ok = await verifyPin(input.pin, requireSecret(c.env, 'PIN_PEPPER'), user.pinHash);
  if (!ok) {
    const attempts = user.failedPinAttempts + 1;
    const lockedUntil =
      attempts >= MAX_PIN_ATTEMPTS
        ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString()
        : null;
    memoryDb.update<UserRow>('users', user.id, business.id, {
      failedPinAttempts: lockedUntil ? 0 : attempts,
      lockedUntil,
    });
    throw AppError.unauthorized(
      lockedUntil ? 'PIN incorrecto. Cuenta bloqueada 15 minutos.' : 'PIN incorrecto',
    );
  }
  memoryDb.update<UserRow>('users', user.id, business.id, {
    failedPinAttempts: 0,
    lockedUntil: null,
    lastLoginAt: new Date().toISOString(),
  });
  // El PIN de un vendedor otorga sesión con rol cashier (sin privilegios admin).
  return c.json(await issueSession(c, user, business, 'pin', input.deviceId));
});

authRoutes.post('/logout', requireAuth, async (c) => {
  const auth = c.get('auth');
  memoryDb.update('user_sessions', auth.sessionId, auth.businessId, {
    revokedAt: new Date().toISOString(),
  });
  memoryDb.insert('audit_logs', {
    id: uuid(),
    businessId: auth.businessId,
    userId: auth.userId,
    action: 'auth.logout',
    entity: 'session',
    entityId: auth.sessionId,
    metadata: null,
    createdAt: new Date().toISOString(),
  });
  return c.body(null, 204);
});

authRoutes.get('/me', requireAuth, async (c) => {
  const auth = c.get('auth');
  const user = memoryDb.get<UserRow>('users', auth.userId, auth.businessId)!;
  const business = memoryDb.get<BusinessRow>('businesses', auth.businessId, auth.businessId)!;
  return c.json({
    user: publicUser(user),
    business: {
      id: business.id,
      name: business.name,
      tradeName: business.tradeName,
      timezone: business.timezone,
      currency: business.currency,
      subscriptionStatus: business.subscriptionStatus,
      subscriptionExpiresAt: null,
      createdAt: business.createdAt,
    },
  });
});
