import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import {
  Prisma,
  PromotionRedemptionStatus,
  PromotionScope,
  PromotionType,
} from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import {
  ApiErrorCode,
  applyPromotions,
  calculateBundleAvailableStock,
  resolveTieredUnitPrice,
  type ApplyPromotionsResult,
  type PromotionConditions,
  type PromotionRule,
  type PromotionScope as SharedPromotionScope,
  type PromotionType as SharedPromotionType,
  type TieredPriceListInput,
} from '@dokandesk/shared';
import type {
  BundleQueryInput,
  CreateBundleInput,
  CreatePromotionInput,
  PreviewPromotionsInput,
  PromotionQueryInput,
  UpdateBundleInput,
  UpdatePromotionInput,
} from './dto/promotions.dto.js';

export interface EvaluatedPromotionCheckoutLine {
  productId: string;
  variantId?: string | null;
  categoryId?: string | null;
  brandId?: string | null;
  quantity: number;
  unitPricePaisa: number;
}

@Injectable()
export class PromotionsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  // ================= PROMOTIONS CRUD =================

  async listPromotions(tenantId: string, query: PromotionQueryInput) {
    const where: Prisma.PromotionWhereInput = {
      tenant_id: tenantId,
      ...(query.type ? { type: query.type } : {}),
      ...(query.scope ? { scope: query.scope } : {}),
      ...(query.isActive !== undefined ? { is_active: query.isActive } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { code: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, promotions] = await Promise.all([
      this.prisma.promotion.count({ where }),
      this.prisma.promotion.findMany({
        where,
        orderBy: [{ priority: 'asc' }, { created_at: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: promotions.map((p) => this.serializePromotion(p)),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getPromotion(tenantId: string, id: string) {
    const promo = await this.prisma.promotion.findFirst({
      where: { id, tenant_id: tenantId },
    });
    if (!promo) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Promotion not found',
      });
    }
    return this.serializePromotion(promo);
  }

  async createPromotion(tenantId: string, userId: string, dto: CreatePromotionInput) {
    if (dto.code) {
      const dup = await this.prisma.promotion.findFirst({
        where: { tenant_id: tenantId, code: dto.code },
      });
      if (dup) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Promotion code '${dto.code}' already exists`,
        });
      }
    }

    await this.validateConditionReferences(tenantId, dto.conditions);

    const created = await this.prisma.$transaction(async (tx) => {
      const promo = await tx.promotion.create({
        data: {
          tenant_id: tenantId,
          name: dto.name,
          code: dto.code ?? null,
          description: dto.description ?? null,
          type: dto.type as PromotionType,
          scope: dto.scope as PromotionScope,
          conditions: dto.conditions as Prisma.InputJsonValue,
          priority: dto.priority,
          stackable: dto.stackable,
          valid_from: dto.validFrom ?? null,
          valid_to: dto.validTo ?? null,
          happy_hour_start: dto.happyHourStart ?? null,
          happy_hour_end: dto.happyHourEnd ?? null,
          happy_hour_days: dto.happyHourDays
            ? (dto.happyHourDays as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          min_cart_paisa: BigInt(dto.minCartPaisa),
          usage_limit: dto.usageLimit ?? null,
          per_customer_limit: dto.perCustomerLimit ?? null,
          is_active: dto.isActive,
          created_by: userId,
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'CREATE_PROMOTION',
          entity_type: 'Promotion',
          entity_id: promo.id,
          new_values: { name: promo.name, type: promo.type, scope: promo.scope },
        },
      });

      return promo;
    });

    return this.serializePromotion(created);
  }

  async updatePromotion(tenantId: string, userId: string, id: string, dto: UpdatePromotionInput) {
    const existing = await this.prisma.promotion.findFirst({
      where: { id, tenant_id: tenantId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Promotion not found',
      });
    }

    if (dto.code && dto.code !== existing.code) {
      const dup = await this.prisma.promotion.findFirst({
        where: { tenant_id: tenantId, code: dto.code, NOT: { id } },
      });
      if (dup) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Promotion code '${dto.code}' already exists`,
        });
      }
    }

    const mergedType = (dto.type ?? existing.type) as SharedPromotionType;
    const mergedScope = (dto.scope ?? existing.scope) as SharedPromotionScope;
    const mergedConditions = (dto.conditions ?? existing.conditions) as PromotionConditions;
    const mergedValidFrom = dto.validFrom !== undefined ? dto.validFrom : existing.valid_from;
    const mergedValidTo = dto.validTo !== undefined ? dto.validTo : existing.valid_to;
    const mergedHappyStart =
      dto.happyHourStart !== undefined ? dto.happyHourStart : existing.happy_hour_start;
    const mergedHappyEnd =
      dto.happyHourEnd !== undefined ? dto.happyHourEnd : existing.happy_hour_end;

    if (
      (mergedHappyStart && !mergedHappyEnd) ||
      (!mergedHappyStart && mergedHappyEnd)
    ) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Both happyHourStart and happyHourEnd must be specified together',
      });
    }
    if (mergedValidFrom && mergedValidTo && mergedValidTo < mergedValidFrom) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'validTo cannot be earlier than validFrom',
      });
    }

    if (mergedScope === 'PRODUCT' && (!mergedConditions.productIds || mergedConditions.productIds.length === 0)) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'productIds are required when scope is PRODUCT',
      });
    }
    if (mergedScope === 'CATEGORY' && (!mergedConditions.categoryIds || mergedConditions.categoryIds.length === 0)) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'categoryIds are required when scope is CATEGORY',
      });
    }
    if (mergedScope === 'BRAND' && (!mergedConditions.brandIds || mergedConditions.brandIds.length === 0)) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'brandIds are required when scope is BRAND',
      });
    }
    if (mergedType === 'BUY_X_GET_Y' && (!mergedConditions.buyQty || !mergedConditions.getQty)) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'buyQty and getQty are required for BUY_X_GET_Y promotions',
      });
    }

    if (dto.conditions) {
      await this.validateConditionReferences(tenantId, dto.conditions);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const promo = await tx.promotion.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.code !== undefined ? { code: dto.code } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.type !== undefined ? { type: dto.type as PromotionType } : {}),
          ...(dto.scope !== undefined ? { scope: dto.scope as PromotionScope } : {}),
          ...(dto.conditions !== undefined
            ? { conditions: dto.conditions as Prisma.InputJsonValue }
            : {}),
          ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
          ...(dto.stackable !== undefined ? { stackable: dto.stackable } : {}),
          ...(dto.validFrom !== undefined ? { valid_from: dto.validFrom } : {}),
          ...(dto.validTo !== undefined ? { valid_to: dto.validTo } : {}),
          ...(dto.happyHourStart !== undefined ? { happy_hour_start: dto.happyHourStart } : {}),
          ...(dto.happyHourEnd !== undefined ? { happy_hour_end: dto.happyHourEnd } : {}),
          ...(dto.happyHourDays !== undefined
            ? {
                happy_hour_days: dto.happyHourDays
                  ? (dto.happyHourDays as Prisma.InputJsonValue)
                  : Prisma.JsonNull,
              }
            : {}),
          ...(dto.minCartPaisa !== undefined ? { min_cart_paisa: BigInt(dto.minCartPaisa) } : {}),
          ...(dto.usageLimit !== undefined ? { usage_limit: dto.usageLimit } : {}),
          ...(dto.perCustomerLimit !== undefined ? { per_customer_limit: dto.perCustomerLimit } : {}),
          ...(dto.isActive !== undefined ? { is_active: dto.isActive } : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'UPDATE_PROMOTION',
          entity_type: 'Promotion',
          entity_id: id,
          old_values: { name: existing.name, isActive: existing.is_active },
          new_values: { name: promo.name, isActive: promo.is_active },
        },
      });

      return promo;
    });

    return this.serializePromotion(updated);
  }

  async deletePromotion(tenantId: string, userId: string, id: string) {
    const existing = await this.prisma.promotion.findFirst({
      where: { id, tenant_id: tenantId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Promotion not found',
      });
    }

    const redemptionsCount = await this.prisma.promotionRedemption.count({
      where: { promotion_id: id, tenant_id: tenantId },
    });

    if (redemptionsCount > 0) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message:
          'Cannot delete a promotion that already has redemptions; deactivate it instead',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.promotion.delete({ where: { id } });
      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'DELETE_PROMOTION',
          entity_type: 'Promotion',
          entity_id: id,
          old_values: { name: existing.name },
        },
      });
    });

    return { deleted: true, id };
  }

  // ================= BUNDLES / KITS CRUD =================

  async listBundles(tenantId: string, query: BundleQueryInput) {
    const where: Prisma.ProductBundleWhereInput = {
      tenant_id: tenantId,
      product: {
        ...(query.isActive !== undefined ? { is_active: query.isActive } : {}),
        ...(query.search
          ? {
              OR: [
                { name: { contains: query.search, mode: 'insensitive' } },
                { sku: { contains: query.search, mode: 'insensitive' } },
                { barcode: { contains: query.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
    };

    const [total, bundles] = await Promise.all([
      this.prisma.productBundle.count({ where }),
      this.prisma.productBundle.findMany({
        where,
        include: {
          product: {
            include: {
              category: { select: { id: true, name: true } },
              brand: { select: { id: true, name: true } },
              unit: { select: { id: true, name: true, code: true } },
            },
          },
          items: {
            include: {
              component_product: {
                include: { unit: { select: { id: true, name: true, code: true } } },
              },
            },
            orderBy: { created_at: 'asc' },
          },
        },
        orderBy: { created_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: bundles.map((b) => this.serializeBundle(b)),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getBundle(tenantId: string, id: string) {
    const bundle = await this.prisma.productBundle.findFirst({
      where: {
        tenant_id: tenantId,
        OR: [{ id }, { product_id: id }],
      },
      include: {
        product: {
          include: {
            category: { select: { id: true, name: true } },
            brand: { select: { id: true, name: true } },
            unit: { select: { id: true, name: true, code: true } },
          },
        },
        items: {
          include: {
            component_product: {
              include: { unit: { select: { id: true, name: true, code: true } } },
            },
          },
          orderBy: { created_at: 'asc' },
        },
      },
    });
    if (!bundle) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Product bundle not found',
      });
    }
    return this.serializeBundle(bundle);
  }

  async getBundleAvailability(tenantId: string, branchId: string) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, tenant_id: tenantId },
      select: { id: true },
    });
    if (!branch) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Branch not found for this tenant',
      });
    }

    const bundles = await this.prisma.productBundle.findMany({
      where: { tenant_id: tenantId, product: { is_active: true } },
      include: {
        items: { select: { component_product_id: true, quantity: true } },
      },
    });

    const componentIds = [
      ...new Set(bundles.flatMap((b) => b.items.map((i) => i.component_product_id))),
    ];
    const stockLevels =
      componentIds.length > 0
        ? await this.prisma.stockLevel.findMany({
            where: {
              tenant_id: tenantId,
              branch_id: branchId,
              product_id: { in: componentIds },
            },
            select: { product_id: true, current_quantity: true, reserved_quantity: true },
          })
        : [];

    const availMap = new Map(
      stockLevels.map((s) => [
        s.product_id,
        Math.max(0, Number(s.current_quantity) - Number(s.reserved_quantity)),
      ]),
    );

    return bundles.map((b) => ({
      bundleId: b.id,
      productId: b.product_id,
      availableQuantity: calculateBundleAvailableStock(
        b.items.map((i) => ({
          availableQuantity: availMap.get(i.component_product_id) ?? 0,
          requiredQuantity: Number(i.quantity),
        })),
      ),
    }));
  }

  async createBundle(tenantId: string, userId: string, dto: CreateBundleInput) {
    const componentIds = dto.items.map((i) => i.componentProductId);
    const components = await this.prisma.product.findMany({
      where: { id: { in: componentIds }, tenant_id: tenantId },
      select: { id: true, name: true, cost_price: true, is_bundle: true, is_active: true },
    });
    if (components.length !== componentIds.length) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'One or more component products were not found in this shop',
      });
    }
    for (const comp of components) {
      if (comp.is_bundle) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Nested bundles are not allowed: '${comp.name}' is already a bundle`,
        });
      }
    }

    const compMap = new Map(components.map((c) => [c.id, c]));
    const rolledUpCostPaisa = dto.items.reduce((sum, item) => {
      const comp = compMap.get(item.componentProductId)!;
      return sum + Math.round(Number(comp.cost_price) * item.quantity);
    }, 0);

    const bundleId = await this.prisma.$transaction(async (tx) => {
      let targetProductId = dto.productId;

      if (targetProductId) {
        const existingProduct = await tx.product.findFirst({
          where: { id: targetProductId, tenant_id: tenantId },
          include: { bundle: true, bundle_component_in: true },
        });
        if (!existingProduct) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: 'Bundle product not found in this shop',
          });
        }
        if (existingProduct.bundle) {
          throw new ConflictException({
            code: ApiErrorCode.BAD_REQUEST,
            message: 'This product is already configured as a bundle',
          });
        }
        if (existingProduct.bundle_component_in.length > 0) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: 'A product used as a component in another bundle cannot become a bundle',
          });
        }

        await tx.product.update({
          where: { id: targetProductId },
          data: {
            is_bundle: true,
            cost_price: BigInt(rolledUpCostPaisa),
            ...(dto.sellingPricePaisa !== undefined
              ? { selling_price: BigInt(dto.sellingPricePaisa) }
              : {}),
          },
        });
      } else {
        const existingSku = await tx.product.findFirst({
          where: { tenant_id: tenantId, sku: dto.sku! },
        });
        if (existingSku) {
          throw new ConflictException({
            code: ApiErrorCode.BAD_REQUEST,
            message: `Product with SKU '${dto.sku}' already exists in this shop`,
          });
        }
        const unit = await tx.unit.findFirst({
          where: { id: dto.unitId!, tenant_id: tenantId },
        });
        if (!unit) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: 'Specified unit not found in this shop',
          });
        }

        const createdProduct = await tx.product.create({
          data: {
            tenant_id: tenantId,
            name: dto.name!,
            sku: dto.sku!,
            barcode: dto.barcode ?? null,
            description: dto.description ?? null,
            category_id: dto.categoryId ?? null,
            brand_id: dto.brandId ?? null,
            unit_id: dto.unitId!,
            cost_price: BigInt(rolledUpCostPaisa),
            selling_price: BigInt(dto.sellingPricePaisa!),
            vat_rate_percent: dto.vatRatePercent ?? 0,
            reorder_level: 0,
            is_bundle: true,
            is_active: true,
          },
        });
        targetProductId = createdProduct.id;
      }

      const bundle = await tx.productBundle.create({
        data: {
          tenant_id: tenantId,
          product_id: targetProductId,
          notes: dto.notes ?? null,
          items: {
            create: dto.items.map((i) => ({
              tenant_id: tenantId,
              component_product_id: i.componentProductId,
              quantity: new Prisma.Decimal(i.quantity),
            })),
          },
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'CREATE_BUNDLE',
          entity_type: 'ProductBundle',
          entity_id: bundle.id,
          new_values: { productId: targetProductId, componentCount: dto.items.length },
        },
      });

      return bundle.id;
    });

    return this.getBundle(tenantId, bundleId);
  }

  async updateBundle(tenantId: string, userId: string, id: string, dto: UpdateBundleInput) {
    const existing = await this.prisma.productBundle.findFirst({
      where: { tenant_id: tenantId, OR: [{ id }, { product_id: id }] },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Product bundle not found',
      });
    }

    let rolledUpCostPaisa: number | undefined;
    if (dto.items) {
      const componentIds = dto.items.map((i) => i.componentProductId);
      if (componentIds.includes(existing.product_id)) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'A bundle cannot include itself as a component',
        });
      }
      const components = await this.prisma.product.findMany({
        where: { id: { in: componentIds }, tenant_id: tenantId },
        select: { id: true, name: true, cost_price: true, is_bundle: true },
      });
      if (components.length !== componentIds.length) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'One or more component products were not found in this shop',
        });
      }
      for (const comp of components) {
        if (comp.is_bundle) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: `Nested bundles are not allowed: '${comp.name}' is already a bundle`,
          });
        }
      }
      const compMap = new Map(components.map((c) => [c.id, c]));
      rolledUpCostPaisa = dto.items.reduce((sum, item) => {
        const comp = compMap.get(item.componentProductId)!;
        return sum + Math.round(Number(comp.cost_price) * item.quantity);
      }, 0);
    }

    await this.prisma.$transaction(async (tx) => {
      if (dto.notes !== undefined) {
        await tx.productBundle.update({
          where: { id: existing.id },
          data: { notes: dto.notes },
        });
      }

      if (
        rolledUpCostPaisa !== undefined ||
        dto.sellingPricePaisa !== undefined ||
        dto.isActive !== undefined
      ) {
        await tx.product.update({
          where: { id: existing.product_id },
          data: {
            ...(rolledUpCostPaisa !== undefined ? { cost_price: BigInt(rolledUpCostPaisa) } : {}),
            ...(dto.sellingPricePaisa !== undefined
              ? { selling_price: BigInt(dto.sellingPricePaisa) }
              : {}),
            ...(dto.isActive !== undefined ? { is_active: dto.isActive } : {}),
          },
        });
      }

      if (dto.items) {
        await tx.productBundleItem.deleteMany({
          where: { bundle_id: existing.id, tenant_id: tenantId },
        });
        await tx.productBundleItem.createMany({
          data: dto.items.map((i) => ({
            tenant_id: tenantId,
            bundle_id: existing.id,
            component_product_id: i.componentProductId,
            quantity: new Prisma.Decimal(i.quantity),
          })),
        });
      }

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'UPDATE_BUNDLE',
          entity_type: 'ProductBundle',
          entity_id: existing.id,
        },
      });
    });

    return this.getBundle(tenantId, existing.id);
  }

  async deleteBundle(tenantId: string, userId: string, id: string) {
    const existing = await this.prisma.productBundle.findFirst({
      where: { tenant_id: tenantId, OR: [{ id }, { product_id: id }] },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Product bundle not found',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.productBundle.delete({ where: { id: existing.id } });
      await tx.product.update({
        where: { id: existing.product_id },
        data: { is_bundle: false },
      });
      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'DELETE_BUNDLE',
          entity_type: 'ProductBundle',
          entity_id: existing.id,
        },
      });
    });

    return { deleted: true, id: existing.id };
  }

  // ================= POS CART PREVIEW & TRANSACTIONAL CHECKOUT EVALUATION =================

  async previewCartPromotions(tenantId: string, dto: PreviewPromotionsInput) {
    if (dto.items.length === 0) {
      return applyPromotions({ lines: [], customerId: dto.customerId ?? null }, []);
    }

    const productIds = [...new Set(dto.items.map((i) => i.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, tenant_id: tenantId, is_active: true },
      select: {
        id: true,
        category_id: true,
        brand_id: true,
        selling_price: true,
      },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    const variantIds = [
      ...new Set(dto.items.map((i) => i.variantId).filter((v): v is string => Boolean(v))),
    ];
    const variants =
      variantIds.length > 0
        ? await this.prisma.productVariant.findMany({
            where: { id: { in: variantIds }, tenant_id: tenantId, is_active: true },
            select: { id: true, product_id: true, selling_price: true },
          })
        : [];
    const variantMap = new Map(variants.map((v) => [v.id, v]));

    let customerGroupId: string | null = null;
    if (dto.customerId) {
      const cust = await this.prisma.customer.findFirst({
        where: { id: dto.customerId, tenant_id: tenantId, is_active: true },
        select: { customer_group_id: true },
      });
      customerGroupId = cust?.customer_group_id ?? null;
    }

    const activePriceListsRaw = await this.prisma.priceList.findMany({
      where: {
        tenant_id: tenantId,
        is_active: true,
        ...(customerGroupId
          ? { OR: [{ customer_group_id: customerGroupId }, { customer_group_id: null }] }
          : { customer_group_id: null }),
        items: { some: { product_id: { in: productIds } } },
      },
      include: {
        items: {
          where: { product_id: { in: productIds } },
          select: { product_id: true, variant_id: true, min_qty: true, unit_price_paisa: true },
        },
      },
    });

    const priceLists: TieredPriceListInput[] = activePriceListsRaw.map((pl) => ({
      id: pl.id,
      name: pl.name,
      customerGroupId: pl.customer_group_id,
      priority: pl.priority,
      isActive: pl.is_active,
      validFrom: pl.valid_from,
      validTo: pl.valid_to,
      items: pl.items.map((pi) => ({
        productId: pi.product_id,
        variantId: pi.variant_id,
        minQty: Number(pi.min_qty),
        unitPricePaisa: Number(pi.unit_price_paisa),
      })),
    }));

    const now = new Date();
    const lines = dto.items
      .filter((item) => productMap.has(item.productId))
      .map((item) => {
        const product = productMap.get(item.productId)!;
        const variant = item.variantId ? variantMap.get(item.variantId) : null;
        const baseUnitPricePaisa = Number(variant?.selling_price ?? product.selling_price);
        const resolved = resolveTieredUnitPrice({
          baseUnitPricePaisa,
          productId: product.id,
          variantId: variant?.id ?? null,
          quantity: item.quantity,
          customerGroupId,
          priceLists,
          asOf: now,
        });

        return {
          productId: product.id,
          variantId: variant?.id ?? null,
          categoryId: product.category_id,
          brandId: product.brand_id,
          quantity: item.quantity,
          unitPricePaisa: resolved.unitPricePaisa,
        };
      });

    return this.evaluatePromotionsInternal(this.prisma, {
      tenantId,
      customerId: dto.customerId ?? null,
      customerGroupId,
      lines,
      asOf: now,
      lockRows: false,
    });
  }

  /**
   * Evaluates active promotions inside a checkout transaction, locking promotion rows
   * FOR UPDATE so usage_limit and per_customer_limit are concurrency-safe.
   */
  async evaluateAndLockCheckoutPromotions(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      customerId: string | null;
      customerGroupId: string | null;
      lines: EvaluatedPromotionCheckoutLine[];
      asOf?: Date;
    },
  ): Promise<ApplyPromotionsResult> {
    return this.evaluatePromotionsInternal(tx, {
      ...params,
      asOf: params.asOf ?? new Date(),
      lockRows: true,
    });
  }

  // ================= PRIVATE HELPERS =================

  private async evaluatePromotionsInternal(
    db: Prisma.TransactionClient | PrismaService,
    params: {
      tenantId: string;
      customerId: string | null;
      customerGroupId: string | null;
      lines: EvaluatedPromotionCheckoutLine[];
      asOf: Date;
      lockRows: boolean;
    },
  ): Promise<ApplyPromotionsResult> {
    if (params.lines.length === 0) {
      return applyPromotions({ lines: [] }, [], { asOf: params.asOf });
    }

    if (params.lockRows) {
      // Lock active promotion rows in deterministic ID order so concurrent checkouts never exceed usage_limit
      await db.$queryRaw`
        SELECT id FROM promotions
        WHERE tenant_id = ${params.tenantId}::uuid AND is_active = true
        ORDER BY id ASC
        FOR UPDATE
      `;
    }

    const activePromos = await db.promotion.findMany({
      where: {
        tenant_id: params.tenantId,
        is_active: true,
      },
      orderBy: [{ priority: 'asc' }, { created_at: 'asc' }, { id: 'asc' }],
    });

    if (activePromos.length === 0) {
      return applyPromotions(
        {
          lines: params.lines,
          customerId: params.customerId,
          customerGroupId: params.customerGroupId,
        },
        [],
        { asOf: params.asOf },
      );
    }

    const promoIds = activePromos.map((p) => p.id);
    const appliedCountsRaw = await db.promotionRedemption.groupBy({
      by: ['promotion_id'],
      where: {
        tenant_id: params.tenantId,
        promotion_id: { in: promoIds },
        status: PromotionRedemptionStatus.APPLIED,
      },
      _count: { id: true },
    });
    const totalCountMap = new Map(appliedCountsRaw.map((r) => [r.promotion_id, r._count.id]));

    let customerCountMap = new Map<string, number>();
    if (params.customerId) {
      const custCountsRaw = await db.promotionRedemption.groupBy({
        by: ['promotion_id'],
        where: {
          tenant_id: params.tenantId,
          promotion_id: { in: promoIds },
          customer_id: params.customerId,
          status: PromotionRedemptionStatus.APPLIED,
        },
        _count: { id: true },
      });
      customerCountMap = new Map(custCountsRaw.map((r) => [r.promotion_id, r._count.id]));
    }

    const rules: PromotionRule[] = activePromos.map((p) => ({
      id: p.id,
      name: p.name,
      code: p.code,
      type: p.type as SharedPromotionType,
      scope: p.scope as SharedPromotionScope,
      conditions: (p.conditions ?? {}) as PromotionConditions,
      priority: p.priority,
      stackable: p.stackable,
      validFrom: p.valid_from,
      validTo: p.valid_to,
      happyHourStart: p.happy_hour_start,
      happyHourEnd: p.happy_hour_end,
      happyHourDays: Array.isArray(p.happy_hour_days) ? (p.happy_hour_days as number[]) : null,
      minCartPaisa: Number(p.min_cart_paisa),
      usageLimit: p.usage_limit,
      perCustomerLimit: p.per_customer_limit,
      redemptionCount: totalCountMap.get(p.id) ?? 0,
      customerRedemptionCount: customerCountMap.get(p.id) ?? 0,
      isActive: p.is_active,
      createdAt: p.created_at,
    }));

    return applyPromotions(
      {
        lines: params.lines,
        customerId: params.customerId,
        customerGroupId: params.customerGroupId,
      },
      rules,
      { asOf: params.asOf },
    );
  }

  private async validateConditionReferences(tenantId: string, conditions: PromotionConditions) {
    const productIds = [
      ...(conditions.productIds ?? []),
      ...(conditions.rewardProductIds ?? []),
    ];
    if (productIds.length > 0) {
      const uniqueIds = [...new Set(productIds)];
      const found = await this.prisma.product.count({
        where: { id: { in: uniqueIds }, tenant_id: tenantId },
      });
      if (found !== uniqueIds.length) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'One or more referenced productIds were not found in this shop',
        });
      }
    }

    if (conditions.categoryIds && conditions.categoryIds.length > 0) {
      const uniqueIds = [...new Set(conditions.categoryIds)];
      const found = await this.prisma.category.count({
        where: { id: { in: uniqueIds }, tenant_id: tenantId },
      });
      if (found !== uniqueIds.length) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'One or more referenced categoryIds were not found in this shop',
        });
      }
    }

    if (conditions.brandIds && conditions.brandIds.length > 0) {
      const uniqueIds = [...new Set(conditions.brandIds)];
      const found = await this.prisma.brand.count({
        where: { id: { in: uniqueIds }, tenant_id: tenantId },
      });
      if (found !== uniqueIds.length) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'One or more referenced brandIds were not found in this shop',
        });
      }
    }

    if (conditions.customerGroupIds && conditions.customerGroupIds.length > 0) {
      const uniqueIds = [...new Set(conditions.customerGroupIds)];
      const found = await this.prisma.customerGroup.count({
        where: { id: { in: uniqueIds }, tenant_id: tenantId },
      });
      if (found !== uniqueIds.length) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'One or more referenced customerGroupIds were not found in this shop',
        });
      }
    }
  }

  private serializePromotion(p: {
    id: string;
    tenant_id: string;
    name: string;
    code: string | null;
    description: string | null;
    type: PromotionType;
    scope: PromotionScope;
    conditions: Prisma.JsonValue;
    priority: number;
    stackable: boolean;
    valid_from: Date | null;
    valid_to: Date | null;
    happy_hour_start: string | null;
    happy_hour_end: string | null;
    happy_hour_days: Prisma.JsonValue | null;
    min_cart_paisa: bigint;
    usage_limit: number | null;
    per_customer_limit: number | null;
    redemption_count: number;
    is_active: boolean;
    created_by: string | null;
    created_at: Date;
    updated_at: Date;
  }) {
    return {
      id: p.id,
      tenantId: p.tenant_id,
      name: p.name,
      code: p.code,
      description: p.description,
      type: p.type,
      scope: p.scope,
      conditions: (p.conditions ?? {}) as PromotionConditions,
      priority: p.priority,
      stackable: p.stackable,
      validFrom: p.valid_from,
      validTo: p.valid_to,
      happyHourStart: p.happy_hour_start,
      happyHourEnd: p.happy_hour_end,
      happyHourDays: Array.isArray(p.happy_hour_days) ? (p.happy_hour_days as number[]) : null,
      minCartPaisa: Number(p.min_cart_paisa),
      usageLimit: p.usage_limit,
      perCustomerLimit: p.per_customer_limit,
      redemptionCount: p.redemption_count,
      isActive: p.is_active,
      createdBy: p.created_by,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
    };
  }

  private serializeBundle(b: {
    id: string;
    tenant_id: string;
    product_id: string;
    notes: string | null;
    created_at: Date;
    updated_at: Date;
    product: {
      id: string;
      name: string;
      sku: string;
      barcode: string | null;
      description: string | null;
      cost_price: bigint;
      selling_price: bigint;
      vat_rate_percent: Prisma.Decimal;
      is_active: boolean;
      category: { id: string; name: string } | null;
      brand: { id: string; name: string } | null;
      unit: { id: string; name: string; code: string };
    };
    items: Array<{
      id: string;
      component_product_id: string;
      quantity: Prisma.Decimal;
      component_product: {
        id: string;
        name: string;
        sku: string;
        cost_price: bigint;
        selling_price: bigint;
        unit: { id: string; name: string; code: string };
      };
    }>;
  }) {
    const componentTotalSellingPaisa = b.items.reduce(
      (sum, i) => sum + Math.round(Number(i.component_product.selling_price) * Number(i.quantity)),
      0,
    );
    const componentTotalCostPaisa = b.items.reduce(
      (sum, i) => sum + Math.round(Number(i.component_product.cost_price) * Number(i.quantity)),
      0,
    );

    return {
      id: b.id,
      tenantId: b.tenant_id,
      productId: b.product_id,
      notes: b.notes,
      product: {
        id: b.product.id,
        name: b.product.name,
        sku: b.product.sku,
        barcode: b.product.barcode,
        description: b.product.description,
        costPricePaisa: Number(b.product.cost_price),
        sellingPricePaisa: Number(b.product.selling_price),
        vatRatePercent: Number(b.product.vat_rate_percent),
        isActive: b.product.is_active,
        category: b.product.category,
        brand: b.product.brand,
        unit: b.product.unit,
      },
      componentTotalCostPaisa,
      componentTotalSellingPaisa,
      savingsPaisa: Math.max(0, componentTotalSellingPaisa - Number(b.product.selling_price)),
      items: b.items.map((i) => ({
        id: i.id,
        componentProductId: i.component_product_id,
        quantity: Number(i.quantity),
        componentProduct: {
          id: i.component_product.id,
          name: i.component_product.name,
          sku: i.component_product.sku,
          costPricePaisa: Number(i.component_product.cost_price),
          sellingPricePaisa: Number(i.component_product.selling_price),
          unit: i.component_product.unit,
        },
      })),
      createdAt: b.created_at,
      updatedAt: b.updated_at,
    };
  }
}
