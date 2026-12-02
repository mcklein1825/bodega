import { neon } from '@neondatabase/serverless';
import type { Env } from '../types';

export interface RegisterSaleInput {
  business_id: string; user_id: string; // SIEMPRE del token, nunca del cliente
  operation_id: string; ticket_no: string; payment_method: string;
  device_id?: string; cash_session_id?: string; sold_at?: string;
  discount?: string; received?: string;
  items: { product_id: string; quantity: string; unit_price?: string }[];
}

/** Una llamada HTTP = una transacción en PostgreSQL (función register_sale). */
export async function registerSale(env: Env, input: RegisterSaleInput) {
  if (!env.DATABASE_URL) throw new Error('DATABASE_URL no configurada');
  const rows = await neon(env.DATABASE_URL).query('select register_sale($1::jsonb) as r', [JSON.stringify(input)]);
  return rows[0].r as { sale_id: string; ticket_no: string; total: number; negative_stock: boolean };
}
