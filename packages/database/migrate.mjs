// Aplica migrations/*.sql en orden, cada una en su transacción. Uso: pnpm db:migrate
// Usa DATABASE_URL_DIRECT (conexión directa de Neon, sin pooler) si existe.
import pg from 'pg';
import fs from 'node:fs';

const url = process.env.DATABASE_URL_DIRECT ?? process.env.DATABASE_URL;
if (!url) throw new Error('Define DATABASE_URL_DIRECT o DATABASE_URL');
const dir = new URL('./migrations/', import.meta.url);
const db = new pg.Client({ connectionString: url });
await db.connect();
await db.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
const done = new Set((await db.query('select name from schema_migrations')).rows.map((r) => r.name));
for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  if (done.has(f)) continue;
  await db.query('begin');
  try {
    await db.query(fs.readFileSync(new URL(f, dir), 'utf8'));
    await db.query('insert into schema_migrations (name) values ($1)', [f]);
    await db.query('commit');
    console.log('aplicada', f);
  } catch (e) {
    await db.query('rollback');
    console.error('falló', f);
    throw e;
  }
}
await db.end();
