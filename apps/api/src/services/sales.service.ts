/**
 * Servicios de dominio. Toda regla crítica (totales, stock, idempotencia,
 * permisos) vive aquí — nunca en controladores ni en el frontend.
 */
import { domain, type Sale } from '@bodegacontrol/shared';
import { AppError } from '../errors/app-error';
import { memoryDb, uuid, type MemoryRow } from '../repositories/memory';

interface ProductRow extends MemoryRow {
  name: string;
  internalCode: string | null;
  barcode: string | null;
  categoryId: string | null;
  purchasePrice: string;
  salePrice: string;
  unit: string;
  minStock: string;
  stock: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

const T = {
  products: 'products',
  sales: 'sales',
  saleItems: 'sale_items',
  movements: 'inventory_movements',
  audit: 'audit_logs',
} as const;

export function audit(businessId: string, userId: string | null, action: string, entity?: string, entityId?: string, metadata?: Record<string, unknown>) {
  memoryDb.insert(T.audit, {
    id: uuid(),
    businessId,
    userId,
    action,
    entity: entity ?? null,
    entityId: entityId ?? null,
    metadata: metadata ?? null,
    createdAt: new Date().toISOString(),
  });
}

/** Crea producto con validación de unicidad por negocio. */
export function createProduct(
  businessId: string,
  userId: string,
  input: Omit<ProductRow, 'id' | 'businessId' | 'createdAt' | 'updatedAt'>,
): ProductRow {
  if (input.internalCode) {
    const dup = memoryDb
      .list<ProductRow>(T.products, businessId)
      .find((p) => p.internalCode === input.internalCode);
    if (dup) throw AppError.conflict('Ya existe un producto con ese código interno');
  }
  if (input.barcode) {
    const dup = memoryDb
      .list<ProductRow>(T.products, businessId)
      .find((p) => p.barcode === input.barcode);
    if (dup) throw AppError.conflict('Ya existe un producto con ese código de barras');
  }
  const now = new Date().toISOString();
  const row: ProductRow = {
    ...input,
    id: uuid(),
    businessId,
    createdAt: now,
    updatedAt: now,
  };
  memoryDb.insert(T.products, row);
  audit(businessId, userId, 'product.create', 'product', row.id);
  return row;
}

/**
 * Registra una venta (misma lógica online y sync).
 * - Recalcula precios/totales desde el catálogo del servidor (el cliente solo
 *   envía productId + quantity).
 * - Idempotencia por operationId: reenvíos devuelven la venta existente.
 * - Descuenta stock atómicamente; permite negativo y genera alerta/conflicto.
 * - Registra movimiento de inventario por ítem.
 */
export function registerSale(
  auth: { businessId: string; userId: string },
  input: {
    operationId: string;
    paymentMethod: 'efectivo' | 'yape' | 'plin' | 'otros';
    items: Array<{ productId: string; quantity: string }>;
    discount: string;
    received?: string;
    soldAt?: string;
    deviceId?: string | null;
  },
): { sale: Sale; warnings: string[] } {
  const { businessId, userId } = auth;

  // --- Idempotencia: ¿ya procesada? ---
  const existing = memoryDb
    .list<SaleRow>(T.sales, businessId)
    .find((s) => s.operationId === input.operationId);
  if (existing) {
    return { sale: toSaleDto(existing), warnings: [] };
  }

  // --- Resolver productos desde catálogo del SERVIDOR ---
  const products = memoryDb.list<ProductRow>(T.products, businessId);
  const byId = new Map(products.map((p) => [p.id, p]));
  const resolved = input.items.map((it) => {
    const p = byId.get(it.productId);
    if (!p) throw AppError.validation(`Producto inexistente o de otro negocio: ${it.productId}`);
    if (!p.active) throw AppError.validation(`El producto "${p.name}" está desactivado`);
    return { product: p, quantity: it.quantity };
  });

  // Totales calculados en servidor, no confiando en el cliente.
  const totals = domain.computeSaleTotals({
    items: resolved.map((r) => ({ quantity: r.quantity, unitPrice: r.product.salePrice })),
    discount: input.discount,
  });

  let change: string | null = null;
  if (input.paymentMethod === 'efectivo') {
    if (!input.received) throw AppError.validation('Para pago en efectivo se requiere el monto recibido');
    try {
      change = domain.computeChange(input.received, totals.total);
    } catch {
      throw AppError.validation('El monto recibido es menor al total');
    }
  }

  const warnings: string[] = [];
  const now = new Date().toISOString();
  const saleId = uuid();
  const code = nextSaleCode(businessId);

  // --- Stock: actualización atómica por fila (en PG: UPDATE ... RETURNING) ---
  for (const r of resolved) {
    const newStock = String(Number(r.product.stock) - Number(r.quantity));
    memoryDb.update<ProductRow>(T.products, r.product.id, businessId, { stock: newStock });
    memoryDb.insert(T.movements, {
      id: uuid(),
      businessId,
      productId: r.product.id,
      productName: r.product.name,
      type: 'sale',
      quantity: String(-Number(r.quantity)),
      balanceAfter: newStock,
      reason: `Venta ${code}`,
      referenceId: saleId,
      referenceTable: 'sales',
      userId,
      createdAt: now,
    });
    if (Number(newStock) < 0) {
      warnings.push(`"${r.product.name}" quedó con stock negativo (${newStock})`);
      insertConflict(businessId, input.operationId, 'negative_stock', {
        productId: r.product.id,
        stock: newStock,
      });
    } else if (domain.isLowStock(newStock, r.product.minStock)) {
      warnings.push(`"${r.product.name}" alcanzó su stock mínimo`);
    }
  }

  const row: SaleRow = {
    id: saleId,
    businessId,
    operationId: input.operationId,
    userId,
    code,
    status: 'completed',
    paymentMethod: input.paymentMethod,
    subtotal: totals.subtotal,
    discount: totals.discount,
    total: totals.total,
    received: input.received ?? null,
    change,
    soldAt: input.soldAt ?? now,
    cancelledAt: null,
    cancelReason: null,
    items: resolved.map((r) => ({
      productId: r.product.id,
      productName: r.product.name,
      quantity: r.quantity,
      unitPrice: r.product.salePrice,
      unitCost: r.product.purchasePrice, // costo histórico
      lineTotal: domain.lineTotal(r.quantity, r.product.salePrice),
    })),
    createdAt: now,
  };
  memoryDb.insert(T.sales, row);
  audit(businessId, userId, 'sale.create', 'sale', saleId, { code, total: totals.total });
  return { sale: toSaleDto(row), warnings };
}

/** Anulación por reversión: revierte stock, crea movimientos tipo reversal. */
export function cancelSale(auth: { businessId: string; userId: string }, saleId: string, reason: string): Sale {
  const sale = memoryDb.get<SaleRow>(T.sales, saleId, auth.businessId);
  if (!sale) throw AppError.notFound('Venta no encontrada');
  if (sale.status === 'cancelled') throw AppError.conflict('La venta ya está anulada');

  const now = new Date().toISOString();
  for (const item of sale.items) {
    const p = memoryDb.get<ProductRow>(T.products, item.productId, auth.businessId);
    if (!p) continue;
    const newStock = String(Number(p.stock) + Number(item.quantity));
    memoryDb.update<ProductRow>(T.products, p.id, auth.businessId, { stock: newStock });
    memoryDb.insert(T.movements, {
      id: uuid(),
      businessId: auth.businessId,
      productId: p.id,
      productName: p.name,
      type: 'reversal',
      quantity: String(Number(item.quantity)),
      balanceAfter: newStock,
      reason: `Anulación de ${sale.code}: ${reason}`,
      referenceId: sale.id,
      referenceTable: 'sales',
      userId: auth.userId,
      createdAt: now,
    });
  }
  memoryDb.update<SaleRow>(T.sales, saleId, auth.businessId, {
    status: 'cancelled',
    cancelledAt: now,
    cancelReason: reason,
    cancelledBy: auth.userId,
  });
  audit(auth.businessId, auth.userId, 'sale.cancel', 'sale', saleId, { reason });
  return toSaleDto({ ...sale, status: 'cancelled', cancelledAt: now, cancelReason: reason });
}

// ---------- helpers ----------
interface SaleItemRow {
  productId: string;
  productName: string;
  quantity: string;
  unitPrice: string;
  unitCost: string;
  lineTotal: string;
}

interface SaleRow extends MemoryRow {
  operationId: string;
  userId: string;
  code: string;
  status: 'completed' | 'cancelled';
  paymentMethod: 'efectivo' | 'yape' | 'plin' | 'otros';
  subtotal: string;
  discount: string;
  total: string;
  received: string | null;
  change: string | null;
  items: SaleItemRow[];
  soldAt: string;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
}

function nextSaleCode(businessId: string): string {
  const count = memoryDb.list(T.sales, businessId).length + 1;
  return `V-${String(count).padStart(6, '0')}`;
}

function insertConflict(businessId: string, operationId: string, kind: string, detail: Record<string, unknown>) {
  memoryDb.insert('sync_conflicts', {
    id: uuid(),
    businessId,
    operationId,
    kind,
    detail,
    resolvedAt: null,
    createdAt: new Date().toISOString(),
  });
}

function toSaleDto(row: SaleRow): Sale {
  return {
    id: row.id,
    operationId: row.operationId,
    businessId: row.businessId,
    userId: row.userId,
    userName: '',
    cashSessionId: null,
    code: row.code,
    status: row.status,
    paymentMethod: row.paymentMethod,
    subtotal: row.subtotal,
    discount: row.discount,
    total: row.total,
    received: row.received,
    change: row.change,
    items: row.items,
    soldAt: row.soldAt,
    cancelledAt: row.cancelledAt,
    cancelReason: row.cancelReason,
  };
}

export const memorySales = {
  list(businessId: string): Sale[] {
    return memoryDb.list<SaleRow>(T.sales, businessId).map(toSaleDto);
  },
};
