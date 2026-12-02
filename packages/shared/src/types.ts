/**
 * @bodegacontrol/shared — Tipos de dominio compartidos entre web y API.
 * Fuente única de verdad para contratos; la API SIEMPRE revalida entradas.
 */

// ---------- Identidad y roles ----------
export type UserRole = 'admin' | 'cashier';
export type SubscriptionStatus = 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled';
export type PaymentMethod = 'efectivo' | 'yape' | 'plin' | 'otros';
export type SaleStatus = 'completed' | 'cancelled';
export type MovementType = 'sale' | 'purchase' | 'adjustment' | 'reversal';
export type CashMovementType = 'open' | 'sale' | 'income' | 'expense' | 'close';

// ---------- Entidades ----------
export interface Business {
  id: string;
  name: string;
  tradeName: string;
  timezone: string; // America/Lima por defecto
  currency: string; // PEN
  subscriptionStatus: SubscriptionStatus;
  subscriptionExpiresAt: string | null;
  createdAt: string;
}

export interface User {
  id: string;
  businessId: string;
  fullName: string;
  role: UserRole;
  active: boolean;
  mustChangePin: boolean;
  createdAt: string;
}

export interface Category {
  id: string;
  businessId: string;
  name: string;
  active: boolean;
  productCount?: number;
}

export interface Product {
  id: string;
  businessId: string;
  name: string;
  internalCode: string | null;
  barcode: string | null;
  categoryId: string | null;
  categoryName: string | null;
  purchasePrice: string; // NUMERIC(12,2) como string para evitar errores de punto flotante
  salePrice: string;
  unit: string;
  minStock: string;
  stock: string; // saldo actual (puede ser negativo según política)
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SaleItem {
  productId: string;
  productName: string;
  quantity: string;
  unitPrice: string; // precio histórico aplicado
  unitCost: string; // costo histórico aplicado
  lineTotal: string;
}

export interface Sale {
  id: string;
  operationId: string; // UUID de idempotencia (generado en cliente)
  businessId: string;
  userId: string;
  userName: string;
  cashSessionId: string | null;
  code: string; // ej. V-000123
  status: SaleStatus;
  paymentMethod: PaymentMethod;
  subtotal: string;
  discount: string;
  total: string;
  received: string | null;
  change: string | null;
  items: SaleItem[];
  soldAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
}

export interface PurchaseItem {
  productId: string;
  productName: string;
  quantity: string;
  unitCost: string;
  lineTotal: string;
}

export interface Purchase {
  id: string;
  operationId: string;
  businessId: string;
  userId: string;
  userName: string;
  supplier: string | null;
  reference: string | null;
  total: string;
  items: PurchaseItem[];
  createdAt: string;
}

export interface InventoryMovement {
  id: string;
  productId: string;
  productName: string;
  type: MovementType;
  quantity: string; // positivo = entrada, negativo = salida
  balanceAfter: string;
  reason: string | null;
  referenceId: string | null;
  userId: string;
  userName: string;
  createdAt: string;
}

export interface CashSession {
  id: string;
  businessId: string;
  openedByUserId: string;
  openedByName: string;
  openingAmount: string;
  expectedCash: string | null;
  countedCash: string | null;
  difference: string | null;
  status: 'open' | 'closed';
  openedAt: string;
  closedAt: string | null;
}

export interface AuditLogEntry {
  id: string;
  userId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

// ---------- DTOs de respuesta ----------
export interface DashboardSummary {
  todaySalesTotal: string;
  todaySalesCount: number;
  activeProducts: number;
  lowStockProducts: number;
  negativeStockProducts: number;
  recentSales: Array<Pick<Sale, 'id' | 'code' | 'total' | 'paymentMethod' | 'userName' | 'soldAt'>>;
  topProducts: Array<{ productId: string; productName: string; quantitySold: string; totalSold: string }>;
  grossProfitToday: string; // ganancia bruta estimada del día
}

export interface Paginated<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

// Formato uniforme de error de la API
export interface ApiErrorBody {
  error: {
    code:
      | 'VALIDATION_ERROR'
      | 'UNAUTHORIZED'
      | 'FORBIDDEN'
      | 'NOT_FOUND'
      | 'CONFLICT'
      | 'RATE_LIMITED'
      | 'SUBSCRIPTION_RESTRICTED'
      | 'INTERNAL_ERROR';
    message: string;
    details?: unknown;
  };
}

export const UNITS = ['unidad', 'kg', 'g', 'l', 'ml', 'pack', 'docena', 'bolsa'] as const;
export type Unit = (typeof UNITS)[number];

export const PAYMENT_METHODS: PaymentMethod[] = ['efectivo', 'yape', 'plin', 'otros'];

export const TICKET_DISCLAIMER =
  'DOCUMENTO INTERNO - NO ES COMPROBANTE DE PAGO TRIBUTARIO';
