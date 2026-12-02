/**
 * Lógica de negocio compartida y puramente determinista (sin dependencias).
 * Los cálculos monetarios usan enteros en céntimos para evitar errores de
 * punto flotante; las cadenas NUMERIC se convierten con `penToCents`.
 */

/** Convierte "12.34" -> 1234 céntimos. Lanza si el formato es inválido. */
export function penToCents(value: string): number {
  const m = /^(-?)(\d{1,10})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!m) throw new Error(`Monto inválido: ${value}`);
  const [, sign, whole, frac = ''] = m;
  const cents = Number(`${whole}${frac.padEnd(2, '0')}`);
  return sign === '-' ? -cents : cents;
}

/** Convierte 1234 céntimos -> "12.34" */
export function centsToPen(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Suma montos expresados como cadenas PEN. */
export function sumPen(values: readonly string[]): string {
  return centsToPen(values.reduce((acc, v) => acc + penToCents(v), 0));
}

/** Subtotal de una venta: Σ cantidad × precio unitario (redondeo a céntimo por línea). */
export function lineTotal(quantity: string, unitPrice: string): string {
  // quantity admite hasta 3 decimales (ej. kg); redondeo comercial por línea.
  const q = Number(quantity);
  const p = penToCents(unitPrice);
  if (!Number.isFinite(q) || q <= 0) throw new Error('Cantidad inválida');
  return centsToPen(Math.round(q * p));
}

export interface SaleTotalsInput {
  items: ReadonlyArray<{ quantity: string; unitPrice: string }>;
  discount: string;
}

export interface SaleTotals {
  subtotal: string;
  discount: string;
  total: string;
}

export function computeSaleTotals({ items, discount }: SaleTotalsInput): SaleTotals {
  const subtotalCents = items.reduce(
    (acc, it) => acc + penToCents(lineTotal(it.quantity, it.unitPrice)),
    0,
  );
  const discountCents = penToCents(discount);
  if (discountCents > subtotalCents) {
    throw new Error('El descuento no puede superar el subtotal');
  }
  return {
    subtotal: centsToPen(subtotalCents),
    discount: centsToPen(discountCents),
    total: centsToPen(subtotalCents - discountCents),
  };
}

/** Vuelto = recibido − total. Negativo significa falta de pago (no permitido). */
export function computeChange(received: string, total: string): string {
  const diff = penToCents(received) - penToCents(total);
  if (diff < 0) throw new Error('El monto recibido es menor al total');
  return centsToPen(diff);
}

/** Ganancia bruta estimada de una línea: (precio − costo) × cantidad. */
export function estimatedGrossProfit(quantity: string, unitPrice: string, unitCost: string): string {
  const marginCents = penToCents(unitPrice) - penToCents(unitCost);
  return centsToPen(Math.round(Number(quantity) * marginCents));
}

/** ¿Stock bajo? true cuando saldo <= mínimo (incluye negativos). */
export function isLowStock(stock: string, minStock: string): boolean {
  return Number(stock) <= Number(minStock);
}
