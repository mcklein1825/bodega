/**
 * Rutas de productos. Listado paginado con búsqueda y filtros.
 * Escritura solo para admin (product:write). El stock no se edita por PATCH:
 * se gestiona vía compras, ventas y ajustes (/api/inventory/adjustments).
 */
import { Hono } from 'hono';
import { productCreateSchema, productUpdateSchema } from '@bodegacontrol/shared';
import { domain } from '@bodegacontrol/shared';
import type { Env } from '../types';
import type { Variables } from '../middleware/auth';
import { requireAuth } from '../middleware/auth';
import { AppError } from '../errors/app-error';
import { memoryDb, uuid, type MemoryRow } from '../repositories/memory';
import { authorize } from '../policies/rbac';
import { createProduct, audit } from '../services/sales.service';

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
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export const productRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

productRoutes.use('*', requireAuth);

productRoutes.get('/', (c) => {
  const auth = c.get('auth');
  const page = Math.max(1, Number(c.req.query('page') ?? 1));
  const pageSize = Math.min(100, Math.max(1, Number(c.req.query('pageSize') ?? 20)));
  const q = (c.req.query('q') ?? '').toLowerCase();
  const categoryId = c.req.query('categoryId');
  const lowStock = c.req.query('lowStock') === '1';

  let rows = memoryDb.list<ProductRow>('products', auth.businessId).filter((p) => !p.deletedAt);
  if (q) {
    rows = rows.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.internalCode ?? '').toLowerCase().includes(q) ||
        (p.barcode ?? '') === q,
    );
  }
  if (categoryId) rows = rows.filter((p) => p.categoryId === categoryId);
  if (lowStock) rows = rows.filter((p) => domain.isLowStock(p.stock, p.minStock));
  rows.sort((a, b) => a.name.localeCompare(b.name));

  const total = rows.length;
  const data = rows.slice((page - 1) * pageSize, page * pageSize);
  return c.json({ data, page, pageSize, total, totalPages: Math.ceil(total / pageSize) || 1 });
});

productRoutes.get('/:id', (c) => {
  const auth = c.get('auth');
  const p = memoryDb.get<ProductRow>('products', c.req.param('id'), auth.businessId);
  if (!p || p.deletedAt) throw AppError.notFound('Producto no encontrado');
  return c.json(p);
});

productRoutes.post('/', async (c) => {
  const auth = c.get('auth');
  authorize(auth, 'product:write');
  const input = productCreateSchema.parse(await c.req.json());
  const p = createProduct(auth.businessId, auth.userId, {
    ...input,
    stock: input.stock ?? '0',
    active: input.active ?? true,
  });
  return c.json(p, 201);
});

productRoutes.patch('/:id', async (c) => {
  const auth = c.get('auth');
  authorize(auth, 'product:write');
  const id = c.req.param('id');
  const existing = memoryDb.get<ProductRow>('products', id, auth.businessId);
  if (!existing || existing.deletedAt) throw AppError.notFound('Producto no encontrado');
  const input = productUpdateSchema.parse(await c.req.json());
  if (input.internalCode && input.internalCode !== existing.internalCode) {
    const dup = memoryDb
      .list<ProductRow>('products', auth.businessId)
      .find((p) => p.internalCode === input.internalCode && p.id !== id);
    if (dup) throw AppError.conflict('Ya existe un producto con ese código interno');
  }
  const updated = memoryDb.update<ProductRow>('products', id, auth.businessId, input)!;
  audit(auth.businessId, auth.userId, 'product.update', 'product', id);
  return c.json(updated);
});

/** Desactivación lógica (no física si tiene historial). */
productRoutes.delete('/:id', (c) => {
  const auth = c.get('auth');
  authorize(auth, 'product:write');
  const id = c.req.param('id');
  const existing = memoryDb.get<ProductRow>('products', id, auth.businessId);
  if (!existing || existing.deletedAt) throw AppError.notFound('Producto no encontrado');
  const hasHistory = memoryDb
    .list<MemoryRow & { items?: unknown[] }>('sales', auth.businessId)
    .some((s) => (s.items ?? []).some((i) => (i as { productId: string }).productId === id));
  if (hasHistory) {
    memoryDb.update<ProductRow>('products', id, auth.businessId, { active: false });
    audit(auth.businessId, auth.userId, 'product.deactivate', 'product', id);
    return c.json({ deactivated: true, reason: 'El producto tiene historial y se desactivó en lugar de eliminarse.' });
  }
  memoryDb.update<ProductRow>('products', id, auth.businessId, {
    active: false,
    deletedAt: new Date().toISOString(),
  });
  audit(auth.businessId, auth.userId, 'product.delete', 'product', id);
  return c.body(null, 204);
});
