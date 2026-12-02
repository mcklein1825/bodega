import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { neon } from '@neondatabase/serverless';
import type { Env } from './types';
import { AppError } from './errors/app-error';
import { authRoutes } from './routes/auth';
import { categoryRoutes } from './routes/categories';
import { productRoutes } from './routes/products';
import { saleRoutes } from './routes/sales';

const app = new Hono<{ Bindings: Env }>();

app.use('*', cors({ origin: (o, c) => ((c.env.ALLOWED_ORIGINS ?? '').split(',').includes(o) ? o : '') }));

app.get('/health', async (c) => {
  if (!c.env.DATABASE_URL) return c.json({ ok: true, db: 'sin configurar' });
  const [r] = await neon(c.env.DATABASE_URL).query('select now() as now');
  return c.json({ ok: true, db: 'postgres', now: r.now });
});

// Estas rutas aún usan el almacén en memoria: solo se exponen en desarrollo.
app.use('/v1/*', async (c, next) => {
  if (c.env.API_ENV !== 'local') return c.json({ error: { code: 'NOT_IMPLEMENTED', message: 'Pendiente de migrar a PostgreSQL' } }, 501);
  await next();
});
app.route('/v1/auth', authRoutes);
app.route('/v1/categories', categoryRoutes);
app.route('/v1/products', productRoutes);
app.route('/v1/sales', saleRoutes);

app.onError((e, c) => {
  if (e instanceof AppError) return c.json({ error: { code: e.code, message: e.message } }, e.status as 400);
  console.error(e);
  return c.json({ error: { code: 'INTERNAL', message: 'Error interno' } }, 500);
});

export default app;
