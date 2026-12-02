/**
 * Almacén en memoria para desarrollo local (API_ENV=local) y pruebas.
 * Refleja el aislamiento multiempresa: TODAS las colecciones se indexan por
 * businessId; ningún repositorio expone consultas sin ámbito de negocio.
 * En producción se usa PostgreSQL (ver repositories/).
 */

export interface MemoryRow {
  id: string;
  businessId: string;
  [key: string]: unknown;
}

const store = new Map<string, Map<string, MemoryRow>>();

function table(name: string): Map<string, MemoryRow> {
  let t = store.get(name);
  if (!t) {
    t = new Map();
    store.set(name, t);
  }
  return t;
}

export function uuid(): string {
  return crypto.randomUUID();
}

export const memoryDb = {
  insert<T extends MemoryRow>(table_: string, row: T): T {
    table(table_).set(row.id, row);
    return row;
  },
  get<T extends MemoryRow>(table_: string, id: string, businessId: string): T | undefined {
    const row = table(table_).get(id);
    // Aislamiento: una fila de otro negocio es invisible (equivale a NOT_FOUND).
    return row && row.businessId === businessId ? (row as T) : undefined;
  },
  list<T extends MemoryRow>(table_: string, businessId: string): T[] {
    return Array.from(table(table_).values()).filter(
      (r) => r.businessId === businessId,
    ) as T[];
  },
  update<T extends MemoryRow>(table_: string, id: string, businessId: string, patch: Partial<T>): T | undefined {
    const existing = memoryDb.get<T>(table_, id, businessId);
    if (!existing) return undefined;
    const next = { ...existing, ...patch, updatedAt: new Date().toISOString() };
    table(table_).set(id, next);
    return next;
  },
  remove(table_: string, id: string, businessId: string): boolean {
    const existing = memoryDb.get(table_, id, businessId);
    if (!existing) return false;
    table(table_).delete(id);
    return true;
  },
  /** Solo para pruebas: reinicio total. */
  reset() {
    store.clear();
  },
  /** Búsqueda global por clave única (login), no expuesta a clientes. */
  findByGlobalKey<T extends MemoryRow>(table_: string, predicate: (r: MemoryRow) => boolean): T | undefined {
    for (const r of table(table_).values()) if (predicate(r)) return r as T;
    return undefined;
  },
};
