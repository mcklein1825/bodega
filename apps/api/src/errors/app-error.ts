/**
 * Errores de aplicación con código y status HTTP uniforme (ApiErrorBody).
 */
export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'SUBSCRIPTION_RESTRICTED'
  | 'INTERNAL_ERROR';

const STATUS: Record<ApiErrorCode, number> = {
  VALIDATION_ERROR: 422,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  SUBSCRIPTION_RESTRICTED: 402,
  INTERNAL_ERROR: 500,
};

export class AppError extends Error {
  readonly code: ApiErrorCode;
  readonly details?: unknown;

  constructor(code: ApiErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.details = details;
  }

  get status(): number {
    return STATUS[this.code];
  }

  toBody() {
    return {
      error: {
        code: this.code,
        message: this.message,
        ...(this.details !== undefined ? { details: this.details } : {}),
      },
    };
  }

  static validation(message = 'Datos inválidos', details?: unknown) {
    return new AppError('VALIDATION_ERROR', message, details);
  }
  static unauthorized(message = 'No autenticado') {
    return new AppError('UNAUTHORIZED', message);
  }
  static forbidden(message = 'Sin permiso para esta acción') {
    return new AppError('FORBIDDEN', message);
  }
  static notFound(message = 'Recurso no encontrado') {
    return new AppError('NOT_FOUND', message);
  }
  static conflict(message = 'Conflicto con el estado actual') {
    return new AppError('CONFLICT', message);
  }
  static rateLimited(message = 'Demasiados intentos. Espera antes de reintentar.') {
    return new AppError('RATE_LIMITED', message);
  }
  static subscriptionRestricted(message = 'La suscripción no permite esta operación') {
    return new AppError('SUBSCRIPTION_RESTRICTED', message);
  }
}
