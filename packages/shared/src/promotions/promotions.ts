import { z } from 'zod';
import {
  assertIntegerPaisa,
  calculatePercentageDiscount,
  multiplyPaisaByQty,
} from '../money/money.js';
import { offsetPaginationSchema } from '../schemas/common.js';

export const PromotionType = {
  PERCENTAGE_OFF: 'PERCENTAGE_OFF',
  AMOUNT_OFF: 'AMOUNT_OFF',
  BUY_X_GET_Y: 'BUY_X_GET_Y',
} as const;
export type PromotionType = (typeof PromotionType)[keyof typeof PromotionType];

export const PromotionScope = {
  CART: 'CART',
  PRODUCT: 'PRODUCT',
  CATEGORY: 'CATEGORY',
  BRAND: 'BRAND',
} as const;
export type PromotionScope = (typeof PromotionScope)[keyof typeof PromotionScope];

export const PromotionRedemptionStatus = {
  APPLIED: 'APPLIED',
  VOIDED: 'VOIDED',
} as const;
export type PromotionRedemptionStatus =
  (typeof PromotionRedemptionStatus)[keyof typeof PromotionRedemptionStatus];

const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

export const promotionConditionsSchema = z.object({
  discountPercent: z.coerce.number().min(0).max(100).optional(),
  discountAmountPaisa: z.coerce.number().int().nonnegative().optional(),
  maxDiscountPaisa: z.coerce.number().int().positive().nullable().optional(),
  productIds: z.array(z.string().uuid()).optional(),
  categoryIds: z.array(z.string().uuid()).optional(),
  brandIds: z.array(z.string().uuid()).optional(),
  customerGroupIds: z.array(z.string().uuid()).optional(),
  buyQty: z.coerce.number().int().positive().optional(),
  getQty: z.coerce.number().int().positive().optional(),
  getDiscountPercent: z.coerce.number().min(0).max(100).optional(),
  rewardProductIds: z.array(z.string().uuid()).optional(),
});
export type PromotionConditions = z.infer<typeof promotionConditionsSchema>;

function validatePromotionRuleSemantics(
  data: {
    type?: PromotionType;
    scope?: PromotionScope;
    conditions?: PromotionConditions;
    happyHourStart?: string | null;
    happyHourEnd?: string | null;
    validFrom?: Date | null;
    validTo?: Date | null;
  },
  ctx: z.RefinementCtx,
  requireComplete: boolean,
) {
  if (
    (data.happyHourStart && !data.happyHourEnd) ||
    (!data.happyHourStart && data.happyHourEnd)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'Both happyHourStart and happyHourEnd must be specified together',
      path: ['happyHourStart'],
    });
  }

  if (data.validFrom && data.validTo && data.validTo < data.validFrom) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'validTo cannot be earlier than validFrom',
      path: ['validTo'],
    });
  }

  if (!requireComplete || !data.type || !data.conditions) return;

  const cond = data.conditions;
  if (data.type === PromotionType.PERCENTAGE_OFF) {
    if (cond.discountPercent === undefined || cond.discountPercent <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'discountPercent (> 0) is required for PERCENTAGE_OFF promotions',
        path: ['conditions', 'discountPercent'],
      });
    }
  } else if (data.type === PromotionType.AMOUNT_OFF) {
    if (cond.discountAmountPaisa === undefined || cond.discountAmountPaisa <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'discountAmountPaisa (> 0) is required for AMOUNT_OFF promotions',
        path: ['conditions', 'discountAmountPaisa'],
      });
    }
  } else if (data.type === PromotionType.BUY_X_GET_Y) {
    if (!cond.buyQty || !cond.getQty) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'buyQty and getQty are required for BUY_X_GET_Y promotions',
        path: ['conditions', 'buyQty'],
      });
    }
  }

  if (data.scope === PromotionScope.PRODUCT && (!cond.productIds || cond.productIds.length === 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'At least one productId is required when scope is PRODUCT',
      path: ['conditions', 'productIds'],
    });
  }
  if (
    data.scope === PromotionScope.CATEGORY &&
    (!cond.categoryIds || cond.categoryIds.length === 0)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'At least one categoryId is required when scope is CATEGORY',
      path: ['conditions', 'categoryIds'],
    });
  }
  if (data.scope === PromotionScope.BRAND && (!cond.brandIds || cond.brandIds.length === 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: 'At least one brandId is required when scope is BRAND',
      path: ['conditions', 'brandIds'],
    });
  }
}

export const createPromotionSchema = z
  .object({
    name: z.string().trim().min(2, 'Promotion name must be at least 2 characters').max(128),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(2)
      .max(32)
      .regex(/^[A-Z0-9_-]+$/, 'Code must be uppercase alphanumeric with dashes/underscores')
      .optional()
      .nullable(),
    description: z.string().trim().max(500).optional().nullable(),
    type: z.nativeEnum(PromotionType),
    scope: z.nativeEnum(PromotionScope),
    conditions: promotionConditionsSchema,
    priority: z.coerce.number().int().min(0).max(10000).default(10),
    stackable: z.boolean().default(true),
    validFrom: z.coerce.date().optional().nullable(),
    validTo: z.coerce.date().optional().nullable(),
    happyHourStart: z
      .string()
      .trim()
      .regex(hhmmRegex, 'happyHourStart must be HH:MM (24h)')
      .optional()
      .nullable(),
    happyHourEnd: z
      .string()
      .trim()
      .regex(hhmmRegex, 'happyHourEnd must be HH:MM (24h)')
      .optional()
      .nullable(),
    happyHourDays: z.array(z.coerce.number().int().min(0).max(6)).optional().nullable(),
    minCartPaisa: z.coerce.number().int().nonnegative().default(0),
    usageLimit: z.coerce.number().int().positive().optional().nullable(),
    perCustomerLimit: z.coerce.number().int().positive().optional().nullable(),
    isActive: z.boolean().default(true),
  })
  .superRefine((data, ctx) => validatePromotionRuleSemantics(data, ctx, true));
export type CreatePromotionInput = z.infer<typeof createPromotionSchema>;

export const updatePromotionSchema = z
  .object({
    name: z.string().trim().min(2).max(128).optional(),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .min(2)
      .max(32)
      .regex(/^[A-Z0-9_-]+$/)
      .optional()
      .nullable(),
    description: z.string().trim().max(500).optional().nullable(),
    type: z.nativeEnum(PromotionType).optional(),
    scope: z.nativeEnum(PromotionScope).optional(),
    conditions: promotionConditionsSchema.optional(),
    priority: z.coerce.number().int().min(0).max(10000).optional(),
    stackable: z.boolean().optional(),
    validFrom: z.coerce.date().optional().nullable(),
    validTo: z.coerce.date().optional().nullable(),
    happyHourStart: z
      .string()
      .trim()
      .regex(hhmmRegex, 'happyHourStart must be HH:MM (24h)')
      .optional()
      .nullable(),
    happyHourEnd: z
      .string()
      .trim()
      .regex(hhmmRegex, 'happyHourEnd must be HH:MM (24h)')
      .optional()
      .nullable(),
    happyHourDays: z.array(z.coerce.number().int().min(0).max(6)).optional().nullable(),
    minCartPaisa: z.coerce.number().int().nonnegative().optional(),
    usageLimit: z.coerce.number().int().positive().optional().nullable(),
    perCustomerLimit: z.coerce.number().int().positive().optional().nullable(),
    isActive: z.boolean().optional(),
  })
  .superRefine((data, ctx) => validatePromotionRuleSemantics(data, ctx, false));
export type UpdatePromotionInput = z.infer<typeof updatePromotionSchema>;

export const promotionQuerySchema = offsetPaginationSchema.extend({
  search: z.string().trim().optional(),
  type: z.nativeEnum(PromotionType).optional(),
  scope: z.nativeEnum(PromotionScope).optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type PromotionQueryInput = z.infer<typeof promotionQuerySchema>;

export const previewPromotionsSchema = z.object({
  customerId: z.string().uuid().optional().nullable(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid('Invalid product ID'),
        variantId: z.string().uuid('Invalid variant ID').optional().nullable(),
        quantity: z.coerce.number().positive('Quantity must be greater than 0'),
      }),
    )
    .default([]),
});
export type PreviewPromotionsInput = z.infer<typeof previewPromotionsSchema>;

// ================= BUNDLES / KITS SCHEMAS =================

export const bundleItemInputSchema = z.object({
  componentProductId: z.string().uuid('Invalid component product ID'),
  quantity: z.coerce.number().positive('Component quantity must be greater than 0'),
});
export type BundleItemInput = z.infer<typeof bundleItemInputSchema>;

export const createBundleSchema = z
  .object({
    productId: z.string().uuid('Invalid bundle product ID').optional(),
    name: z.string().trim().min(2).max(191).optional(),
    sku: z
      .string()
      .trim()
      .toUpperCase()
      .min(1)
      .max(64)
      .regex(/^[A-Z0-9_-]+$/, 'SKU must be uppercase alphanumeric with dashes/underscores')
      .optional(),
    barcode: z.string().trim().max(64).optional().nullable(),
    description: z.string().trim().max(1000).optional().nullable(),
    categoryId: z.string().uuid().optional().nullable(),
    brandId: z.string().uuid().optional().nullable(),
    unitId: z.string().uuid().optional(),
    sellingPricePaisa: z.coerce.number().int().nonnegative().optional(),
    vatRatePercent: z.coerce.number().min(0).max(100).default(0),
    notes: z.string().trim().max(500).optional().nullable(),
    items: z.array(bundleItemInputSchema).min(1, 'Bundle must contain at least one component'),
  })
  .superRefine((data, ctx) => {
    if (!data.productId && (!data.name || !data.sku || !data.unitId || data.sellingPricePaisa === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'Either productId or new bundle product fields (name, sku, unitId, sellingPricePaisa) are required',
        path: ['productId'],
      });
    }
    const seen = new Set<string>();
    for (const item of data.items) {
      if (data.productId && item.componentProductId === data.productId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'A bundle cannot include itself as a component',
          path: ['items'],
        });
      }
      if (seen.has(item.componentProductId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Duplicate componentProductId in bundle items',
          path: ['items'],
        });
      }
      seen.add(item.componentProductId);
    }
  });
export type CreateBundleInput = z.infer<typeof createBundleSchema>;

export const updateBundleSchema = z.object({
  notes: z.string().trim().max(500).optional().nullable(),
  sellingPricePaisa: z.coerce.number().int().nonnegative().optional(),
  isActive: z.boolean().optional(),
  items: z
    .array(bundleItemInputSchema)
    .min(1, 'Bundle must contain at least one component')
    .refine(
      (items) => new Set(items.map((i) => i.componentProductId)).size === items.length,
      'Duplicate componentProductId in bundle items',
    )
    .optional(),
});
export type UpdateBundleInput = z.infer<typeof updateBundleSchema>;

export const bundleQuerySchema = offsetPaginationSchema.extend({
  search: z.string().trim().optional(),
  isActive: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
export type BundleQueryInput = z.infer<typeof bundleQuerySchema>;

// ================= PURE PROMOTIONS ENGINE =================

export interface PromotionRule {
  id: string;
  name: string;
  code?: string | null;
  type: PromotionType;
  scope: PromotionScope;
  conditions: PromotionConditions;
  priority: number;
  stackable: boolean;
  validFrom?: Date | string | null;
  validTo?: Date | string | null;
  happyHourStart?: string | null;
  happyHourEnd?: string | null;
  happyHourDays?: number[] | null;
  minCartPaisa: number;
  usageLimit?: number | null;
  perCustomerLimit?: number | null;
  redemptionCount?: number;
  customerRedemptionCount?: number;
  isActive: boolean;
  createdAt?: Date | string;
}

export interface PromotionCartLine {
  productId: string;
  variantId?: string | null;
  categoryId?: string | null;
  brandId?: string | null;
  quantity: number;
  unitPricePaisa: number;
}

export interface PromotionCartInput {
  lines: readonly PromotionCartLine[];
  customerId?: string | null;
  customerGroupId?: string | null;
}

export interface ApplyPromotionsOptions {
  asOf?: Date;
  /** Offset from UTC in minutes (e.g. 360 for Asia/Dhaka). Defaults to 0 (UTC). */
  timeZoneOffsetMinutes?: number;
}

export interface AppliedPromotionLineAllocation {
  lineIndex: number;
  productId: string;
  variantId: string | null;
  discountPaisa: number;
}

export interface AppliedPromotionSummary {
  promotionId: string;
  name: string;
  code: string | null;
  type: PromotionType;
  scope: PromotionScope;
  stackable: boolean;
  priority: number;
  discountPaisa: number;
  lineAllocations: AppliedPromotionLineAllocation[];
}

export interface ComputedPromotionLine {
  lineIndex: number;
  productId: string;
  variantId: string | null;
  grossPaisa: number;
  promoDiscountPaisa: number;
  netAfterPromoPaisa: number;
  appliedPromotions: Array<{
    promotionId: string;
    name: string;
    discountPaisa: number;
  }>;
}

export interface ApplyPromotionsResult {
  subtotalPaisa: number;
  totalPromoDiscountPaisa: number;
  finalNetBeforeVatPaisa: number;
  lines: ComputedPromotionLine[];
  appliedPromotions: AppliedPromotionSummary[];
}

function parseHhMmToMinutes(hhmm: string): number | null {
  const match = hhmmRegex.exec(hhmm.trim());
  if (!match) return null;
  const [hStr, mStr] = hhmm.trim().split(':');
  return Number(hStr) * 60 + Number(mStr);
}

export function isPromotionActiveAt(
  promo: PromotionRule,
  asOf: Date,
  timeZoneOffsetMinutes = 0,
): boolean {
  if (!promo.isActive) return false;

  const validFrom = promo.validFrom ? new Date(promo.validFrom) : null;
  const validTo = promo.validTo ? new Date(promo.validTo) : null;

  if (validFrom && asOf < validFrom) return false;
  if (validTo && asOf > validTo) return false;

  const shifted = new Date(asOf.getTime() + timeZoneOffsetMinutes * 60_000);

  if (promo.happyHourDays && promo.happyHourDays.length > 0) {
    const dayOfWeek = shifted.getUTCDay();
    if (!promo.happyHourDays.includes(dayOfWeek)) {
      return false;
    }
  }

  if (promo.happyHourStart && promo.happyHourEnd) {
    const startMins = parseHhMmToMinutes(promo.happyHourStart);
    const endMins = parseHhMmToMinutes(promo.happyHourEnd);
    if (startMins === null || endMins === null) return false;

    const currentMins = shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
    if (startMins <= endMins) {
      if (currentMins < startMins || currentMins > endMins) return false;
    } else {
      // Overnight happy hour window (e.g. 22:00 - 02:00)
      if (currentMins < startMins && currentMins > endMins) return false;
    }
  }

  return true;
}

function lineMatchesScope(line: PromotionCartLine, promo: PromotionRule): boolean {
  const cond = promo.conditions;
  switch (promo.scope) {
    case PromotionScope.CART:
      return true;
    case PromotionScope.PRODUCT:
      return Boolean(cond.productIds?.includes(line.productId));
    case PromotionScope.CATEGORY:
      return Boolean(line.categoryId && cond.categoryIds?.includes(line.categoryId));
    case PromotionScope.BRAND:
      return Boolean(line.brandId && cond.brandIds?.includes(line.brandId));
    default:
      return false;
  }
}

function allocateAmountAcrossLines(
  totalAmountPaisa: number,
  targetIndices: readonly number[],
  remainingLineNet: readonly number[],
): Map<number, number> {
  const allocations = new Map<number, number>();
  if (totalAmountPaisa <= 0 || targetIndices.length === 0) return allocations;

  const eligibleIndices = targetIndices.filter((idx) => remainingLineNet[idx] > 0);
  if (eligibleIndices.length === 0) return allocations;

  const totalEligibleNet = eligibleIndices.reduce((sum, idx) => sum + remainingLineNet[idx], 0);
  if (totalEligibleNet <= 0) return allocations;

  const cappedTotal = Math.min(totalAmountPaisa, totalEligibleNet);
  let remainingToAllocate = cappedTotal;
  let remainingBase = totalEligibleNet;

  for (let i = 0; i < eligibleIndices.length; i++) {
    const idx = eligibleIndices[i];
    const lineRemaining = remainingLineNet[idx];
    let share: number;

    if (i === eligibleIndices.length - 1) {
      share = Math.min(lineRemaining, remainingToAllocate);
    } else {
      share = Math.min(
        lineRemaining,
        Math.round((remainingToAllocate * lineRemaining) / remainingBase),
      );
    }

    if (share > 0) {
      allocations.set(idx, share);
      remainingToAllocate -= share;
    }
    remainingBase -= lineRemaining;
  }

  return allocations;
}

function applyMaxCap(
  allocations: Map<number, number>,
  maxDiscountPaisa: number | null | undefined,
): Map<number, number> {
  if (maxDiscountPaisa === null || maxDiscountPaisa === undefined) {
    return allocations;
  }
  const sum = [...allocations.values()].reduce((a, b) => a + b, 0);
  if (sum <= maxDiscountPaisa) return allocations;

  const remainingBudget = Math.max(0, maxDiscountPaisa);
  const capped = new Map<number, number>();
  let left = remainingBudget;
  let base = sum;
  const entries = [...allocations.entries()];

  for (let i = 0; i < entries.length; i++) {
    const [idx, val] = entries[i];
    const share =
      i === entries.length - 1 ? Math.min(val, left) : Math.min(val, Math.round((left * val) / base));
    if (share > 0) {
      capped.set(idx, share);
      left -= share;
    }
    base -= val;
  }
  return capped;
}

function computeBuyXGetYAllocations(
  promo: PromotionRule,
  lines: readonly PromotionCartLine[],
  remainingLineNet: readonly number[],
): Map<number, number> {
  const buyQty = promo.conditions.buyQty ?? 0;
  const getQty = promo.conditions.getQty ?? 0;
  const getDiscountPercent = promo.conditions.getDiscountPercent ?? 100;
  if (buyQty <= 0 || getQty <= 0 || getDiscountPercent <= 0) {
    return new Map();
  }

  const rewardIds = promo.conditions.rewardProductIds ?? [];
  const hasExplicitRewardPool = rewardIds.length > 0;

  // Build unit-level descriptors in deterministic order for cheapest-first reward selection
  const buyIndices = lines
    .map((line, idx) => ({ line, idx }))
    .filter(({ line }) => lineMatchesScope(line, promo))
    .map(({ idx }) => idx);

  if (buyIndices.length === 0) return new Map();

  const totalBuyUnits = buyIndices.reduce((sum, idx) => sum + Math.floor(lines[idx].quantity), 0);

  let rewardUnitsCount = 0;
  let candidateRewardIndices: number[] = [];

  if (!hasExplicitRewardPool) {
    // Same-pool BOGO (e.g. Buy 2 Get 1 Free -> need 3 units in pool to get 1 free)
    const sets = Math.floor(totalBuyUnits / (buyQty + getQty));
    rewardUnitsCount = sets * getQty;
    candidateRewardIndices = buyIndices;
  } else {
    // Cross-product BOGO (e.g. Buy 2 of A Get 1 of B)
    const buySet = new Set(buyIndices);
    const nonOverlappingBuyUnits = buyIndices
      .filter((idx) => !rewardIds.includes(lines[idx].productId))
      .reduce((sum, idx) => sum + Math.floor(lines[idx].quantity), 0);

    const overlappingIndices = buyIndices.filter((idx) => rewardIds.includes(lines[idx].productId));
    const overlappingUnits = overlappingIndices.reduce(
      (sum, idx) => sum + Math.floor(lines[idx].quantity),
      0,
    );

    if (overlappingUnits === 0) {
      rewardUnitsCount = Math.floor(nonOverlappingBuyUnits / buyQty) * getQty;
      candidateRewardIndices = lines
        .map((line, idx) => ({ line, idx }))
        .filter(({ line, idx }) => rewardIds.includes(line.productId) && !buySet.has(idx))
        .map(({ idx }) => idx);
    } else {
      const combinedPoolUnits = nonOverlappingBuyUnits + overlappingUnits;
      const sets = Math.floor(combinedPoolUnits / (buyQty + getQty));
      rewardUnitsCount = sets * getQty;
      candidateRewardIndices = lines
        .map((line, idx) => ({ line, idx }))
        .filter(({ line }) => rewardIds.includes(line.productId))
        .map(({ idx }) => idx);
    }
  }

  if (rewardUnitsCount <= 0 || candidateRewardIndices.length === 0) {
    return new Map();
  }

  // Sort candidate lines cheapest first, tie-break by line index ascending
  const sortedCandidates = [...candidateRewardIndices].sort((a, b) => {
    const priceDiff = lines[a].unitPricePaisa - lines[b].unitPricePaisa;
    return priceDiff !== 0 ? priceDiff : a - b;
  });

  const allocations = new Map<number, number>();
  let unitsLeftToDiscount = rewardUnitsCount;

  for (const idx of sortedCandidates) {
    if (unitsLeftToDiscount <= 0) break;
    const wholeUnitsOnLine = Math.floor(lines[idx].quantity);
    if (wholeUnitsOnLine <= 0 || remainingLineNet[idx] <= 0) continue;

    const unitsDiscounted = Math.min(unitsLeftToDiscount, wholeUnitsOnLine);
    const unitDiscount = calculatePercentageDiscount(lines[idx].unitPricePaisa, getDiscountPercent);
    const rawDiscount = unitDiscount * unitsDiscounted;
    const clamped = Math.min(remainingLineNet[idx], rawDiscount);

    if (clamped > 0) {
      allocations.set(idx, clamped);
    }
    unitsLeftToDiscount -= unitsDiscounted;
  }

  return allocations;
}

/**
 * Pure, deterministic promotion evaluation engine (Extended Phase Invariant 4):
 * - Never mutates input cart or promotions.
 * - Order of input `promotions` array never changes output (sorted by priority ASC, createdAt ASC, id ASC).
 * - Never produces negative line or cart totals.
 * - All arithmetic uses integer paisa.
 */
export function applyPromotions(
  cart: PromotionCartInput,
  promotions: readonly PromotionRule[],
  options: ApplyPromotionsOptions = {},
): ApplyPromotionsResult {
  const asOf = options.asOf ?? new Date();
  const tzOffset = options.timeZoneOffsetMinutes ?? 0;

  const lineGrossPaisa = cart.lines.map((line) => {
    assertIntegerPaisa(line.unitPricePaisa, 'unitPricePaisa');
    if (line.unitPricePaisa < 0) {
      throw new Error('unitPricePaisa cannot be negative');
    }
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
      throw new Error('line quantity must be positive');
    }
    return multiplyPaisaByQty(line.unitPricePaisa, line.quantity);
  });

  const subtotalPaisa = lineGrossPaisa.reduce((sum, g) => sum + g, 0);
  const remainingLineNet = [...lineGrossPaisa];
  const lineAppliedPromos: Array<
    Array<{ promotionId: string; name: string; discountPaisa: number }>
  > = cart.lines.map(() => []);

  if (cart.lines.length === 0 || subtotalPaisa === 0) {
    return {
      subtotalPaisa,
      totalPromoDiscountPaisa: 0,
      finalNetBeforeVatPaisa: subtotalPaisa,
      lines: cart.lines.map((line, idx) => ({
        lineIndex: idx,
        productId: line.productId,
        variantId: line.variantId ?? null,
        grossPaisa: lineGrossPaisa[idx],
        promoDiscountPaisa: 0,
        netAfterPromoPaisa: lineGrossPaisa[idx],
        appliedPromotions: [],
      })),
      appliedPromotions: [],
    };
  }

  // Deterministic ordering independent of input array order
  const sortedPromos = [...promotions].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    const aCreated = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const bCreated = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (aCreated !== bCreated) return aCreated - bCreated;
    return a.id.localeCompare(b.id);
  });

  const appliedPromotions: AppliedPromotionSummary[] = [];
  let exclusiveApplied = false;

  for (const promo of sortedPromos) {
    if (exclusiveApplied) break;
    if (!promo.stackable && appliedPromotions.length > 0) {
      continue;
    }

    if (!isPromotionActiveAt(promo, asOf, tzOffset)) continue;

    // Customer group filter
    const groupIds = promo.conditions.customerGroupIds;
    if (groupIds && groupIds.length > 0) {
      if (!cart.customerGroupId || !groupIds.includes(cart.customerGroupId)) {
        continue;
      }
    }

    // Usage limits
    if (
      promo.usageLimit !== null &&
      promo.usageLimit !== undefined &&
      (promo.redemptionCount ?? 0) >= promo.usageLimit
    ) {
      continue;
    }
    if (promo.perCustomerLimit !== null && promo.perCustomerLimit !== undefined) {
      if (!cart.customerId) {
        // Per-customer capped promos require an identified customer
        continue;
      }
      if ((promo.customerRedemptionCount ?? 0) >= promo.perCustomerLimit) {
        continue;
      }
    }

    // Minimum cart value check against gross cart subtotal
    if (subtotalPaisa < (promo.minCartPaisa ?? 0)) {
      continue;
    }

    let rawAllocations = new Map<number, number>();

    if (promo.type === PromotionType.BUY_X_GET_Y) {
      rawAllocations = computeBuyXGetYAllocations(promo, cart.lines, remainingLineNet);
    } else if (promo.type === PromotionType.PERCENTAGE_OFF) {
      const percent = promo.conditions.discountPercent ?? 0;
      if (percent > 0) {
        for (let idx = 0; idx < cart.lines.length; idx++) {
          if (remainingLineNet[idx] <= 0) continue;
          if (!lineMatchesScope(cart.lines[idx], promo)) continue;
          const disc = Math.min(
            remainingLineNet[idx],
            calculatePercentageDiscount(remainingLineNet[idx], percent),
          );
          if (disc > 0) rawAllocations.set(idx, disc);
        }
      }
    } else if (promo.type === PromotionType.AMOUNT_OFF) {
      const amountPaisa = promo.conditions.discountAmountPaisa ?? 0;
      if (amountPaisa > 0) {
        const targetIndices = cart.lines
          .map((line, idx) => ({ line, idx }))
          .filter(({ line }) => lineMatchesScope(line, promo))
          .map(({ idx }) => idx);
        rawAllocations = allocateAmountAcrossLines(amountPaisa, targetIndices, remainingLineNet);
      }
    }

    const cappedAllocations = applyMaxCap(rawAllocations, promo.conditions.maxDiscountPaisa);
    let promoTotalDiscount = 0;
    const lineAllocations: AppliedPromotionLineAllocation[] = [];

    for (const [idx, amount] of [...cappedAllocations.entries()].sort(([a], [b]) => a - b)) {
      const safeDiscount = Math.max(0, Math.min(remainingLineNet[idx], amount));
      if (safeDiscount <= 0) continue;
      remainingLineNet[idx] -= safeDiscount;
      promoTotalDiscount += safeDiscount;

      lineAppliedPromos[idx].push({
        promotionId: promo.id,
        name: promo.name,
        discountPaisa: safeDiscount,
      });

      lineAllocations.push({
        lineIndex: idx,
        productId: cart.lines[idx].productId,
        variantId: cart.lines[idx].variantId ?? null,
        discountPaisa: safeDiscount,
      });
    }

    if (promoTotalDiscount > 0) {
      appliedPromotions.push({
        promotionId: promo.id,
        name: promo.name,
        code: promo.code ?? null,
        type: promo.type,
        scope: promo.scope,
        stackable: promo.stackable,
        priority: promo.priority,
        discountPaisa: promoTotalDiscount,
        lineAllocations,
      });
      if (!promo.stackable) {
        exclusiveApplied = true;
      }
    }
  }

  const lines: ComputedPromotionLine[] = cart.lines.map((line, idx) => {
    const grossPaisa = lineGrossPaisa[idx];
    const netAfterPromoPaisa = remainingLineNet[idx];
    const promoDiscountPaisa = grossPaisa - netAfterPromoPaisa;
    return {
      lineIndex: idx,
      productId: line.productId,
      variantId: line.variantId ?? null,
      grossPaisa,
      promoDiscountPaisa,
      netAfterPromoPaisa,
      appliedPromotions: lineAppliedPromos[idx],
    };
  });

  const totalPromoDiscountPaisa = lines.reduce((sum, l) => sum + l.promoDiscountPaisa, 0);
  const finalNetBeforeVatPaisa = Math.max(0, subtotalPaisa - totalPromoDiscountPaisa);

  return {
    subtotalPaisa,
    totalPromoDiscountPaisa,
    finalNetBeforeVatPaisa,
    lines,
    appliedPromotions,
  };
}

/**
 * Calculates how many whole bundle units can be fulfilled from component stock.
 */
export function calculateBundleAvailableStock(
  components: ReadonlyArray<{ availableQuantity: number; requiredQuantity: number }>,
): number {
  if (components.length === 0) return 0;
  let minBundles = Infinity;
  for (const c of components) {
    if (!Number.isFinite(c.requiredQuantity) || c.requiredQuantity <= 0) return 0;
    if (!Number.isFinite(c.availableQuantity) || c.availableQuantity <= 0) return 0;
    const possible = Math.floor(c.availableQuantity / c.requiredQuantity);
    if (possible < minBundles) minBundles = possible;
  }
  return Number.isFinite(minBundles) ? Math.max(0, minBundles) : 0;
}
