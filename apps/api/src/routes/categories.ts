/**
 * Rutas de categorías (CRUD con desactivación lógica).
 */
import { Hono } from 'hono';
import { categoryCreateSchema, categoryUpdateSchema } from '@bodegacontrol/shared';
import type { Env } from '../types';
import type { Variables } from '../middleware/auth';
import { requireAuth } from '../middleware/auth';
import { AppError } from '../errors/app-error';
import { memoryDb, uuid, type MemoryRow } from '../repositories/memory';
import { authorize } from '../policies/rbac';

interface CategoryRow extends MemoryRow {
  name: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export const categoryRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();
categoryRoutes.use('*', requireAuth);

categoryRoutes.get('/', (c) => {
  const auth = c.get('auth');
  const rows = memoryDb.list<CategoryRow>('categories', auth.businessId);
  const products = memoryDb.list<MemoryRow & { categoryId: string | null }>('products', auth.businessId);
  return c.json(
    rows
      .map((r) => ({
        ...r,
        productCount: products.filter((p) => p.categoryId === r.id && !p.deletedAt).length,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
});

categoryRoutes.post('/', async (c) => {
  const auth = c.get('auth');
  authorize(auth, 'category:write');
  const input = categoryCreateSchema.parse(await c.req.json());
  const dup = memoryDb
    .list<CategoryRow>('categories', auth.businessId)
    .find((x) => x.name.toLowerCase() === input.name.toLowerCase());
  if (dup) throw AppError.conflict('Ya existe una categoría con ese nombre');
  const now = new Date().toISOString();
  const row = memoryDb.insert<CategoryRow>('categories', {
    id: uuid(),
    businessId: auth.businessId,
    name: input.name,
    active: input.active,
    createdAt: now,
    updatedAt: now,
  });
  return c.json(row, 201);
});

categoryRoutes.patch('/:id', async (c) => {
  const auth = c.get('auth');
  authorize(auth, 'category:write');
  const id = c.req.param('id');
  const existing = memoryDb.get<CategoryRow>('categories', id, auth.businessId);
  if (!existing) throw AppError.notFound('Categoría no encontrada');
  const input = categoryUpdateSchema.parse(await c.req.json());
  return c.json(memoryDb.update<CategoryRow>('categories', id, auth.businessId, input)!);
});
