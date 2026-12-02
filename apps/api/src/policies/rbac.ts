/**
 * Políticas de autorización. El negocio SIEMPRE proviene del token, nunca del body.
 * - admin: controla todo el negocio; login por contraseña o PIN.
 * - cashier (vendedor): opera POS y consulta; NO accede a endpoints administrativos
 *   (crear empleados, cambiar productos, anular ventas, reportes sensibles).
 */
import type { AuthContext } from '../types';
import { AppError } from '../errors/app-error';

export type Action =
  | 'product:write'
  | 'category:write'
  | 'sale:create'
  | 'sale:cancel'
  | 'purchase:write'
  | 'inventory:adjust'
  | 'cash:manage'
  | 'employee:manage'
  | 'business:write'
  | 'reports:view'
  | 'sync:push';

const CASHIER_ALLOWED: Set<Action> = new Set([
  'sale:create',
  'purchase:write',
  'cash:manage',
  'sync:push',
]);

export function authorize(auth: AuthContext, action: Action): void {
  if (auth.role === 'admin') return;
  if (!CASHIER_ALLOWED.has(action)) {
    throw AppError.forbidden('Tu rol no permite esta operación');
  }
}

/** Reglas de suscripción: operaciones comerciales bloqueadas si suspendida/cancelada. */
export function assertSubscriptionAllowsOperations(status: string): void {
  if (status === 'suspended' || status === 'cancelled') {
    throw AppError.subscriptionRestricted(
      'La suscripción está inactiva. Puedes consultar y exportar datos, pero no registrar nuevas operaciones.',
    );
  }
}
