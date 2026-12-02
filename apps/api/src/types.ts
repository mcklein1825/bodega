export interface Env {
  DATABASE_URL?: string;
  JWT_SECRET?: string;
  PIN_PEPPER?: string; // separado de JWT_SECRET
  ALLOWED_ORIGINS?: string;
  API_ENV?: string; // 'local' habilita almacenamiento en memoria (solo desarrollo)
}

/** Contexto de autenticación resuelto desde el token de sesión. */
export interface AuthContext {
  userId: string;
  businessId: string;
  role: 'admin' | 'cashier';
  sessionId: string;
  deviceId: string | null;
  authKind: 'password' | 'pin';
}
