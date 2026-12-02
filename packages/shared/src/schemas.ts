/**
 * @bodegacontrol/shared — Esquemas Zod compartidos (web + API).
 * La API usa estos esquemas para TODA validación de entrada; el frontend
 * los reutiliza para feedback temprano, pero nunca como control de seguridad.
 */
import { z } from 'zod';

export const uuidSchema = z.string().uuid();

// Dinero: cadena decimal con hasta 2 decimales (NUMERIC(12,2))
export const moneySchema = z
  .string()
  .regex(/^\d{1,10}(\.\d{1,2})?$/, 'Debe ser un monto válido con máximo 2 decimales');

export const quantitySchema = z
  .string()
  .regex(/^\d{1,8}(\.\d{1,3})?$/, 'Cantidad inválida')
  .refine((v) => Number(v) > 0, 'La cantidad debe ser mayor que cero');

export const pinSchema = z
  .string()
  .regex(/^\d{4,8}$/, 'El PIN debe tener entre 4 y 8 dígitos');

export const passwordSchema = z
  .string()
  .min(10, 'La contraseña debe tener al menos 10 caracteres')
  .max(128);

// ---------- Auth ----------
export const loginSchema = z.object({
  businessCode: z.string().min(3).max(40),
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const pinLoginSchema = z.object({
  businessCode: z.string().min(3).max(40),
  userId: uuidSchema,
  pin: pinSchema,
  deviceId: z.string().min(8).max(64), // huella estable del dispositivo
});
export type PinLoginInput = z.infer<typeof pinLoginSchema>;

export const signupSchema = z.object({
  businessName: z.string().min(3).max(120),
  tradeName: z.string().min(3).max(120),
  businessCode: z
    .string()
    .regex(/^[a-z0-9-]{3,40}$/, 'Código de negocio en minúsculas, sin espacios'),
  fullName: z.string().min(3).max(120),
  email: z.string().email(),
  password: passwordSchema,
  pin: pinSchema,
});
export type SignupInput = z.infer<typeof signupSchema>;

export const changePinSchema = z.object({
  currentPin: pinSchema.optional(),
  newPin: pinSchema,
});

// ---------- Categorías ----------
export const categoryCreateSchema = z.object({
  name: z.string().min(2).max(60),
  active: z.boolean().default(true),
});
export const categoryUpdateSchema = categoryCreateSchema.partial();

// ---------- Productos ----------
export const productCreateSchema = z.object({
  name: z.string().min(2).max(150),
  internalCode: z.string().min(1).max(40).optional().nullable(),
  barcode: z.string().min(3).max(40).optional().nullable(),
  categoryId: uuidSchema.optional().nullable(),
  purchasePrice: moneySchema,
  salePrice: moneySchema,
  unit: z.enum(['unidad', 'kg', 'g', 'l', 'ml', 'pack', 'docena', 'bolsa']),
  minStock: moneySchema,
  stock: z
    .string()
    .regex(/^-?\d{1,8}(\.\d{1,3})?$/, 'Stock inicial inválido')
    .default('0'),
  active: z.boolean().default(true),
});
export type ProductCreateInput = z.infer<typeof productCreateSchema>;

export const productUpdateSchema = productCreateSchema.partial().omit({ stock: true });
// El stock NO se edita arbitrariamente: solo vía ajustes justificados.
export const inventoryAdjustmentSchema = z.object({
  productId: uuidSchema,
  delta: z
    .string()
    .regex(/^-?\d{1,8}(\.\d{1,3})?$/, 'Variación inválida')
    .refine((v) => Number(v) !== 0, 'La variación no puede ser cero'),
  reason: z.string().min(5).max(200),
});

// ---------- Ventas ----------
export const saleItemSchema = z.object({
  productId: uuidSchema,
  quantity: quantitySchema,
});

export const saleCreateSchema = z.object({
  operationId: uuidSchema, // idempotencia obligatoria
  paymentMethod: z.enum(['efectivo', 'yape', 'plin', 'otros']),
  items: z.array(saleItemSchema).min(1, 'Agrega al menos un producto'),
  discount: moneySchema.default('0'),
  received: moneySchema.optional(),
  clientNote: z.string().max(200).optional(),
});
export type SaleCreateInput = z.infer<typeof saleCreateSchema>;

export const saleCancelSchema = z.object({
  reason: z.string().min(5).max(200),
});

// ---------- Compras ----------
export const purchaseCreateSchema = z.object({
  operationId: uuidSchema,
  supplier: z.string().max(120).optional().nullable(),
  reference: z.string().max(60).optional().nullable(),
  items: z
    .array(
      z.object({
        productId: uuidSchema,
        quantity: quantitySchema,
        unitCost: moneySchema,
      }),
    )
    .min(1, 'Agrega al menos un producto'),
});

// ---------- Caja ----------
export const cashOpenSchema = z.object({
  openingAmount: moneySchema,
});
export const cashCloseSchema = z.object({
  countedCash: moneySchema,
});
export const cashMovementSchema = z.object({
  kind: z.enum(['income', 'expense']),
  amount: moneySchema,
  reason: z.string().min(5).max(200),
});

// ---------- Empleados ----------
export const employeeCreateSchema = z.object({
  fullName: z.string().min(3).max(120),
  email: z.string().email().optional().nullable(),
  role: z.enum(['admin', 'cashier']),
  pin: pinSchema,
});
export const employeeUpdateSchema = z.object({
  fullName: z.string().min(3).max(120).optional(),
  active: z.boolean().optional(),
  newPin: pinSchema.optional(),
});

// ---------- Negocio / Ajustes ----------
export const businessUpdateSchema = z.object({
  name: z.string().min(3).max(120).optional(),
  tradeName: z.string().min(3).max(120).optional(),
});

// ---------- Sync ----------
export const syncPushSchema = z.object({
  operations: z
    .array(
      z.discriminatedUnion('type', [
        z.object({ type: z.literal('sale'), payload: saleCreateSchema }),
        z.object({ type: z.literal('purchase'), payload: purchaseCreateSchema }),
        z.object({
          type: z.literal('saleCancel'),
          payload: z.object({ saleId: uuidSchema, reason: z.string().min(5).max(200) }),
        }),
      ]),
    )
    .max(100, 'Máximo 100 operaciones por lote'),
});

// ---------- Paginación / filtros comunes ----------
export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().max(80).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
});
