import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import {
  Prisma,
  ProductionOrderStatus,
  StockMovementType,
  WastageReason,
  WastageType,
} from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import {
  ApiErrorCode,
  calculateWeightedAverageCost,
  computeProductionCostRollup,
  computeProductionYieldMetrics,
  roundQty3,
  scaleRecipeQuantity,
} from '@dokandesk/shared';
import type {
  CancelProductionOrderInput,
  CompleteProductionOrderInput,
  CreateProductionOrderInput,
  CreateRecipeInput,
  ProductionOrderQueryInput,
  ProductionYieldReportQueryInput,
  RecipeQueryInput,
  RecordWastageLogInput,
  UpdateRecipeInput,
  WastageQueryInput,
} from './dto/production.dto.js';

const RECIPE_INCLUDE = {
  finished_product: {
    select: {
      id: true,
      name: true,
      sku: true,
      cost_price: true,
      selling_price: true,
      unit: { select: { id: true, name: true, code: true } },
    },
  },
  items: {
    include: {
      raw_product: {
        select: {
          id: true,
          name: true,
          sku: true,
          cost_price: true,
          unit: { select: { id: true, name: true, code: true } },
        },
      },
    },
    orderBy: { created_at: 'asc' as const },
  },
} satisfies Prisma.RecipeInclude;

const ORDER_INCLUDE = {
  branch: { select: { id: true, name: true, code: true } },
  recipe: {
    select: {
      id: true,
      code: true,
      name: true,
      expected_yield_qty: true,
    },
  },
  finished_product: {
    select: {
      id: true,
      name: true,
      sku: true,
      cost_price: true,
      selling_price: true,
      unit: { select: { id: true, name: true, code: true } },
    },
  },
  items: {
    include: {
      raw_product: {
        select: {
          id: true,
          name: true,
          sku: true,
          cost_price: true,
          unit: { select: { id: true, name: true, code: true } },
        },
      },
    },
    orderBy: { raw_product: { name: 'asc' as const } },
  },
  wastage_logs: {
    include: {
      product: {
        select: {
          id: true,
          name: true,
          sku: true,
          unit: { select: { id: true, name: true, code: true } },
        },
      },
    },
    orderBy: { created_at: 'asc' as const },
  },
} satisfies Prisma.ProductionOrderInclude;

@Injectable()
export class ProductionService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(InventoryService) private readonly inventoryService: InventoryService,
  ) {}

  // ================= 1. RECIPES (BOM) =================

  private enrichRecipe<
    T extends {
      expected_yield_qty: Prisma.Decimal | number;
      default_additional_cost_paisa: bigint | number;
      items: Array<{
        quantity: Prisma.Decimal | number;
        raw_product: { cost_price: bigint | number };
      }>;
    },
  >(recipe: T) {
    const rollup = computeProductionCostRollup({
      materials: recipe.items.map((item) => ({
        consumedQty: Number(item.quantity),
        unitCostPaisa: Number(item.raw_product.cost_price),
      })),
      additionalCostPaisa: Number(recipe.default_additional_cost_paisa),
      actualOutputQty: Number(recipe.expected_yield_qty),
    });

    return {
      ...recipe,
      estimated_material_cost_paisa: rollup.rawMaterialCostPaisa,
      estimated_total_cost_paisa: rollup.totalCostPaisa,
      estimated_unit_cost_paisa: rollup.unitCostPaisa,
    };
  }

  private enrichOrder<
    T extends {
      planned_output_qty: Prisma.Decimal | number;
      actual_output_qty: Prisma.Decimal | number;
      wastage_output_qty: Prisma.Decimal | number;
    },
  >(order: T) {
    const metrics = computeProductionYieldMetrics({
      plannedOutputQty: Number(order.planned_output_qty),
      actualOutputQty: Number(order.actual_output_qty),
      wastageQty: Number(order.wastage_output_qty),
    });
    return {
      ...order,
      yield_variance_qty: metrics.yieldVarianceQty,
      yield_rate_percent: metrics.yieldRatePercent,
      yield_variance_percent: metrics.yieldVariancePercent,
      wastage_rate_percent: metrics.wastageRatePercent,
    };
  }

  private async validateRecipeProducts(
    tx: Prisma.TransactionClient,
    tenantId: string,
    finishedProductId: string,
    items: Array<{ rawProductId: string }>,
  ) {
    const rawIds = items.map((i) => i.rawProductId);
    const uniqueRawIds = new Set(rawIds);
    if (uniqueRawIds.size !== rawIds.length) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Duplicate raw material products are not allowed in the same recipe',
      });
    }

    if (uniqueRawIds.has(finishedProductId)) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Finished product cannot be listed as its own raw material',
      });
    }

    const finishedProduct = await tx.product.findFirst({
      where: { id: finishedProductId, tenant_id: tenantId },
      select: {
        id: true,
        name: true,
        is_bundle: true,
        is_serial_tracked: true,
      },
    });
    if (!finishedProduct) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Finished product not found for this tenant',
      });
    }
    if (finishedProduct.is_bundle || finishedProduct.is_serial_tracked) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Bundles and serial-tracked products cannot be used as recipe finished goods',
      });
    }

    const rawProducts = await tx.product.findMany({
      where: { id: { in: rawIds }, tenant_id: tenantId },
      select: {
        id: true,
        name: true,
        is_bundle: true,
        is_serial_tracked: true,
      },
    });

    if (rawProducts.length !== uniqueRawIds.size) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'One or more raw material products not found for this tenant',
      });
    }

    const invalidRaw = rawProducts.find((p) => p.is_bundle || p.is_serial_tracked);
    if (invalidRaw) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Product "${invalidRaw.name}" cannot be used as a recipe raw material (bundles and serial-tracked items are unsupported)`,
      });
    }
  }

  async listRecipes(tenantId: string, query: RecipeQueryInput) {
    const where: Prisma.RecipeWhereInput = {
      tenant_id: tenantId,
      ...(query.finishedProductId ? { finished_product_id: query.finishedProductId } : {}),
      ...(query.isActive !== undefined ? { is_active: query.isActive } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { code: { contains: query.search, mode: 'insensitive' } },
              { finished_product: { name: { contains: query.search, mode: 'insensitive' } } },
              { finished_product: { sku: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.recipe.count({ where }),
      this.prisma.recipe.findMany({
        where,
        include: RECIPE_INCLUDE,
        orderBy: { created_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      items: rows.map((r) => this.enrichRecipe(r)),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getRecipeById(tenantId: string, recipeId: string) {
    const recipe = await this.prisma.recipe.findFirst({
      where: { id: recipeId, tenant_id: tenantId },
      include: RECIPE_INCLUDE,
    });
    if (!recipe) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Recipe not found',
      });
    }
    return this.enrichRecipe(recipe);
  }

  async createRecipe(tenantId: string, userId: string, dto: CreateRecipeInput) {
    return await this.prisma.$transaction(async (tx) => {
      await this.validateRecipeProducts(tx, tenantId, dto.finishedProductId, dto.items);

      let code = dto.code?.trim().toUpperCase();
      if (!code) {
        const count = await tx.recipe.count({ where: { tenant_id: tenantId } });
        code = `RCP-${String(count + 1).padStart(4, '0')}`;
      }

      const existingCode = await tx.recipe.findFirst({
        where: { tenant_id: tenantId, code },
        select: { id: true },
      });
      if (existingCode) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Recipe code "${code}" already exists`,
        });
      }

      const recipe = await tx.recipe.create({
        data: {
          tenant_id: tenantId,
          finished_product_id: dto.finishedProductId,
          code,
          name: dto.name,
          description: dto.description,
          expected_yield_qty: new Prisma.Decimal(dto.expectedYieldQty),
          default_additional_cost_paisa: BigInt(dto.defaultAdditionalCostPaisa),
          is_active: dto.isActive,
          created_by: userId,
          items: {
            create: dto.items.map((item) => ({
              tenant_id: tenantId,
              raw_product_id: item.rawProductId,
              quantity: new Prisma.Decimal(item.quantity),
              wastage_percent: new Prisma.Decimal(item.wastagePercent ?? 0),
              notes: item.notes,
            })),
          },
        },
        include: RECIPE_INCLUDE,
      });

      return this.enrichRecipe(recipe);
    });
  }

  async updateRecipe(tenantId: string, recipeId: string, dto: UpdateRecipeInput) {
    return await this.prisma.$transaction(async (tx) => {
      const existing = await tx.recipe.findFirst({
        where: { id: recipeId, tenant_id: tenantId },
        include: { items: true },
      });
      if (!existing) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Recipe not found',
        });
      }

      if (dto.items) {
        await this.validateRecipeProducts(tx, tenantId, existing.finished_product_id, dto.items);
      }

      let nextCode = dto.code?.trim().toUpperCase();
      if (nextCode && nextCode !== existing.code) {
        const dup = await tx.recipe.findFirst({
          where: { tenant_id: tenantId, code: nextCode, id: { not: recipeId } },
          select: { id: true },
        });
        if (dup) {
          throw new ConflictException({
            code: ApiErrorCode.BAD_REQUEST,
            message: `Recipe code "${nextCode}" already exists`,
          });
        }
      } else {
        nextCode = undefined;
      }

      if (dto.items) {
        await tx.recipeItem.deleteMany({
          where: { recipe_id: recipeId, tenant_id: tenantId },
        });
      }

      const updated = await tx.recipe.update({
        where: { id: recipeId },
        data: {
          ...(nextCode ? { code: nextCode } : {}),
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.expectedYieldQty !== undefined
            ? { expected_yield_qty: new Prisma.Decimal(dto.expectedYieldQty) }
            : {}),
          ...(dto.defaultAdditionalCostPaisa !== undefined
            ? { default_additional_cost_paisa: BigInt(dto.defaultAdditionalCostPaisa) }
            : {}),
          ...(dto.isActive !== undefined ? { is_active: dto.isActive } : {}),
          ...(dto.items
            ? {
                items: {
                  create: dto.items.map((item) => ({
                    tenant_id: tenantId,
                    raw_product_id: item.rawProductId,
                    quantity: new Prisma.Decimal(item.quantity),
                    wastage_percent: new Prisma.Decimal(item.wastagePercent ?? 0),
                    notes: item.notes,
                  })),
                },
              }
            : {}),
        },
        include: RECIPE_INCLUDE,
      });

      return this.enrichRecipe(updated);
    });
  }

  async deleteRecipe(tenantId: string, recipeId: string) {
    const existing = await this.prisma.recipe.findFirst({
      where: { id: recipeId, tenant_id: tenantId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Recipe not found',
      });
    }

    const orderCount = await this.prisma.productionOrder.count({
      where: { tenant_id: tenantId, recipe_id: recipeId },
    });
    if (orderCount > 0) {
      const deactivated = await this.prisma.recipe.update({
        where: { id: recipeId },
        data: { is_active: false },
        include: RECIPE_INCLUDE,
      });
      return {
        deleted: false,
        deactivated: true,
        recipe: this.enrichRecipe(deactivated),
      };
    }

    await this.prisma.recipe.delete({ where: { id: recipeId } });
    return { deleted: true, deactivated: false };
  }

  // ================= 2. PRODUCTION ORDERS =================

  private async allocateOrderNumber(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    branchCode: string,
  ): Promise<string> {
    await tx.$executeRaw`
      INSERT INTO production_counters (id, tenant_id, branch_id, last_number, updated_at)
      VALUES (gen_random_uuid(), ${tenantId}::uuid, ${branchId}::uuid, 0, NOW())
      ON CONFLICT (tenant_id, branch_id) DO NOTHING
    `;

    const [counter] = await tx.$queryRaw<Array<{ id: string; last_number: number }>>`
      SELECT id, last_number
      FROM production_counters
      WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid
      FOR UPDATE
    `;

    const nextNumber = Number(counter.last_number) + 1;
    await tx.productionCounter.update({
      where: { id: counter.id },
      data: { last_number: nextNumber },
    });

    return `PROD-${branchCode.toUpperCase()}-${String(nextNumber).padStart(6, '0')}`;
  }

  async listOrders(tenantId: string, query: ProductionOrderQueryInput) {
    const where: Prisma.ProductionOrderWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.recipeId ? { recipe_id: query.recipeId } : {}),
      ...(query.finishedProductId ? { finished_product_id: query.finishedProductId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { order_number: { contains: query.search, mode: 'insensitive' } },
              { recipe: { name: { contains: query.search, mode: 'insensitive' } } },
              { finished_product: { name: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      this.prisma.productionOrder.count({ where }),
      this.prisma.productionOrder.findMany({
        where,
        include: ORDER_INCLUDE,
        orderBy: { created_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      items: rows.map((o) => this.enrichOrder(o)),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async getOrderById(tenantId: string, orderId: string) {
    const order = await this.prisma.productionOrder.findFirst({
      where: { id: orderId, tenant_id: tenantId },
      include: ORDER_INCLUDE,
    });
    if (!order) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Production order not found',
      });
    }
    return this.enrichOrder(order);
  }

  async createOrder(tenantId: string, userId: string, dto: CreateProductionOrderInput) {
    return await this.prisma.$transaction(async (tx) => {
      const branch = await tx.branch.findFirst({
        where: { id: dto.branchId, tenant_id: tenantId },
        select: { id: true, code: true },
      });
      if (!branch) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Branch not found for this tenant',
        });
      }

      const recipe = await tx.recipe.findFirst({
        where: { id: dto.recipeId, tenant_id: tenantId },
        include: RECIPE_INCLUDE,
      });
      if (!recipe) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Recipe not found',
        });
      }
      if (!recipe.is_active) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Cannot create production order from an inactive recipe',
        });
      }

      const recipeYield = Number(recipe.expected_yield_qty);
      const plannedOutputQty = roundQty3(dto.plannedOutputQty ?? recipeYield);
      const overrideMap = new Map(
        (dto.materialOverrides ?? []).map((o) => [o.rawProductId, roundQty3(o.plannedQty)]),
      );

      for (const rawId of overrideMap.keys()) {
        if (!recipe.items.some((i) => i.raw_product_id === rawId)) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: `Override raw product ${rawId} is not part of recipe ${recipe.code}`,
          });
        }
      }

      const orderNumber = await this.allocateOrderNumber(tx, tenantId, branch.id, branch.code);
      const scaledAdditionalCost =
        dto.additionalCostPaisa !== undefined
          ? dto.additionalCostPaisa
          : Math.round(
              Number(recipe.default_additional_cost_paisa) * (plannedOutputQty / recipeYield),
            );

      const order = await tx.productionOrder.create({
        data: {
          tenant_id: tenantId,
          branch_id: branch.id,
          recipe_id: recipe.id,
          finished_product_id: recipe.finished_product_id,
          order_number: orderNumber,
          status: ProductionOrderStatus.DRAFT,
          planned_output_qty: new Prisma.Decimal(plannedOutputQty),
          additional_cost_paisa: BigInt(scaledAdditionalCost),
          notes: dto.notes,
          created_by: userId,
          items: {
            create: recipe.items.map((item) => {
              const plannedQty =
                overrideMap.get(item.raw_product_id) ??
                scaleRecipeQuantity(Number(item.quantity), recipeYield, plannedOutputQty);
              const unitCost = Number(item.raw_product.cost_price);
              return {
                tenant_id: tenantId,
                raw_product_id: item.raw_product_id,
                planned_qty: new Prisma.Decimal(plannedQty),
                unit_cost_paisa: BigInt(unitCost),
                total_cost_paisa: BigInt(Math.round(plannedQty * unitCost)),
              };
            }),
          },
        },
        include: ORDER_INCLUDE,
      });

      return this.enrichOrder(order);
    });
  }

  /**
   * Transitions DRAFT -> IN_PROGRESS and atomically consumes planned raw material quantities.
   */
  async startOrder(tenantId: string, userId: string, orderId: string) {
    return await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string; status: ProductionOrderStatus }>>`
        SELECT id, status
        FROM production_orders
        WHERE id = ${orderId}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `;
      if (!locked) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Production order not found',
        });
      }
      if (locked.status !== ProductionOrderStatus.DRAFT) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Only DRAFT production orders can be started (current status: ${locked.status})`,
        });
      }

      const order = await tx.productionOrder.findFirstOrThrow({
        where: { id: orderId, tenant_id: tenantId },
        include: { items: { include: { raw_product: { select: { id: true, cost_price: true } } } } },
      });

      const sortedItems = [...order.items].sort((a, b) =>
        a.raw_product_id.localeCompare(b.raw_product_id),
      );

      let rawMaterialCostPaisa = 0;
      for (const item of sortedItems) {
        const plannedQty = Number(item.planned_qty);
        const unitCostPaisa = Number(item.raw_product.cost_price);
        if (plannedQty > 0) {
          await this.inventoryService.recordMovementInternal(tx, {
            tenantId,
            branchId: order.branch_id,
            productId: item.raw_product_id,
            type: StockMovementType.PRODUCTION_CONSUME,
            quantity: -plannedQty,
            unitCostPaisa,
            referenceType: 'PRODUCTION_ORDER',
            referenceId: order.id,
            notes: `Raw material consumed for ${order.order_number}`,
            userId,
          });
        }
        const totalItemCost = Math.round(plannedQty * unitCostPaisa);
        rawMaterialCostPaisa += totalItemCost;
        await tx.productionOrderItem.update({
          where: { id: item.id },
          data: {
            consumed_qty: new Prisma.Decimal(plannedQty),
            unit_cost_paisa: BigInt(unitCostPaisa),
            total_cost_paisa: BigInt(totalItemCost),
          },
        });
      }

      const updated = await tx.productionOrder.update({
        where: { id: order.id },
        data: {
          status: ProductionOrderStatus.IN_PROGRESS,
          raw_material_cost_paisa: BigInt(rawMaterialCostPaisa),
          started_at: new Date(),
        },
        include: ORDER_INCLUDE,
      });

      return this.enrichOrder(updated);
    });
  }

  /**
   * Atomically consumes/reconciles raw materials, produces finished goods,
   * records wastage logs, and rolls cost up into the finished product's weighted-average cost.
   */
  async completeOrder(
    tenantId: string,
    userId: string,
    orderId: string,
    dto: CompleteProductionOrderInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string; status: ProductionOrderStatus }>>`
        SELECT id, status
        FROM production_orders
        WHERE id = ${orderId}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `;
      if (!locked) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Production order not found',
        });
      }
      if (
        locked.status !== ProductionOrderStatus.DRAFT &&
        locked.status !== ProductionOrderStatus.IN_PROGRESS
      ) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Cannot complete production order with status ${locked.status}`,
        });
      }

      const order = await tx.productionOrder.findFirstOrThrow({
        where: { id: orderId, tenant_id: tenantId },
        include: {
          items: {
            include: {
              raw_product: {
                select: { id: true, name: true, cost_price: true },
              },
            },
          },
        },
      });

      const consumptionMap = new Map(
        (dto.materialConsumptions ?? []).map((m) => [
          m.rawProductId,
          {
            consumedQty: roundQty3(m.consumedQty),
            wastageQty: roundQty3(m.wastageQty ?? 0),
          },
        ]),
      );

      for (const rawId of consumptionMap.keys()) {
        if (!order.items.some((i) => i.raw_product_id === rawId)) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: `Material consumption product ${rawId} is not part of production order ${order.order_number}`,
          });
        }
      }

      const sortedItems = [...order.items].sort((a, b) =>
        a.raw_product_id.localeCompare(b.raw_product_id),
      );

      const costInputs: Array<{ consumedQty: number; unitCostPaisa: number }> = [];
      const itemCostMap = new Map<string, number>();

      for (const item of sortedItems) {
        const override = consumptionMap.get(item.raw_product_id);
        const targetConsumedQty = override
          ? override.consumedQty
          : order.status === ProductionOrderStatus.IN_PROGRESS
            ? Number(item.consumed_qty)
            : Number(item.planned_qty);
        const targetWastageQty = override ? override.wastageQty : Number(item.wastage_qty);
        const alreadyConsumedQty =
          order.status === ProductionOrderStatus.IN_PROGRESS ? Number(item.consumed_qty) : 0;
        const deltaQty = roundQty3(targetConsumedQty - alreadyConsumedQty);

        const unitCostPaisa =
          order.status === ProductionOrderStatus.IN_PROGRESS && Number(item.unit_cost_paisa) > 0
            ? Number(item.unit_cost_paisa)
            : Number(item.raw_product.cost_price);

        itemCostMap.set(item.raw_product_id, unitCostPaisa);

        if (deltaQty > 0) {
          await this.inventoryService.recordMovementInternal(tx, {
            tenantId,
            branchId: order.branch_id,
            productId: item.raw_product_id,
            type: StockMovementType.PRODUCTION_CONSUME,
            quantity: -deltaQty,
            unitCostPaisa,
            referenceType: 'PRODUCTION_ORDER',
            referenceId: order.id,
            notes: `Raw material consumed for ${order.order_number}`,
            userId,
          });
        } else if (deltaQty < 0) {
          await this.inventoryService.recordMovementInternal(tx, {
            tenantId,
            branchId: order.branch_id,
            productId: item.raw_product_id,
            type: StockMovementType.PRODUCTION_CONSUME,
            quantity: Math.abs(deltaQty),
            unitCostPaisa,
            referenceType: 'PRODUCTION_ORDER',
            referenceId: order.id,
            notes: `Unused raw material returned from ${order.order_number}`,
            userId,
          });
        }

        const totalItemCost = Math.round(targetConsumedQty * unitCostPaisa);
        costInputs.push({ consumedQty: targetConsumedQty, unitCostPaisa });

        await tx.productionOrderItem.update({
          where: { id: item.id },
          data: {
            consumed_qty: new Prisma.Decimal(targetConsumedQty),
            wastage_qty: new Prisma.Decimal(targetWastageQty),
            unit_cost_paisa: BigInt(unitCostPaisa),
            total_cost_paisa: BigInt(totalItemCost),
          },
        });
      }

      const actualOutputQty = roundQty3(dto.actualOutputQty);
      const additionalCostPaisa =
        dto.additionalCostPaisa !== undefined
          ? dto.additionalCostPaisa
          : Number(order.additional_cost_paisa);

      const rollup = computeProductionCostRollup({
        materials: costInputs,
        additionalCostPaisa,
        actualOutputQty,
      });

      // Produce finished goods into branch stock
      const producedResult = await this.inventoryService.recordMovementInternal(tx, {
        tenantId,
        branchId: order.branch_id,
        productId: order.finished_product_id,
        type: StockMovementType.PRODUCTION_PRODUCE,
        quantity: actualOutputQty,
        unitCostPaisa: rollup.unitCostPaisa,
        referenceType: 'PRODUCTION_ORDER',
        referenceId: order.id,
        notes: `Finished goods produced by ${order.order_number}`,
        userId,
      });

      // Roll cost into finished product's weighted-average cost
      const previousProductCostPaisa = Number(producedResult.product.cost_price);
      const newProductCostPaisa = calculateWeightedAverageCost({
        currentQty: producedResult.currentQty,
        currentCostPaisa: previousProductCostPaisa,
        incomingQty: actualOutputQty,
        incomingCostPaisa: rollup.unitCostPaisa,
      });

      if (BigInt(newProductCostPaisa) !== producedResult.product.cost_price) {
        await tx.product.update({
          where: { id: order.finished_product_id },
          data: { cost_price: BigInt(newProductCostPaisa) },
        });

        await tx.priceHistory.create({
          data: {
            tenant_id: tenantId,
            product_id: order.finished_product_id,
            old_cost_price: producedResult.product.cost_price,
            new_cost_price: BigInt(newProductCostPaisa),
            old_selling_price: producedResult.product.selling_price,
            new_selling_price: producedResult.product.selling_price,
            change_reason: `Production cost roll-up: ${order.order_number}`,
            changed_by: userId,
          },
        });
      }

      // Record wastage logs
      const wastageEntries = dto.wastageEntries ?? [];
      let finishedGoodWastageSum = 0;

      for (const entry of wastageEntries) {
        let entryUnitCost = rollup.unitCostPaisa;
        if (entry.wastageType === WastageType.RAW_MATERIAL) {
          if (itemCostMap.has(entry.productId)) {
            entryUnitCost = itemCostMap.get(entry.productId)!;
          } else {
            const rawProd = await tx.product.findFirst({
              where: { id: entry.productId, tenant_id: tenantId },
              select: { cost_price: true },
            });
            if (!rawProd) {
              throw new NotFoundException({
                code: ApiErrorCode.NOT_FOUND,
                message: `Wastage product ${entry.productId} not found for this tenant`,
              });
            }
            entryUnitCost = Number(rawProd.cost_price);
          }
        } else {
          if (entry.productId !== order.finished_product_id) {
            throw new BadRequestException({
              code: ApiErrorCode.BAD_REQUEST,
              message: 'Finished-good wastage entry must reference the order finished product',
            });
          }
          finishedGoodWastageSum = roundQty3(finishedGoodWastageSum + entry.quantity);
        }

        await tx.wastageLog.create({
          data: {
            tenant_id: tenantId,
            branch_id: order.branch_id,
            production_order_id: order.id,
            product_id: entry.productId,
            wastage_type: entry.wastageType,
            reason: entry.reason,
            quantity: new Prisma.Decimal(roundQty3(entry.quantity)),
            unit_cost_paisa: BigInt(entryUnitCost),
            total_cost_paisa: BigInt(Math.round(entry.quantity * entryUnitCost)),
            notes: entry.notes,
            recorded_by: userId,
          },
        });
      }

      const wastageOutputQty = roundQty3(dto.wastageOutputQty ?? finishedGoodWastageSum);
      if (wastageOutputQty > 0 && finishedGoodWastageSum === 0) {
        await tx.wastageLog.create({
          data: {
            tenant_id: tenantId,
            branch_id: order.branch_id,
            production_order_id: order.id,
            product_id: order.finished_product_id,
            wastage_type: WastageType.FINISHED_GOOD,
            reason: WastageReason.OTHER,
            quantity: new Prisma.Decimal(wastageOutputQty),
            unit_cost_paisa: BigInt(rollup.unitCostPaisa),
            total_cost_paisa: BigInt(Math.round(wastageOutputQty * rollup.unitCostPaisa)),
            notes: `Output wastage on ${order.order_number}`,
            recorded_by: userId,
          },
        });
      }

      const completed = await tx.productionOrder.update({
        where: { id: order.id },
        data: {
          status: ProductionOrderStatus.COMPLETED,
          actual_output_qty: new Prisma.Decimal(actualOutputQty),
          wastage_output_qty: new Prisma.Decimal(wastageOutputQty),
          raw_material_cost_paisa: BigInt(rollup.rawMaterialCostPaisa),
          additional_cost_paisa: BigInt(rollup.additionalCostPaisa),
          total_cost_paisa: BigInt(rollup.totalCostPaisa),
          unit_cost_paisa: BigInt(rollup.unitCostPaisa),
          previous_product_cost_paisa: BigInt(previousProductCostPaisa),
          new_product_cost_paisa: BigInt(newProductCostPaisa),
          started_at: order.started_at ?? new Date(),
          completed_at: new Date(),
          completed_by: userId,
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
        },
        include: ORDER_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'PRODUCTION_ORDER_COMPLETED',
          entity_type: 'PRODUCTION_ORDER',
          entity_id: order.id,
          new_values: {
            orderNumber: order.order_number,
            plannedOutputQty: Number(order.planned_output_qty),
            actualOutputQty,
            wastageOutputQty,
            totalCostPaisa: rollup.totalCostPaisa,
            unitCostPaisa: rollup.unitCostPaisa,
            previousProductCostPaisa,
            newProductCostPaisa,
          },
        },
      });

      return this.enrichOrder(completed);
    });
  }

  /**
   * Cancels a DRAFT or IN_PROGRESS order. Reverses consumed raw materials if IN_PROGRESS.
   */
  async cancelOrder(
    tenantId: string,
    userId: string,
    orderId: string,
    dto: CancelProductionOrderInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string; status: ProductionOrderStatus }>>`
        SELECT id, status
        FROM production_orders
        WHERE id = ${orderId}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `;
      if (!locked) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Production order not found',
        });
      }
      if (
        locked.status === ProductionOrderStatus.COMPLETED ||
        locked.status === ProductionOrderStatus.CANCELLED
      ) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Cannot cancel production order with status ${locked.status}`,
        });
      }

      const order = await tx.productionOrder.findFirstOrThrow({
        where: { id: orderId, tenant_id: tenantId },
        include: { items: true },
      });

      if (locked.status === ProductionOrderStatus.IN_PROGRESS) {
        const sortedItems = [...order.items].sort((a, b) =>
          a.raw_product_id.localeCompare(b.raw_product_id),
        );
        for (const item of sortedItems) {
          const consumedQty = Number(item.consumed_qty);
          if (consumedQty > 0) {
            await this.inventoryService.recordMovementInternal(tx, {
              tenantId,
              branchId: order.branch_id,
              productId: item.raw_product_id,
              type: StockMovementType.PRODUCTION_CONSUME,
              quantity: consumedQty,
              unitCostPaisa: Number(item.unit_cost_paisa),
              referenceType: 'PRODUCTION_ORDER',
              referenceId: order.id,
              notes: `Reversed consumption on cancelled ${order.order_number}`,
              userId,
            });
            await tx.productionOrderItem.update({
              where: { id: item.id },
              data: { consumed_qty: new Prisma.Decimal(0), total_cost_paisa: 0n },
            });
          }
        }
      }

      const cancelled = await tx.productionOrder.update({
        where: { id: order.id },
        data: {
          status: ProductionOrderStatus.CANCELLED,
          cancelled_at: new Date(),
          notes: dto.reason
            ? [order.notes, `Cancelled: ${dto.reason}`].filter(Boolean).join(' | ')
            : order.notes,
        },
        include: ORDER_INCLUDE,
      });

      return this.enrichOrder(cancelled);
    });
  }

  // ================= 3. WASTAGE LOGS =================

  async listWastageLogs(tenantId: string, query: WastageQueryInput) {
    const where: Prisma.WastageLogWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.productionOrderId ? { production_order_id: query.productionOrderId } : {}),
      ...(query.productId ? { product_id: query.productId } : {}),
      ...(query.wastageType ? { wastage_type: query.wastageType } : {}),
      ...(query.reason ? { reason: query.reason } : {}),
      ...(query.startDate || query.endDate
        ? {
            created_at: {
              ...(query.startDate ? { gte: query.startDate } : {}),
              ...(query.endDate ? { lte: query.endDate } : {}),
            },
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.wastageLog.count({ where }),
      this.prisma.wastageLog.findMany({
        where,
        include: {
          branch: { select: { id: true, name: true, code: true } },
          product: {
            select: {
              id: true,
              name: true,
              sku: true,
              unit: { select: { id: true, name: true, code: true } },
            },
          },
          production_order: {
            select: { id: true, order_number: true, status: true },
          },
        },
        orderBy: { created_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async recordWastageLog(tenantId: string, userId: string, dto: RecordWastageLogInput) {
    return await this.prisma.$transaction(async (tx) => {
      const branch = await tx.branch.findFirst({
        where: { id: dto.branchId, tenant_id: tenantId },
        select: { id: true },
      });
      if (!branch) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Branch not found for this tenant',
        });
      }

      const product = await tx.product.findFirst({
        where: { id: dto.productId, tenant_id: tenantId },
        select: { id: true, cost_price: true, is_serial_tracked: true, is_bundle: true },
      });
      if (!product) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Product not found for this tenant',
        });
      }

      if (dto.productionOrderId) {
        const order = await tx.productionOrder.findFirst({
          where: { id: dto.productionOrderId, tenant_id: tenantId },
          select: { id: true, branch_id: true },
        });
        if (!order) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: 'Production order not found for this tenant',
          });
        }
        if (order.branch_id !== dto.branchId) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: 'Wastage branch must match production order branch',
          });
        }
      }

      const unitCostPaisa = Number(product.cost_price);
      const qty = roundQty3(dto.quantity);

      if (dto.deductStock) {
        if (product.is_serial_tracked || product.is_bundle) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: 'Cannot auto-deduct wastage stock for serial-tracked or bundle products',
          });
        }
        await this.inventoryService.recordMovementInternal(tx, {
          tenantId,
          branchId: dto.branchId,
          productId: dto.productId,
          type: StockMovementType.DAMAGE,
          quantity: -qty,
          unitCostPaisa,
          referenceType: dto.productionOrderId ? 'PRODUCTION_WASTAGE' : 'WASTAGE_LOG',
          referenceId: dto.productionOrderId ?? undefined,
          notes: dto.notes ?? `Production wastage (${dto.reason})`,
          userId,
        });
      }

      return await tx.wastageLog.create({
        data: {
          tenant_id: tenantId,
          branch_id: dto.branchId,
          production_order_id: dto.productionOrderId,
          product_id: dto.productId,
          wastage_type: dto.wastageType,
          reason: dto.reason,
          quantity: new Prisma.Decimal(qty),
          unit_cost_paisa: BigInt(unitCostPaisa),
          total_cost_paisa: BigInt(Math.round(qty * unitCostPaisa)),
          notes: dto.notes,
          recorded_by: userId,
        },
        include: {
          branch: { select: { id: true, name: true, code: true } },
          product: {
            select: {
              id: true,
              name: true,
              sku: true,
              unit: { select: { id: true, name: true, code: true } },
            },
          },
          production_order: {
            select: { id: true, order_number: true, status: true },
          },
        },
      });
    });
  }

  // ================= 4. YIELD VARIANCE REPORT =================

  async getYieldVarianceReport(tenantId: string, query: ProductionYieldReportQueryInput) {
    if (query.branchId) {
      const branch = await this.prisma.branch.findFirst({
        where: { id: query.branchId, tenant_id: tenantId },
        select: { id: true },
      });
      if (!branch) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Branch not found for this tenant',
        });
      }
    }

    const where: Prisma.ProductionOrderWhereInput = {
      tenant_id: tenantId,
      status: ProductionOrderStatus.COMPLETED,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.recipeId ? { recipe_id: query.recipeId } : {}),
      ...(query.finishedProductId ? { finished_product_id: query.finishedProductId } : {}),
      ...(query.startDate || query.endDate
        ? {
            completed_at: {
              ...(query.startDate ? { gte: query.startDate } : {}),
              ...(query.endDate ? { lte: query.endDate } : {}),
            },
          }
        : {}),
    };

    const orders = await this.prisma.productionOrder.findMany({
      where,
      include: {
        branch: { select: { id: true, name: true, code: true } },
        recipe: { select: { id: true, code: true, name: true, expected_yield_qty: true } },
        finished_product: {
          select: {
            id: true,
            name: true,
            sku: true,
            unit: { select: { id: true, name: true, code: true } },
          },
        },
        items: true,
        wastage_logs: {
          select: {
            wastage_type: true,
            quantity: true,
            total_cost_paisa: true,
          },
        },
      },
      orderBy: { completed_at: 'desc' },
    });

    const items = orders.map((order) => {
      const plannedOutputQty = Number(order.planned_output_qty);
      const actualOutputQty = Number(order.actual_output_qty);
      const wastageOutputQty = Number(order.wastage_output_qty);
      const metrics = computeProductionYieldMetrics({
        plannedOutputQty,
        actualOutputQty,
        wastageQty: wastageOutputQty,
      });

      const plannedRawQtyTotal = roundQty3(
        order.items.reduce((sum, i) => sum + Number(i.planned_qty), 0),
      );
      const consumedRawQtyTotal = roundQty3(
        order.items.reduce((sum, i) => sum + Number(i.consumed_qty), 0),
      );
      const rawMaterialWastageQty = roundQty3(
        order.items.reduce((sum, i) => sum + Number(i.wastage_qty), 0),
      );
      const wastageCostPaisa = order.wastage_logs.reduce(
        (sum, w) => sum + Number(w.total_cost_paisa),
        0,
      );

      return {
        orderId: order.id,
        orderNumber: order.order_number,
        completedAt: order.completed_at,
        branchId: order.branch.id,
        branchName: order.branch.name,
        recipeId: order.recipe.id,
        recipeCode: order.recipe.code,
        recipeName: order.recipe.name,
        finishedProductId: order.finished_product.id,
        finishedProductName: order.finished_product.name,
        finishedProductSku: order.finished_product.sku,
        unitCode: order.finished_product.unit.code,
        plannedOutputQty: metrics.plannedOutputQty,
        actualOutputQty: metrics.actualOutputQty,
        wastageOutputQty: metrics.wastageQty,
        yieldVarianceQty: metrics.yieldVarianceQty,
        yieldRatePercent: metrics.yieldRatePercent,
        yieldVariancePercent: metrics.yieldVariancePercent,
        wastageRatePercent: metrics.wastageRatePercent,
        plannedRawQtyTotal,
        consumedRawQtyTotal,
        rawMaterialVarianceQty: roundQty3(consumedRawQtyTotal - plannedRawQtyTotal),
        rawMaterialWastageQty,
        rawMaterialCostPaisa: Number(order.raw_material_cost_paisa),
        additionalCostPaisa: Number(order.additional_cost_paisa),
        totalCostPaisa: Number(order.total_cost_paisa),
        unitCostPaisa: Number(order.unit_cost_paisa),
        wastageCostPaisa,
      };
    });

    const totalPlannedOutputQty = roundQty3(items.reduce((s, i) => s + i.plannedOutputQty, 0));
    const totalActualOutputQty = roundQty3(items.reduce((s, i) => s + i.actualOutputQty, 0));
    const totalWastageOutputQty = roundQty3(items.reduce((s, i) => s + i.wastageOutputQty, 0));
    const aggregateMetrics = computeProductionYieldMetrics({
      plannedOutputQty: totalPlannedOutputQty,
      actualOutputQty: totalActualOutputQty,
      wastageQty: totalWastageOutputQty,
    });

    return {
      items,
      summary: {
        totalOrders: items.length,
        totalPlannedOutputQty,
        totalActualOutputQty,
        totalWastageOutputQty,
        totalYieldVarianceQty: aggregateMetrics.yieldVarianceQty,
        averageYieldRatePercent: aggregateMetrics.yieldRatePercent,
        overallYieldVariancePercent: aggregateMetrics.yieldVariancePercent,
        overallWastageRatePercent: aggregateMetrics.wastageRatePercent,
        totalProductionCostPaisa: items.reduce((s, i) => s + i.totalCostPaisa, 0),
        totalWastageCostPaisa: items.reduce((s, i) => s + i.wastageCostPaisa, 0),
      },
    };
  }
}
