/**
 * @bodegacontrol/database — Esquema Drizzle ORM (PostgreSQL / Neon).
 * Multiempresa: TODA tabla operativa incluye business_id con FK a businesses.
 * Documentación detallada en docs/DATABASE.md.
 */
import {
  pgTable,
  uuid,
  varchar,
  char,
  text,
  numeric,
  boolean,
  timestamp,
  integer,
  jsonb,
  index,
  uniqueIndex,
  primaryKey,
  check,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// ---------- Helpers ----------
const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'string' }).notNull().defaultNow();
const money = (name: string) => numeric(name, { precision: 12, scale: 2 }).notNull();
const qty = (name: string) => numeric(name, { precision: 12, scale: 3 }).notNull();
const currencyCode = (name: string) => char(name, { length: 3 });

// ---------- Negocios y suscripción ----------
export const businesses = pgTable(
  'businesses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: varchar('code', { length: 40 }).notNull(), // identificador público tipo "la-bodega-de-juan"
    name: varchar('name', { length: 120 }).notNull(),
    tradeName: varchar('trade_name', { length: 120 }).notNull(),
    timezone: varchar('timezone', { length: 60 }).notNull().default('America/Lima'),
    currency: currencyCode('currency').notNull().default('PEN'),
    subscriptionStatus: varchar('subscription_status', { length: 20 })
      .notNull()
      .default('trial'), // trial | active | past_due | suspended | cancelled
    subscriptionPlan: varchar('subscription_plan', { length: 40 }).notNull().default('basico'),
    subscriptionStartedAt: timestamp('subscription_started_at', { withTimezone: true, mode: 'string' }),
    subscriptionExpiresAt: timestamp('subscription_expires_at', { withTimezone: true, mode: 'string' }),
    saleCounter: integer('sale_counter').notNull().default(0), // para códigos V-000001
    active: boolean('active').notNull().default(true),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    uniqueIndex('businesses_code_key').on(t.code),
    check('businesses_subscription_status_chk', sql`${t.subscriptionStatus} in ('trial','active','past_due','suspended','cancelled')`),
  ],
);

export const subscriptionPayments = pgTable(
  'subscription_payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    amount: money('amount'),
    method: varchar('method', { length: 30 }).notNull(), // transferencia | yape | efectivo | manual
    periodStart: timestamp('period_start', { withTimezone: true, mode: 'string' }).notNull(),
    periodEnd: timestamp('period_end', { withTimezone: true, mode: 'string' }).notNull(),
    note: text('note'),
    recordedByUserId: uuid('recorded_by_user_id'),
    createdAt: ts('created_at'),
  },
  (t) => [index('subscription_payments_business_idx').on(t.businessId, t.createdAt)],
);

// ---------- Usuarios y sesiones ----------
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    fullName: varchar('full_name', { length: 120 }).notNull(),
    email: varchar('email', { length: 254 }),
    // Hash de contraseña SOLO para administradores (login inicial fuerte).
    passwordHash: text('password_hash'),
    // PIN SIEMPRE hasheado (argon2id/scrypt vía WebCrypto en Workers). Nunca texto plano.
    pinHash: text('pin_hash').notNull(),
    role: varchar('role', { length: 20 }).notNull().default('cashier'), // admin | cashier
    active: boolean('active').notNull().default(true),
    mustChangePin: boolean('must_change_pin').notNull().default(false),
    failedPinAttempts: integer('failed_pin_attempts').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true, mode: 'string' }),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true, mode: 'string' }),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    index('users_business_idx').on(t.businessId),
    uniqueIndex('users_email_business_key').on(t.businessId, t.email).where(sql`${t.email} is not null`),
    check('users_role_chk', sql`${t.role} in ('admin','cashier')`),
  ],
);

export const devices = pgTable(
  'devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    fingerprint: varchar('fingerprint', { length: 64 }).notNull(), // hash estable enviado por el cliente
    label: varchar('label', { length: 80 }),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'string' }),
    lastSeenAt: ts('last_seen_at'),
    createdAt: ts('created_at'),
  },
  (t) => [uniqueIndex('devices_business_fingerprint_key').on(t.businessId, t.fingerprint)],
);

export const userSessions = pgTable(
  'user_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    deviceId: uuid('device_id').references(() => devices.id, { onDelete: 'set null' }),
    tokenFamily: varchar('token_family', { length: 64 }).notNull(), // rotación de refresh tokens
    authKind: varchar('auth_kind', { length: 10 }).notNull(), // password | pin
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'string' }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'string' }),
    createdAt: ts('created_at'),
  },
  (t) => [
    index('user_sessions_user_idx').on(t.userId),
    index('user_sessions_business_idx').on(t.businessId),
    check('user_sessions_auth_kind_chk', sql`${t.authKind} in ('password','pin')`),
  ],
);

// ---------- Catálogos ----------
export const categories = pgTable(
  'categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 60 }).notNull(),
    active: boolean('active').notNull().default(true),
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [uniqueIndex('categories_business_name_key').on(t.businessId, t.name)],
);

export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 150 }).notNull(),
    internalCode: varchar('internal_code', { length: 40 }),
    barcode: varchar('barcode', { length: 40 }),
    categoryId: uuid('category_id').references(() => categories.id, { onDelete: 'set null' }),
    purchasePrice: money('purchase_price'),
    salePrice: money('sale_price'),
    unit: varchar('unit', { length: 12 }).notNull().default('unidad'),
    minStock: qty('min_stock').notNull().default('0'),
    stock: qty('stock').notNull().default('0'), // puede ser negativo (política de negocio)
    active: boolean('active').notNull().default(true), // desactivar en vez de borrar
    deletedAt: timestamp('deleted_at', { withTimezone: true, mode: 'string' }), // borrado lógico
    createdAt: ts('created_at'),
    updatedAt: ts('updated_at'),
  },
  (t) => [
    index('products_business_active_idx').on(t.businessId, t.active),
    index('products_name_trgm_idx').on(sql`${t.name} gin_trgm_ops`),
    uniqueIndex('products_business_internal_code_key')
      .on(t.businessId, t.internalCode)
      .where(sql`${t.internalCode} is not null`),
    uniqueIndex('products_business_barcode_key')
      .on(t.businessId, t.barcode)
      .where(sql`${t.barcode} is not null`),
    check('products_prices_chk', sql`${t.purchasePrice} >= 0 and ${t.salePrice} >= 0`),
  ],
);

// ---------- Ventas ----------
export const sales = pgTable(
  'sales',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    operationId: uuid('operation_id').notNull(), // idempotencia (UUID generado en cliente)
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    cashSessionId: uuid('cash_session_id').references(() => cashSessions.id, {
      onDelete: 'set null',
    }),
    code: varchar('code', { length: 20 }).notNull(), // V-000123
    status: varchar('status', { length: 20 }).notNull().default('completed'), // completed | cancelled
    paymentMethod: varchar('payment_method', { length: 12 }).notNull(), // efectivo|yape|plin|otros
    subtotal: money('subtotal'),
    discount: money('discount').notNull().default('0'),
    total: money('total'),
    received: numeric('received', { precision: 12, scale: 2 }),
    change: numeric('change', { precision: 12, scale: 2 }),
    clientNote: text('client_note'),
    soldAt: timestamp('sold_at', { withTimezone: true, mode: 'string' }).notNull(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true, mode: 'string' }),
    cancelReason: text('cancel_reason'),
    cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'set null' }),
    // origen offline: la venta existió localmente antes de sincronizar
    syncedFromDeviceId: uuid('synced_from_device_id').references(() => devices.id, {
      onDelete: 'set null',
    }),
    createdAt: ts('created_at'),
  },
  (t) => [
    uniqueIndex('sales_business_operation_key').on(t.businessId, t.operationId), // anti-duplicado
    uniqueIndex('sales_business_code_key').on(t.businessId, t.code),
    index('sales_business_date_idx').on(t.businessId, t.soldAt),
    index('sales_business_user_idx').on(t.businessId, t.userId),
    check('sales_status_chk', sql`${t.status} in ('completed','cancelled')`),
    check('sales_payment_chk', sql`${t.paymentMethod} in ('efectivo','yape','plin','otros')`),
    check('sales_total_chk', sql`${t.total} >= 0`),
  ],
);

export const saleDetails = pgTable(
  'sale_details',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    saleId: uuid('sale_id')
      .notNull()
      .references(() => sales.id, { onDelete: 'cascade' }),
    businessId: uuid('business_id').notNull(), // redundante para aislamiento directo
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    productName: varchar('product_name', { length: 150 }).notNull(), // snapshot histórico
    quantity: qty('quantity'),
    unitPrice: money('unit_price'), // precio histórico aplicado
    unitCost: money('unit_cost'), // costo histórico para ganancia bruta
    lineTotal: money('line_total'),
  },
  (t) => [
    index('sale_details_sale_idx').on(t.saleId),
    index('sale_details_product_idx').on(t.businessId, t.productId),
    check('sale_details_qty_chk', sql`${t.quantity} > 0`),
  ],
);

// ---------- Compras ----------
export const purchases = pgTable(
  'purchases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    operationId: uuid('operation_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    supplier: varchar('supplier', { length: 120 }),
    reference: varchar('reference', { length: 60 }),
    total: money('total'),
    createdAt: ts('created_at'),
  },
  (t) => [
    uniqueIndex('purchases_business_operation_key').on(t.businessId, t.operationId),
    index('purchases_business_date_idx').on(t.businessId, t.createdAt),
  ],
);

export const purchaseDetails = pgTable(
  'purchase_details',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    purchaseId: uuid('purchase_id')
      .notNull()
      .references(() => purchases.id, { onDelete: 'cascade' }),
    businessId: uuid('business_id').notNull(),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    productName: varchar('product_name', { length: 150 }).notNull(),
    quantity: qty('quantity'),
    unitCost: money('unit_cost'),
    lineTotal: money('line_total'),
  },
  (t) => [index('purchase_details_purchase_idx').on(t.purchaseId)],
);

// ---------- Inventario ----------
// inventory_balances es el saldo por producto; products.stock se mantiene
// atomicamente dentro de la misma transacción (fuente única: balances).
export const inventoryBalances = pgTable(
  'inventory_balances',
  {
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    quantity: qty('quantity').notNull().default('0'), // permite negativo
    updatedAt: ts('updated_at'),
  },
  (t) => [primaryKey({ columns: [t.businessId, t.productId] })],
);

export const inventoryMovements = pgTable(
  'inventory_movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'restrict' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    type: varchar('type', { length: 12 }).notNull(), // sale | purchase | adjustment | reversal
    quantity: qty('quantity').notNull(), // +/- según dirección
    balanceAfter: qty('balance_after').notNull(),
    reason: text('reason'),
    referenceId: uuid('reference_id'), // sale_id / purchase_id / adjustment
    referenceTable: varchar('reference_table', { length: 30 }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: ts('created_at'),
  },
  (t) => [
    index('inventory_movements_product_idx').on(t.businessId, t.productId, t.createdAt),
    index('inventory_movements_business_date_idx').on(t.businessId, t.createdAt),
    check('inventory_movements_type_chk', sql`${t.type} in ('sale','purchase','adjustment','reversal')`),
    check('inventory_movements_qty_chk', sql`${t.quantity} <> 0`),
  ],
);

// ---------- Caja ----------
export const cashSessions = pgTable(
  'cash_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    openedByUserId: uuid('opened_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    openingAmount: money('opening_amount'),
    expectedCash: numeric('expected_cash', { precision: 12, scale: 2 }),
    countedCash: numeric('counted_cash', { precision: 12, scale: 2 }),
    difference: numeric('difference', { precision: 12, scale: 2 }),
    status: varchar('status', { length: 10 }).notNull().default('open'), // open | closed
    openedAt: ts('opened_at'),
    closedAt: timestamp('closed_at', { withTimezone: true, mode: 'string' }),
  },
  (t) => [
    index('cash_sessions_business_status_idx').on(t.businessId, t.status),
    check('cash_sessions_status_chk', sql`${t.status} in ('open','closed')`),
  ],
);

export const cashMovements = pgTable(
  'cash_movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => cashSessions.id, { onDelete: 'restrict' }),
    businessId: uuid('business_id').notNull(),
    type: varchar('type', { length: 10 }).notNull(), // open | sale | income | expense | close
    amount: money('amount'), // siempre positivo; direction indica signo
    direction: varchar('direction', { length: 3 }).notNull(), // in | out
    paymentMethod: varchar('payment_method', { length: 12 }), // solo 'efectivo' cuenta como caja
    referenceId: uuid('reference_id'),
    reason: text('reason'),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: ts('created_at'),
  },
  (t) => [
    index('cash_movements_session_idx').on(t.sessionId),
    check('cash_movements_type_chk', sql`${t.type} in ('open','sale','income','expense','close')`),
    check('cash_movements_direction_chk', sql`${t.direction} in ('in','out')`),
  ],
);

// ---------- Sincronización ----------
export const syncOperations = pgTable(
  'sync_operations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    deviceId: uuid('device_id').references(() => devices.id, { onDelete: 'set null' }),
    operationId: uuid('operation_id').notNull(), // UUID del cliente
    type: varchar('type', { length: 20 }).notNull(), // sale | purchase | saleCancel
    payload: jsonb('payload').notNull(), // JSONB reservado para payloads de sync
    status: varchar('status', { length: 12 }).notNull().default('processed'), // processed | rejected | conflict
    error: text('error'),
    receivedAt: ts('received_at'),
  },
  (t) => [
    uniqueIndex('sync_operations_business_operation_key').on(t.businessId, t.operationId),
    index('sync_operations_business_idx').on(t.businessId, t.receivedAt),
  ],
);

export const syncConflicts = pgTable(
  'sync_conflicts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id')
      .notNull()
      .references(() => businesses.id, { onDelete: 'cascade' }),
    operationId: uuid('operation_id').notNull(),
    kind: varchar('kind', { length: 30 }).notNull(), // negative_stock | stale_balance | duplicate
    detail: jsonb('detail').notNull(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true, mode: 'string' }),
    resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: ts('created_at'),
  },
  (t) => [index('sync_conflicts_business_idx').on(t.businessId, t.resolvedAt)],
);

// ---------- Auditoría ----------
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    businessId: uuid('business_id').notNull(),
    userId: uuid('user_id'),
    action: varchar('action', { length: 60 }).notNull(), // product.create, sale.cancel, user.pin_failed ...
    entity: varchar('entity', { length: 40 }),
    entityId: uuid('entity_id'),
    metadata: jsonb('metadata'),
    ip: varchar('ip', { length: 64 }),
    createdAt: ts('created_at'),
  },
  (t) => [index('audit_logs_business_date_idx').on(t.businessId, t.createdAt)],
);

export const schema = {
  businesses,
  subscriptionPayments,
  users,
  devices,
  userSessions,
  categories,
  products,
  sales,
  saleDetails,
  purchases,
  purchaseDetails,
  inventoryBalances,
  inventoryMovements,
  cashSessions,
  cashMovements,
  syncOperations,
  syncConflicts,
  auditLogs,
};
