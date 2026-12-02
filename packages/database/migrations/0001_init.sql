-- BodegaControl 0001: esquema base multiempresa.
-- Reglas: todo registro lleva business_id; las referencias entre tablas son
-- COMPUESTAS (id, business_id) para impedir referencias entre negocios.
create extension if not exists pg_trgm;

create function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create function forbid_delete() returns trigger language plpgsql as $$
begin raise exception 'Registro histórico en %: no se puede borrar', tg_table_name; end $$;

create table businesses (
  id uuid primary key default gen_random_uuid(),
  code varchar(40) not null unique,
  name varchar(120) not null,
  trade_name varchar(120) not null,
  timezone varchar(60) not null default 'America/Lima',
  currency char(3) not null default 'PEN',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null unique references businesses(id),
  status varchar(10) not null default 'trial' check (status in ('trial','active','past_due','suspended','cancelled')),
  plan varchar(40) not null default 'basico',
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table subscription_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  amount numeric(12,2) not null check (amount > 0),
  method varchar(20) not null,
  period_start timestamptz not null,
  period_end timestamptz not null check (period_end > period_start),
  note text,
  created_at timestamptz not null default now()
);
create table users (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  full_name varchar(120) not null,
  email varchar(254),
  password_hash text,
  pin_hash text not null,
  role varchar(10) not null default 'cashier' check (role in ('admin','cashier')),
  active boolean not null default true,
  failed_pin_attempts int not null default 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, business_id)
);
create unique index users_business_email on users (business_id, lower(email)) where email is not null;
create table devices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  fingerprint varchar(64) not null,
  label varchar(80),
  ticket_prefix varchar(4) not null, -- prefijo de ticket único por dispositivo (ventas offline)
  revoked_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, business_id), unique (business_id, fingerprint), unique (business_id, ticket_prefix)
);
create table user_sessions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  user_id uuid not null,
  device_id uuid,
  auth_kind varchar(10) not null check (auth_kind in ('password','pin')),
  token_family varchar(64) not null,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (user_id, business_id) references users(id, business_id),
  foreign key (device_id, business_id) references devices(id, business_id)
);
create table categories (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  name varchar(60) not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, business_id), unique (business_id, name)
);
create table products (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  name varchar(150) not null,
  internal_code varchar(40),
  barcode varchar(40),
  category_id uuid,
  purchase_price numeric(12,2) not null check (purchase_price >= 0),
  sale_price numeric(12,2) not null check (sale_price >= 0),
  avg_cost numeric(12,4) not null default 0 check (avg_cost >= 0), -- costo promedio ponderado
  unit varchar(12) not null default 'unidad',
  min_stock numeric(12,3) not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, business_id),
  foreign key (category_id, business_id) references categories(id, business_id)
);
create unique index products_code on products (business_id, internal_code) where internal_code is not null;
create unique index products_barcode on products (business_id, barcode) where barcode is not null;
create index products_name_trgm on products using gin (name gin_trgm_ops);
-- Fuente ÚNICA del stock (no existe products.stock). Puede ser negativo.
create table inventory_balances (
  business_id uuid not null,
  product_id uuid not null,
  quantity numeric(12,3) not null default 0,
  updated_at timestamptz not null default now(),
  primary key (business_id, product_id),
  foreign key (product_id, business_id) references products(id, business_id)
);
create table inventory_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  product_id uuid not null,
  user_id uuid not null,
  type varchar(12) not null check (type in ('sale','purchase','adjustment','reversal')),
  quantity numeric(12,3) not null check (quantity <> 0),
  balance_after numeric(12,3) not null,
  unit_cost numeric(12,4),
  reason text,
  reference_table varchar(30),
  reference_id uuid,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  foreign key (product_id, business_id) references products(id, business_id),
  foreign key (user_id, business_id) references users(id, business_id)
);
create index inv_mov_product on inventory_movements (business_id, product_id, occurred_at desc);
create table cash_sessions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  opened_by uuid not null,
  closed_by uuid,
  opening_amount numeric(12,2) not null check (opening_amount >= 0),
  expected_cash numeric(12,2),
  counted_cash numeric(12,2),
  status varchar(6) not null default 'open' check (status in ('open','closed')),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  unique (id, business_id),
  foreign key (opened_by, business_id) references users(id, business_id),
  foreign key (closed_by, business_id) references users(id, business_id)
);
create unique index cash_one_open_per_user on cash_sessions (business_id, opened_by) where status = 'open';
create table cash_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  session_id uuid not null,
  user_id uuid not null,
  type varchar(10) not null check (type in ('income','expense','sale_cash','reversal')),
  direction varchar(3) not null check (direction in ('in','out')),
  amount numeric(12,2) not null check (amount > 0),
  reason text,
  reference_id uuid,
  created_at timestamptz not null default now(),
  foreign key (session_id, business_id) references cash_sessions(id, business_id),
  foreign key (user_id, business_id) references users(id, business_id)
);
create table sales (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  operation_id uuid not null,
  user_id uuid not null,
  device_id uuid,
  cash_session_id uuid,
  ticket_no varchar(30) not null, -- prefijo del dispositivo + secuencia local
  status varchar(10) not null default 'completed' check (status in ('completed','cancelled')),
  payment_method varchar(10) not null check (payment_method in ('efectivo','yape','plin','otros')),
  subtotal numeric(12,2) not null check (subtotal >= 0),
  discount numeric(12,2) not null default 0 check (discount >= 0),
  total numeric(12,2) not null check (total >= 0),
  received_amount numeric(12,2),
  change_amount numeric(12,2),
  sold_at timestamptz not null,           -- reloj del dispositivo
  received_at timestamptz not null default now(), -- reloj del servidor
  cancelled_at timestamptz, cancelled_by uuid, cancel_reason text,
  unique (id, business_id), unique (business_id, operation_id), unique (business_id, ticket_no),
  check (discount <= subtotal),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  foreign key (user_id, business_id) references users(id, business_id),
  foreign key (cancelled_by, business_id) references users(id, business_id),
  foreign key (device_id, business_id) references devices(id, business_id),
  foreign key (cash_session_id, business_id) references cash_sessions(id, business_id)
);
create index sales_date on sales (business_id, sold_at desc);
create table sale_details (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  sale_id uuid not null,
  product_id uuid not null,
  product_name varchar(150) not null, -- copia histórica
  quantity numeric(12,3) not null check (quantity > 0),
  unit_price numeric(12,2) not null check (unit_price >= 0),
  unit_cost numeric(12,4) not null check (unit_cost >= 0),
  line_total numeric(12,2) not null check (line_total >= 0),
  foreign key (sale_id, business_id) references sales(id, business_id),
  foreign key (product_id, business_id) references products(id, business_id)
);
create index sale_details_sale on sale_details (sale_id);
create table purchases (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  operation_id uuid not null,
  user_id uuid not null,
  supplier varchar(120),
  total numeric(12,2) not null check (total >= 0),
  occurred_at timestamptz not null default now(),
  unique (id, business_id), unique (business_id, operation_id),
  foreign key (user_id, business_id) references users(id, business_id)
);
create table purchase_details (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  purchase_id uuid not null,
  product_id uuid not null,
  product_name varchar(150) not null,
  quantity numeric(12,3) not null check (quantity > 0),
  unit_cost numeric(12,4) not null check (unit_cost >= 0),
  line_total numeric(12,2) not null check (line_total >= 0),
  foreign key (purchase_id, business_id) references purchases(id, business_id),
  foreign key (product_id, business_id) references products(id, business_id)
);
create table sync_operations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  device_id uuid,
  operation_id uuid not null,
  type varchar(20) not null,
  status varchar(10) not null default 'processed' check (status in ('processed','rejected','conflict')),
  result jsonb, -- se devuelve tal cual ante un reenvío
  error text,
  received_at timestamptz not null default now(),
  unique (business_id, operation_id),
  foreign key (device_id, business_id) references devices(id, business_id)
);
create table sync_conflicts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  operation_id uuid not null,
  kind varchar(30) not null, -- negative_stock | price_mismatch | ...
  detail jsonb not null,
  resolved_at timestamptz,
  resolved_by uuid,
  created_at timestamptz not null default now(),
  foreign key (resolved_by, business_id) references users(id, business_id)
);
create table audit_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references businesses(id),
  user_id uuid,
  action varchar(60) not null,
  entity varchar(40), entity_id uuid,
  metadata jsonb, ip varchar(64),
  created_at timestamptz not null default now()
);
create index audit_date on audit_logs (business_id, created_at desc);

do $$ declare t text; begin
  foreach t in array array['businesses','subscriptions','users','categories','products'] loop
    execute format('create trigger %I_upd before update on %I for each row execute function set_updated_at()', t, t);
  end loop;
  foreach t in array array['sales','sale_details','purchases','purchase_details','inventory_movements','audit_logs'] loop
    execute format('create trigger %I_nodel before delete on %I for each row execute function forbid_delete()', t, t);
  end loop;
end $$;
