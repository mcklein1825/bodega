import { describe, it, expect } from 'vitest';
import {
  penToCents,
  centsToPen,
  lineTotal,
  computeSaleTotals,
  computeChange,
  estimatedGrossProfit,
  isLowStock,
  sumPen,
} from '../domain';

describe('conversiones PEN <-> céntimos', () => {
  it('penToCents parsea formatos válidos', () => {
    expect(penToCents('12.34')).toBe(1234);
    expect(penToCents('0')).toBe(0);
    expect(penToCents('7.5')).toBe(750);
    expect(penToCents('-3.00')).toBe(-300);
  });

  it('penToCents rechaza formatos inválidos', () => {
    expect(() => penToCents('12.345')).toThrow();
    expect(() => penToCents('abc')).toThrow();
    expect(() => penToCents('')).toThrow();
  });

  it('centsToPen formatea con dos decimales', () => {
    expect(centsToPen(1234)).toBe('12.34');
    expect(centsToPen(5)).toBe('0.05');
    expect(centsToPen(-300)).toBe('-3.00');
  });

  it('ida y vuelta sin pérdida', () => {
    for (const v of ['0.00', '1.10', '99.99', '1234.56']) {
      expect(centsToPen(penToCents(v))).toBe(v);
    }
  });
});

describe('cálculos de venta', () => {
  it('lineTotal redondea por línea', () => {
    expect(lineTotal('2', '3.50')).toBe('7.00');
    expect(lineTotal('0.250', '8.00')).toBe('2.00');
    expect(lineTotal('3', '1.335')).toBe('4.01'); // 3 × 133.5 = 400.5 -> 401
  });

  it('computeSaleTotals calcula subtotal, descuento y total', () => {
    const t = computeSaleTotals({
      items: [
        { quantity: '2', unitPrice: '5.00' },
        { quantity: '1', unitPrice: '3.50' },
      ],
      discount: '1.50',
    });
    expect(t).toEqual({ subtotal: '13.50', discount: '1.50', total: '12.00' });
  });

  it('rechaza descuento mayor al subtotal', () => {
    expect(() =>
      computeSaleTotals({ items: [{ quantity: '1', unitPrice: '5.00' }], discount: '6.00' }),
    ).toThrow();
  });

  it('computeChange calcula vuelto', () => {
    expect(computeChange('20.00', '12.50')).toBe('7.50');
    expect(computeChange('12.50', '12.50')).toBe('0.00');
    expect(() => computeChange('10.00', '12.50')).toThrow();
  });

  it('estimatedGrossProfit usa precio y costo históricos', () => {
    expect(estimatedGrossProfit('3', '5.00', '4.20')).toBe('2.40');
    expect(estimatedGrossProfit('2', '5.00', '6.00')).toBe('-2.00');
  });

  it('sumPen suma cadenas', () => {
    expect(sumPen(['0.10', '0.20', '12.34'])).toBe('12.64');
  });
});

describe('reglas de stock', () => {
  it('isLowStock detecta stock bajo y negativo', () => {
    expect(isLowStock('5', '5')).toBe(true); // igual al mínimo
    expect(isLowStock('6', '5')).toBe(false);
    expect(isLowStock('-2', '5')).toBe(true);
  });
});
