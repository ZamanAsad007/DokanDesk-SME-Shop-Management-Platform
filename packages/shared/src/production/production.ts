import { z } from 'zod';
import { offsetPaginationSchema } from '../schemas/common.js';

export const ProductionOrderStatus = {
  DRAFT: 'DRAFT',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
} as const;
export type ProductionOrderStatus =
  (typeof ProductionOrderStatus)[keyof typeof ProductionOrderStatus];

export const WastageType = {
  RAW_MATERIAL: 'RAW_MATERIAL',
  FINISHED_GOOD: 'FINISHED_GOOD',
} as const;
export type WastageType = (typeof WastageType)[keyof typeof WastageType];

export const WastageReason = {
  SPOILAGE: 'SPOILAGE',
  TRIMMING: 'TRIMMING',
  DEFECT: 'DEFECT',
  SPILLAGE: 'SPILLAGE',
  OVERCOOKED: 'OVERCOOKED',
  OTHER: 'OTHER',
} as const;
export type WastageReason = (typeof WastageReason)[keyof typeof WastageReason];

// ================= PURE PRODUCTION & COST HELPERS =================

export function roundQty3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function roundPct2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Scales a recipe item's base quantity proportionally to the planned output quantity.
 */
export function scaleRecipeQuantity(
  baseQty: number,
  recipeExpectedYieldQty: number,
  plannedOutputQty: number,
): number {
  if (recipeExpectedYieldQty <= 0 || plannedOutputQty <= 0 || baseQty <= 0) {
    return 0;
  }
  return roundQty3((baseQty * plannedOutputQty) / recipeExpectedYieldQty);
}

export interface ProductionCostMaterialInput {
  consumedQty: number;
  unitCostPaisa: number;
}

export interface ProductionCostRollupResult {
  rawMaterialCostPaisa: number;
  additionalCostPaisa: number;
  totalCostPaisa: number;
  unitCostPaisa: number;
}

/**
 * Computes integer-paisa production cost roll-up from consumed materials and optional overhead.
 */
export function computeProductionCostRollup(params: {
  materials: ProductionCostMaterialInput[];
  additionalCostPaisa?: number;
  actualOutputQty: number;
}): ProductionCostRollupResult {
  const rawMaterialCostPaisa = params.materials.reduce(
    (sum, item) => sum + Math.round(item.consumedQty * item.unitCostPaisa),
    0,
  );
  const additionalCostPaisa = Math.max(0, Math.round(params.additionalCostPaisa ?? 0));
  const totalCostPaisa = rawMaterialCostPaisa + additionalCostPaisa;
  const unitCostPaisa =
    params.actualOutputQty > 0 ? Math.round(totalCostPaisa / params.actualOutputQty) : 0;

  return {
    rawMaterialCostPaisa,
    additionalCostPaisa,
    totalCostPaisa,
    unitCostPaisa,
  };
}

export interface ProductionYieldMetrics {
  plannedOutputQty: number;
  actualOutputQty: number;
  wastageQty: number;
  yieldVarianceQty: number;
  yieldRatePercent: number;
  yieldVariancePercent: number;
  wastageRatePercent: number;
}

/**
 * Computes planned vs actual yield variance and wastage rates.
 */
export function computeProductionYieldMetrics(params: {
  plannedOutputQty: number;
  actualOutputQty: number;
  wastageQty?: number;
}): ProductionYieldMetrics {
  const planned = roundQty3(params.plannedOutputQty);
  const actual = roundQty3(params.actualOutputQty);
  const wastage = roundQty3(Math.max(0, params.wastageQty ?? 0));
  const yieldVarianceQty = roundQty3(actual - planned);
  const yieldRatePercent = planned > 0 ? roundPct2((actual / planned) * 100) : 0;
  const yieldVariancePercent = planned > 0 ? roundPct2(((actual - planned) / planned) * 100) : 0;
  const totalProducedAndWasted = actual + wastage;
  const wastageRatePercent =
    totalProducedAndWasted > 0 ? roundPct2((wastage / totalProducedAndWasted) * 100) : 0;

  return {
    plannedOutputQty: planned,
    actualOutputQty: actual,
    wastageQty: wastage,
    yieldVarianceQty,
    yieldRatePercent,
    yieldVariancePercent,
    wastageRatePercent,
  };
}

// ================= ZOD SCHEMAS =================

export const recipeItemInputSchema = z.object({
  rawProductId: z.string().uuid(),
  quantity: z.coerce.number().positive().max(1_000_000),
  wastagePercent: z.coerce.number().min(0).max(99.99).default(0),
  notes: z.string().trim().max(255).optional(),
});
export type RecipeItemInput = z.infer<typeof recipeItemInputSchema>;

export const createRecipeSchema = z.object({
  finishedProductId: z.string().uuid(),
  code: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/, 'Recipe code may only contain letters, numbers, - and _')
    .optional(),
  name: z.string().trim().min(1).max(191),
  description: z.string().trim().max(2000).optional(),
  expectedYieldQty: z.coerce.number().positive().max(1_000_000),
  defaultAdditionalCostPaisa: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  isActive: z.boolean().default(true),
  items: z.array(recipeItemInputSchema).min(1).max(100),
});
export type CreateRecipeInput = z.infer<typeof createRecipeSchema>;

export const updateRecipeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/, 'Recipe code may only contain letters, numbers, - and _')
    .optional(),
  name: z.string().trim().min(1).max(191).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  expectedYieldQty: z.coerce.number().positive().max(1_000_000).optional(),
  defaultAdditionalCostPaisa: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  isActive: z.boolean().optional(),
  items: z.array(recipeItemInputSchema).min(1).max(100).optional(),
});
export type UpdateRecipeInput = z.infer<typeof updateRecipeSchema>;

export const recipeQuerySchema = offsetPaginationSchema.extend({
  search: z.string().trim().max(128).optional(),
  finishedProductId: z.string().uuid().optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type RecipeQueryInput = z.infer<typeof recipeQuerySchema>;

export const createProductionOrderSchema = z.object({
  branchId: z.string().uuid(),
  recipeId: z.string().uuid(),
  plannedOutputQty: z.coerce.number().positive().max(1_000_000).optional(),
  additionalCostPaisa: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  notes: z.string().trim().max(2000).optional(),
  materialOverrides: z
    .array(
      z.object({
        rawProductId: z.string().uuid(),
        plannedQty: z.coerce.number().positive().max(1_000_000),
      }),
    )
    .max(100)
    .optional(),
});
export type CreateProductionOrderInput = z.infer<typeof createProductionOrderSchema>;

export const productionOrderQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
  recipeId: z.string().uuid().optional(),
  finishedProductId: z.string().uuid().optional(),
  status: z.nativeEnum(ProductionOrderStatus).optional(),
  search: z.string().trim().max(128).optional(),
});
export type ProductionOrderQueryInput = z.infer<typeof productionOrderQuerySchema>;

export const wastageEntryInputSchema = z.object({
  wastageType: z.nativeEnum(WastageType),
  productId: z.string().uuid(),
  quantity: z.coerce.number().positive().max(1_000_000),
  reason: z.nativeEnum(WastageReason).default(WastageReason.OTHER),
  notes: z.string().trim().max(1000).optional(),
});
export type WastageEntryInput = z.infer<typeof wastageEntryInputSchema>;

export const completeProductionOrderSchema = z.object({
  actualOutputQty: z.coerce.number().positive().max(1_000_000),
  wastageOutputQty: z.coerce.number().min(0).max(1_000_000).optional(),
  additionalCostPaisa: z.coerce.number().int().min(0).max(1_000_000_000).optional(),
  materialConsumptions: z
    .array(
      z.object({
        rawProductId: z.string().uuid(),
        consumedQty: z.coerce.number().min(0).max(1_000_000),
        wastageQty: z.coerce.number().min(0).max(1_000_000).default(0),
      }),
    )
    .max(100)
    .optional(),
  wastageEntries: z.array(wastageEntryInputSchema).max(100).optional(),
  notes: z.string().trim().max(2000).optional(),
});
export type CompleteProductionOrderInput = z.infer<typeof completeProductionOrderSchema>;

export const cancelProductionOrderSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});
export type CancelProductionOrderInput = z.infer<typeof cancelProductionOrderSchema>;

export const recordWastageLogSchema = z.object({
  branchId: z.string().uuid(),
  productionOrderId: z.string().uuid().optional(),
  wastageType: z.nativeEnum(WastageType),
  productId: z.string().uuid(),
  quantity: z.coerce.number().positive().max(1_000_000),
  reason: z.nativeEnum(WastageReason).default(WastageReason.OTHER),
  notes: z.string().trim().max(1000).optional(),
  deductStock: z.boolean().default(true),
});
export type RecordWastageLogInput = z.infer<typeof recordWastageLogSchema>;

export const wastageQuerySchema = offsetPaginationSchema.extend({
  branchId: z.string().uuid().optional(),
  productionOrderId: z.string().uuid().optional(),
  productId: z.string().uuid().optional(),
  wastageType: z.nativeEnum(WastageType).optional(),
  reason: z.nativeEnum(WastageReason).optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type WastageQueryInput = z.infer<typeof wastageQuerySchema>;

export const productionYieldReportQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  recipeId: z.string().uuid().optional(),
  finishedProductId: z.string().uuid().optional(),
  startDate: z.coerce.date().optional(),
  endDate: z.coerce.date().optional(),
});
export type ProductionYieldReportQueryInput = z.infer<typeof productionYieldReportQuerySchema>;
