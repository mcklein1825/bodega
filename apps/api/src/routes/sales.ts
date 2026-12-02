/**
 * Rutas del POS / ventas.
 * POST /api/sales usa la MISMA lógica de negocio que /api/sync/push
 * (sales.service.registerSale): sin duplicación, recalculando totales y
 * stock en servidor, con idempotencia por operationId.
 */
import { Hono } from 'hono';
import { saleCreateSchema, saleCancelSchema } from '@bodegacontrol/shared';
import type { Env } from '../types';
import type { Variables } from '../middleware/auth';
import { requireAuth } from '../middleware/auth';
import { AppError } from '../errors/app-error';
import { memoryDb, type MemoryRow } from '../repositories/memory';
import { authorize, assertSubscriptionAllowsOperations } from '../policies/rbac';
import { registerSale, cancelSale, memorySales } from '../services/sales.service';

export const saleRoutes = new Hono<{ Bindings: Env; Variables: Variables }>();

saleRoutes.use('*', requireAuth);

saleRoutes.get('/', (c) => {
  const auth = c.get('auth');
  const sales = memorySales.list(auth.businessId).sort((a, b) => b.soldAt.localeCompare(a.soldAt));
  const from = c.req.query('from');
  const to = c.req.query('to');
  const filtered = sales.filter(
    (s) => (!from || s.soldAt >= from) && (!to || s.soldAt <= to),
  );
  return c.json(filtered);
});

saleRoutes.get('/:id', (c) => {
  const auth = c.get('auth');
  const sale = memorySales.list(auth.businessId).find((s) => s.id === c.req.param('id'));
  if (!sale) throw AppError.notFound('Venta no encontrada');
  return c.json(sale);
});

saleRoutes.post('/', async (c) => {
  const auth = c.get('auth');
  authorize(auth, 'sale:create');
  const business = memoryDb.get<MemoryRow & { subscriptionStatus: string }>(
    'businesses',
    auth.businessId,
    auth.businessId,
  );
  if (business) assertSubscriptionAllowsOperations(business.subscriptionStatus);

  const input = saleCreateSchema.parse(await c.req.json());
  const result = registerSale(auth, input);
  return c.json(result, 201); // { sale, warnings }
});

saleRoutes.post('/:id/cancel', async (c) => {
  const auth = c.get('auth');
  authorize(auth, 'sale:cancel'); // solo admin
  const { reason } = saleCancelSchema.parse(await c.req.json());
  const sale = cancelSale(auth, c.req.param('id'), reason);
  return c.json({ sale });
});
