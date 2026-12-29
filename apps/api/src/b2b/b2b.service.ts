import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import {
  AccountTransactionDirection,
  AccountTransactionType,
  B2bDocumentType,
  CustomerLedgerEntryType,
  DeliveryChallanStatus,
  Prisma,
  QuotationStatus,
  SalePaymentMethod,
  SaleStatus,
  SalesOrderStatus,
  StockMovementType,
} from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { AccountsService } from '../accounts/accounts.service.js';
import { AccountingService } from '../accounting/accounting.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import {
  ApiErrorCode,
  Role,
  calculateChallanInvoiceBilling,
  calculateCreditTermsDueDate,
  calculateSaleTotals,
  formatBranchInvoiceNumber,
  planDeliveryChallanAllocation,
  resolveTieredUnitPrice,
  validateSalePaymentSum,
  type TieredPriceListInput,
} from '@dokandesk/shared';
import type {
  B2bLineItemInput,
  CancelSalesOrderInput,
  ConvertQuotationInput,
  CreateCustomerGroupInput,
  CreateDeliveryChallanInput,
  CreateInvoiceFromChallansInput,
  CreatePriceListInput,
  CreateQuotationInput,
  CreateSalesOrderInput,
  CustomerGroupQueryInput,
  DeliveryChallanQueryInput,
  PriceListQueryInput,
  QuotationQueryInput,
  ResolvePricesInput,
  SalesOrderQueryInput,
  SendQuotationInput,
  UpdateCustomerGroupInput,
  UpdatePriceListInput,
  UpdateQuotationInput,
  UpsertPriceListItemsInput,
} from './dto/b2b.dto.js';
import { B2bDocumentPdfService } from './services/b2b-document-pdf.service.js';

const QUOTATION_INCLUDE = {
  branch: { select: { id: true, name: true, code: true, address: true, phone: true } },
  customer: {
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      address: true,
      customer_group_id: true,
      credit_terms_days: true,
    },
  },
  items: { orderBy: { created_at: 'asc' as const } },
} satisfies Prisma.QuotationInclude;

const SALES_ORDER_INCLUDE = {
  branch: { select: { id: true, name: true, code: true, address: true, phone: true } },
  customer: {
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      address: true,
      customer_group_id: true,
      credit_terms_days: true,
    },
  },
  quotation: { select: { id: true, quote_number: true } },
  items: { orderBy: { created_at: 'asc' as const } },
  challans: {
    select: {
      id: true,
      challan_number: true,
      status: true,
      dispatched_at: true,
    },
    orderBy: { created_at: 'desc' as const },
  },
  sales: {
    select: {
      id: true,
      invoice_number: true,
      total_paisa: true,
      paid_paisa: true,
      due_paisa: true,
      status: true,
      created_at: true,
    },
    orderBy: { created_at: 'desc' as const },
  },
} satisfies Prisma.SalesOrderInclude;

const CHALLAN_INCLUDE = {
  branch: { select: { id: true, name: true, code: true, address: true, phone: true } },
  customer: { select: { id: true, name: true, phone: true, address: true } },
  sales_order: { select: { id: true, order_number: true, status: true, credit_terms_days: true } },
  items: { orderBy: { created_at: 'asc' as const } },
  billings: {
    select: {
      id: true,
      sale_id: true,
      delivery_challan_item_id: true,
      quantity: true,
      sale: { select: { id: true, invoice_number: true, total_paisa: true, due_date: true } },
    },
  },
} satisfies Prisma.DeliveryChallanInclude;

@Injectable()
export class B2bService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(InventoryService) private readonly inventoryService: InventoryService,
    @Inject(CustomersService) private readonly customersService: CustomersService,
    @Inject(B2bDocumentPdfService) private readonly pdfService: B2bDocumentPdfService,
    @Optional() @Inject(AccountsService) private readonly accountsService?: AccountsService,
    @Optional()
    @Inject(NotificationsService)
    private readonly notificationsService?: NotificationsService,
    @Optional() @Inject(AccountingService) private readonly accountingService?: AccountingService,
  ) {}

  // ================= 1. CUSTOMER GROUPS =================

  async createCustomerGroup(tenantId: string, userId: string, dto: CreateCustomerGroupInput) {
    const conflict = await this.prisma.customerGroup.findFirst({
      where: {
        tenant_id: tenantId,
        OR: [{ code: dto.code }, { name: dto.name }],
      },
    });
    if (conflict) {
      throw new ConflictException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Customer group with this name or code already exists',
      });
    }

    return await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.customerGroup.updateMany({
          where: { tenant_id: tenantId, is_default: true },
          data: { is_default: false },
        });
      }

      const group = await tx.customerGroup.create({
        data: {
          tenant_id: tenantId,
          name: dto.name,
          code: dto.code,
          description: dto.description ?? null,
          default_credit_terms_days: dto.defaultCreditTermsDays,
          is_default: dto.isDefault,
          is_active: dto.isActive,
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'CUSTOMER_GROUP_CREATED',
          entity_type: 'CustomerGroup',
          entity_id: group.id,
          new_values: {
            name: group.name,
            code: group.code,
            defaultCreditTermsDays: group.default_credit_terms_days,
          },
        },
      });

      return group;
    });
  }

  async listCustomerGroups(tenantId: string, query: CustomerGroupQueryInput) {
    const where: Prisma.CustomerGroupWhereInput = {
      tenant_id: tenantId,
      ...(query.isActive !== undefined ? { is_active: query.isActive } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { code: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, groups] = await Promise.all([
      this.prisma.customerGroup.count({ where }),
      this.prisma.customerGroup.findMany({
        where,
        include: {
          _count: { select: { customers: true, price_lists: true } },
        },
        orderBy: [{ is_default: 'desc' }, { name: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: groups,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getCustomerGroupById(tenantId: string, groupId: string) {
    const group = await this.prisma.customerGroup.findFirst({
      where: { id: groupId, tenant_id: tenantId },
      include: { _count: { select: { customers: true, price_lists: true } } },
    });
    if (!group) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Customer group not found',
      });
    }
    return group;
  }

  async updateCustomerGroup(
    tenantId: string,
    userId: string,
    groupId: string,
    dto: UpdateCustomerGroupInput,
  ) {
    await this.getCustomerGroupById(tenantId, groupId);

    if (dto.code || dto.name) {
      const conflict = await this.prisma.customerGroup.findFirst({
        where: {
          tenant_id: tenantId,
          id: { not: groupId },
          OR: [...(dto.code ? [{ code: dto.code }] : []), ...(dto.name ? [{ name: dto.name }] : [])],
        },
      });
      if (conflict) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Another customer group already uses this name or code',
        });
      }
    }

    return await this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.customerGroup.updateMany({
          where: { tenant_id: tenantId, is_default: true, id: { not: groupId } },
          data: { is_default: false },
        });
      }

      const updated = await tx.customerGroup.update({
        where: { id: groupId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.code !== undefined ? { code: dto.code } : {}),
          ...(dto.description !== undefined ? { description: dto.description ?? null } : {}),
          ...(dto.defaultCreditTermsDays !== undefined
            ? { default_credit_terms_days: dto.defaultCreditTermsDays }
            : {}),
          ...(dto.isDefault !== undefined ? { is_default: dto.isDefault } : {}),
          ...(dto.isActive !== undefined ? { is_active: dto.isActive } : {}),
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'CUSTOMER_GROUP_UPDATED',
          entity_type: 'CustomerGroup',
          entity_id: groupId,
          new_values: { name: updated.name, code: updated.code },
        },
      });

      return updated;
    });
  }

  async deleteCustomerGroup(tenantId: string, userId: string, groupId: string) {
    const group = await this.getCustomerGroupById(tenantId, groupId);
    if (group._count.customers > 0 || group._count.price_lists > 0) {
      return await this.prisma.customerGroup.update({
        where: { id: groupId },
        data: { is_active: false },
      });
    }
    const deleted = await this.prisma.customerGroup.delete({ where: { id: groupId } });
    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'CUSTOMER_GROUP_DELETED',
        entity_type: 'CustomerGroup',
        entity_id: groupId,
      },
    });
    return deleted;
  }

  // ================= 2. PRICE LISTS & TIERS =================

  async createPriceList(tenantId: string, userId: string, dto: CreatePriceListInput) {
    const conflict = await this.prisma.priceList.findFirst({
      where: { tenant_id: tenantId, name: dto.name },
    });
    if (conflict) {
      throw new ConflictException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Price list "${dto.name}" already exists`,
      });
    }

    if (dto.customerGroupId) {
      await this.getCustomerGroupById(tenantId, dto.customerGroupId);
    }

    await this.validatePriceListItemsInput(tenantId, dto.items);

    return await this.prisma.$transaction(async (tx) => {
      const priceList = await tx.priceList.create({
        data: {
          tenant_id: tenantId,
          customer_group_id: dto.customerGroupId ?? null,
          name: dto.name,
          description: dto.description ?? null,
          priority: dto.priority,
          valid_from: dto.validFrom ?? null,
          valid_to: dto.validTo ?? null,
          is_active: dto.isActive,
          created_by: userId,
          items: {
            create: dto.items.map((item) => ({
              tenant_id: tenantId,
              product_id: item.productId,
              variant_id: item.variantId ?? null,
              min_qty: new Prisma.Decimal(item.minQty),
              unit_price_paisa: BigInt(item.unitPricePaisa),
            })),
          },
        },
        include: {
          customer_group: { select: { id: true, name: true, code: true } },
          items: {
            include: {
              product: { select: { id: true, name: true, sku: true, selling_price: true } },
              variant: { select: { id: true, name: true, sku: true, selling_price: true } },
            },
            orderBy: [{ product_id: 'asc' }, { min_qty: 'asc' }],
          },
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'PRICE_LIST_CREATED',
          entity_type: 'PriceList',
          entity_id: priceList.id,
          new_values: {
            name: priceList.name,
            customerGroupId: priceList.customer_group_id,
            itemCount: dto.items.length,
          },
        },
      });

      return priceList;
    });
  }

  async listPriceLists(tenantId: string, query: PriceListQueryInput) {
    const where: Prisma.PriceListWhereInput = {
      tenant_id: tenantId,
      ...(query.customerGroupId ? { customer_group_id: query.customerGroupId } : {}),
      ...(query.isActive !== undefined ? { is_active: query.isActive } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, priceLists] = await Promise.all([
      this.prisma.priceList.count({ where }),
      this.prisma.priceList.findMany({
        where,
        include: {
          customer_group: { select: { id: true, name: true, code: true } },
          _count: { select: { items: true } },
        },
        orderBy: [{ priority: 'desc' }, { name: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: priceLists,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getPriceListById(tenantId: string, priceListId: string) {
    const priceList = await this.prisma.priceList.findFirst({
      where: { id: priceListId, tenant_id: tenantId },
      include: {
        customer_group: { select: { id: true, name: true, code: true } },
        items: {
          include: {
            product: { select: { id: true, name: true, sku: true, selling_price: true } },
            variant: { select: { id: true, name: true, sku: true, selling_price: true } },
          },
          orderBy: [{ product_id: 'asc' }, { min_qty: 'asc' }],
        },
      },
    });
    if (!priceList) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Price list not found',
      });
    }
    return priceList;
  }

  async updatePriceList(
    tenantId: string,
    userId: string,
    priceListId: string,
    dto: UpdatePriceListInput,
  ) {
    await this.getPriceListById(tenantId, priceListId);

    if (dto.name) {
      const conflict = await this.prisma.priceList.findFirst({
        where: { tenant_id: tenantId, name: dto.name, id: { not: priceListId } },
      });
      if (conflict) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Price list "${dto.name}" already exists`,
        });
      }
    }

    if (dto.customerGroupId) {
      await this.getCustomerGroupById(tenantId, dto.customerGroupId);
    }

    const updated = await this.prisma.priceList.update({
      where: { id: priceListId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.customerGroupId !== undefined ? { customer_group_id: dto.customerGroupId } : {}),
        ...(dto.description !== undefined ? { description: dto.description ?? null } : {}),
        ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
        ...(dto.validFrom !== undefined ? { valid_from: dto.validFrom ?? null } : {}),
        ...(dto.validTo !== undefined ? { valid_to: dto.validTo ?? null } : {}),
        ...(dto.isActive !== undefined ? { is_active: dto.isActive } : {}),
      },
      include: {
        customer_group: { select: { id: true, name: true, code: true } },
        _count: { select: { items: true } },
      },
    });

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'PRICE_LIST_UPDATED',
        entity_type: 'PriceList',
        entity_id: priceListId,
        new_values: { name: updated.name, isActive: updated.is_active },
      },
    });

    return updated;
  }

  async upsertPriceListItems(
    tenantId: string,
    userId: string,
    priceListId: string,
    dto: UpsertPriceListItemsInput,
  ) {
    await this.getPriceListById(tenantId, priceListId);
    await this.validatePriceListItemsInput(tenantId, dto.items);

    return await this.prisma.$transaction(async (tx) => {
      if (dto.replaceAll) {
        await tx.priceListItem.deleteMany({
          where: { tenant_id: tenantId, price_list_id: priceListId },
        });
      }

      for (const item of dto.items) {
        const existing = await tx.priceListItem.findFirst({
          where: {
            tenant_id: tenantId,
            price_list_id: priceListId,
            product_id: item.productId,
            variant_id: item.variantId ?? null,
            min_qty: new Prisma.Decimal(item.minQty),
          },
        });

        if (existing) {
          await tx.priceListItem.update({
            where: { id: existing.id },
            data: { unit_price_paisa: BigInt(item.unitPricePaisa) },
          });
        } else {
          await tx.priceListItem.create({
            data: {
              tenant_id: tenantId,
              price_list_id: priceListId,
              product_id: item.productId,
              variant_id: item.variantId ?? null,
              min_qty: new Prisma.Decimal(item.minQty),
              unit_price_paisa: BigInt(item.unitPricePaisa),
            },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'PRICE_LIST_ITEMS_UPDATED',
          entity_type: 'PriceList',
          entity_id: priceListId,
          new_values: { replaceAll: dto.replaceAll, itemCount: dto.items.length },
        },
      });

      return await tx.priceList.findFirst({
        where: { id: priceListId, tenant_id: tenantId },
        include: {
          customer_group: { select: { id: true, name: true, code: true } },
          items: {
            include: {
              product: { select: { id: true, name: true, sku: true, selling_price: true } },
              variant: { select: { id: true, name: true, sku: true, selling_price: true } },
            },
            orderBy: [{ product_id: 'asc' }, { min_qty: 'asc' }],
          },
        },
      });
    });
  }

  async deletePriceList(tenantId: string, userId: string, priceListId: string) {
    await this.getPriceListById(tenantId, priceListId);
    const deleted = await this.prisma.priceList.delete({ where: { id: priceListId } });
    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'PRICE_LIST_DELETED',
        entity_type: 'PriceList',
        entity_id: priceListId,
      },
    });
    return deleted;
  }

  async resolvePrices(tenantId: string, dto: ResolvePricesInput) {
    let customerGroupId = dto.customerGroupId ?? null;
    if (!customerGroupId && dto.customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: dto.customerId, tenant_id: tenantId },
        select: { customer_group_id: true },
      });
      if (!customer) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Customer not found for this tenant',
        });
      }
      customerGroupId = customer.customer_group_id;
    }

    const productIds = [...new Set(dto.items.map((i) => i.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, tenant_id: tenantId, is_active: true },
      select: { id: true, selling_price: true, vat_rate_percent: true },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));
    if (productMap.size !== productIds.length) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'One or more products not found or inactive for this tenant',
      });
    }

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

    const priceLists = await this.loadActivePriceListsForProducts(
      this.prisma,
      tenantId,
      productIds,
      customerGroupId,
    );

    const now = new Date();
    const resolved = dto.items.map((item) => {
      const product = productMap.get(item.productId)!;
      const variant = item.variantId ? variantMap.get(item.variantId) : undefined;
      if (item.variantId && (!variant || variant.product_id !== product.id)) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Product variant not found for product',
        });
      }

      const baseUnitPricePaisa = Number(variant?.selling_price ?? product.selling_price);
      const result = resolveTieredUnitPrice({
        baseUnitPricePaisa,
        productId: item.productId,
        variantId: item.variantId ?? null,
        quantity: item.quantity,
        customerGroupId,
        priceLists,
        asOf: now,
      });

      return {
        productId: item.productId,
        variantId: item.variantId ?? null,
        quantity: item.quantity,
        ...result,
      };
    });

    return {
      customerGroupId,
      items: resolved,
    };
  }

  // ================= 3. QUOTATIONS =================

  async createQuotation(tenantId: string, user: AuthTokenPayload, dto: CreateQuotationInput) {
    await this.assertBranchAccess(tenantId, user, dto.branchId);

    return await this.prisma.$transaction(async (tx) => {
      const { tenant, branch, customer } = await this.loadHeaderEntities(
        tx,
        tenantId,
        dto.branchId,
        dto.customerId,
      );

      const pricedLines = await this.priceB2bLines(
        tx,
        tenantId,
        Number(tenant.vat_rate_percent),
        customer.customer_group_id,
        dto.items,
      );

      const totals = calculateSaleTotals({
        lines: pricedLines.map((l) => ({
          quantity: l.quantity,
          unitPricePaisa: l.unitPricePaisa,
          vatRatePercent: l.vatRatePercent,
          discountPaisa: l.inputDiscountPaisa,
          discountPercent: l.inputDiscountPercent,
        })),
        orderDiscountPaisa: dto.orderDiscountPaisa,
        orderDiscountPercent: dto.orderDiscountPercent,
      });

      const quoteNumber = await this.allocateB2bDocumentNumber(
        tx,
        tenantId,
        branch.id,
        branch.code,
        B2bDocumentType.QUOTATION,
      );

      const effectiveTerms =
        dto.creditTermsDays ??
        customer.credit_terms_days ??
        customer.customer_group?.default_credit_terms_days ??
        0;

      const quotation = await tx.quotation.create({
        data: {
          tenant_id: tenantId,
          branch_id: branch.id,
          customer_id: customer.id,
          quote_number: quoteNumber,
          status: QuotationStatus.DRAFT,
          public_token: randomBytes(18).toString('hex'),
          valid_until: dto.validUntil ?? null,
          credit_terms_days: effectiveTerms > 0 ? effectiveTerms : null,
          subtotal_paisa: BigInt(totals.subtotalPaisa),
          line_discount_paisa: BigInt(totals.lineDiscountPaisa),
          order_discount_paisa: BigInt(totals.orderDiscountPaisa),
          discount_paisa: BigInt(totals.totalDiscountPaisa),
          vat_paisa: BigInt(totals.vatPaisa),
          total_paisa: BigInt(totals.totalPaisa),
          notes: dto.notes ?? null,
          terms_and_conditions: dto.termsAndConditions ?? null,
          created_by: user.sub,
          items: {
            create: pricedLines.map((line, i) => {
              const computed = totals.lines[i];
              const lineDiscount =
                computed.lineDiscountPaisa + computed.allocatedOrderDiscountPaisa;
              return {
                tenant_id: tenantId,
                product_id: line.productId,
                variant_id: line.variantId,
                product_name: line.productName,
                sku: line.sku,
                quantity: new Prisma.Decimal(line.quantity),
                unit_price_paisa: BigInt(line.unitPricePaisa),
                gross_paisa: BigInt(computed.grossPaisa),
                discount_paisa: BigInt(lineDiscount),
                vat_rate_percent: new Prisma.Decimal(line.vatRatePercent),
                vat_paisa: BigInt(computed.vatPaisa),
                total_paisa: BigInt(computed.lineTotalPaisa),
              };
            }),
          },
        },
        include: QUOTATION_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: user.sub,
          action: 'QUOTATION_CREATED',
          entity_type: 'Quotation',
          entity_id: quotation.id,
          new_values: { quoteNumber, totalPaisa: totals.totalPaisa },
        },
      });

      return quotation;
    });
  }

  async listQuotations(tenantId: string, query: QuotationQueryInput) {
    const where: Prisma.QuotationWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.customerId ? { customer_id: query.customerId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { quote_number: { contains: query.search, mode: 'insensitive' } },
              { customer: { name: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, quotations] = await Promise.all([
      this.prisma.quotation.count({ where }),
      this.prisma.quotation.findMany({
        where,
        include: {
          branch: { select: { id: true, name: true, code: true } },
          customer: { select: { id: true, name: true, phone: true } },
          _count: { select: { items: true } },
        },
        orderBy: [{ created_at: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: quotations,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getQuotationById(tenantId: string, quotationId: string) {
    const quotation = await this.prisma.quotation.findFirst({
      where: { id: quotationId, tenant_id: tenantId },
      include: QUOTATION_INCLUDE,
    });
    if (!quotation) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Quotation not found',
      });
    }
    return quotation;
  }

  async updateQuotation(
    tenantId: string,
    user: AuthTokenPayload,
    quotationId: string,
    dto: UpdateQuotationInput,
  ) {
    const existing = await this.getQuotationById(tenantId, quotationId);
    if (
      existing.status !== QuotationStatus.DRAFT &&
      existing.status !== QuotationStatus.SENT
    ) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Cannot edit quotation in ${existing.status} status`,
      });
    }

    return await this.prisma.$transaction(async (tx) => {
      let totalsUpdate: Prisma.QuotationUpdateInput = {};
      if (dto.items) {
        const tenant = await tx.tenant.findUnique({
          where: { id: tenantId },
          select: { vat_rate_percent: true },
        });
        const pricedLines = await this.priceB2bLines(
          tx,
          tenantId,
          Number(tenant?.vat_rate_percent ?? 0),
          existing.customer.customer_group_id,
          dto.items,
        );
        const totals = calculateSaleTotals({
          lines: pricedLines.map((l) => ({
            quantity: l.quantity,
            unitPricePaisa: l.unitPricePaisa,
            vatRatePercent: l.vatRatePercent,
            discountPaisa: l.inputDiscountPaisa,
            discountPercent: l.inputDiscountPercent,
          })),
          orderDiscountPaisa: dto.orderDiscountPaisa,
          orderDiscountPercent: dto.orderDiscountPercent,
        });

        await tx.quotationItem.deleteMany({
          where: { quotation_id: quotationId, tenant_id: tenantId },
        });

        totalsUpdate = {
          subtotal_paisa: BigInt(totals.subtotalPaisa),
          line_discount_paisa: BigInt(totals.lineDiscountPaisa),
          order_discount_paisa: BigInt(totals.orderDiscountPaisa),
          discount_paisa: BigInt(totals.totalDiscountPaisa),
          vat_paisa: BigInt(totals.vatPaisa),
          total_paisa: BigInt(totals.totalPaisa),
          items: {
            create: pricedLines.map((line, i) => {
              const computed = totals.lines[i];
              const lineDiscount =
                computed.lineDiscountPaisa + computed.allocatedOrderDiscountPaisa;
              return {
                tenant_id: tenantId,
                product_id: line.productId,
                variant_id: line.variantId,
                product_name: line.productName,
                sku: line.sku,
                quantity: new Prisma.Decimal(line.quantity),
                unit_price_paisa: BigInt(line.unitPricePaisa),
                gross_paisa: BigInt(computed.grossPaisa),
                discount_paisa: BigInt(lineDiscount),
                vat_rate_percent: new Prisma.Decimal(line.vatRatePercent),
                vat_paisa: BigInt(computed.vatPaisa),
                total_paisa: BigInt(computed.lineTotalPaisa),
              };
            }),
          },
        };
      }

      const updated = await tx.quotation.update({
        where: { id: quotationId },
        data: {
          ...(dto.validUntil !== undefined ? { valid_until: dto.validUntil ?? null } : {}),
          ...(dto.creditTermsDays !== undefined
            ? { credit_terms_days: dto.creditTermsDays ?? null }
            : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes ?? null } : {}),
          ...(dto.termsAndConditions !== undefined
            ? { terms_and_conditions: dto.termsAndConditions ?? null }
            : {}),
          ...totalsUpdate,
        },
        include: QUOTATION_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: user.sub,
          action: 'QUOTATION_UPDATED',
          entity_type: 'Quotation',
          entity_id: quotationId,
        },
      });

      return updated;
    });
  }

  async sendQuotation(
    tenantId: string,
    userId: string,
    quotationId: string,
    dto: SendQuotationInput,
  ) {
    const existing = await this.getQuotationById(tenantId, quotationId);
    if (
      existing.status === QuotationStatus.CONVERTED ||
      existing.status === QuotationStatus.CANCELLED ||
      existing.status === QuotationStatus.EXPIRED
    ) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Cannot send quotation in ${existing.status} status`,
      });
    }

    const publicToken = existing.public_token ?? randomBytes(18).toString('hex');
    const updated = await this.prisma.quotation.update({
      where: { id: quotationId },
      data: {
        status: QuotationStatus.SENT,
        sent_at: new Date(),
        public_token: publicToken,
      },
      include: QUOTATION_INCLUDE,
    });

    const recipient = dto.recipientEmail?.trim() || existing.customer.email;
    if (dto.sendEmail && recipient && this.notificationsService) {
      const tenant = await this.prisma.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true },
      });
      await this.notificationsService.sendEmail({
        tenantId,
        type: 'B2B_QUOTATION',
        recipientEmail: recipient,
        subject: `Quotation ${updated.quote_number} from ${tenant?.name ?? 'DokanDesk'}`,
        text: `Quotation ${updated.quote_number} is ready. View link token: ${publicToken}`,
        html: `<p>Dear ${existing.customer.name},</p><p>Your quotation <strong>${updated.quote_number}</strong> is ready.</p><p>Shareable token: <code>${publicToken}</code></p>`,
        metadata: { quotationId: updated.id, quoteNumber: updated.quote_number },
      });
    }

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'QUOTATION_SENT',
        entity_type: 'Quotation',
        entity_id: quotationId,
        new_values: { publicToken },
      },
    });

    return updated;
  }

  async expireQuotation(tenantId: string, userId: string, quotationId: string) {
    const existing = await this.getQuotationById(tenantId, quotationId);
    if (
      existing.status === QuotationStatus.CONVERTED ||
      existing.status === QuotationStatus.CANCELLED
    ) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Cannot expire quotation in ${existing.status} status`,
      });
    }

    const updated = await this.prisma.quotation.update({
      where: { id: quotationId },
      data: { status: QuotationStatus.EXPIRED },
      include: QUOTATION_INCLUDE,
    });

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'QUOTATION_EXPIRED',
        entity_type: 'Quotation',
        entity_id: quotationId,
      },
    });

    return updated;
  }

  async cancelQuotation(tenantId: string, userId: string, quotationId: string) {
    const existing = await this.getQuotationById(tenantId, quotationId);
    if (existing.status === QuotationStatus.CONVERTED) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Cannot cancel a quotation that has already been converted to a sales order',
      });
    }

    const updated = await this.prisma.quotation.update({
      where: { id: quotationId },
      data: { status: QuotationStatus.CANCELLED },
      include: QUOTATION_INCLUDE,
    });

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'QUOTATION_CANCELLED',
        entity_type: 'Quotation',
        entity_id: quotationId,
      },
    });

    return updated;
  }

  async convertQuotationToOrder(
    tenantId: string,
    user: AuthTokenPayload,
    quotationId: string,
    dto: ConvertQuotationInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      const [lock] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM quotations
        WHERE id = ${quotationId}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `;
      if (!lock) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Quotation not found',
        });
      }

      const quotation = await tx.quotation.findFirst({
        where: { id: quotationId, tenant_id: tenantId },
        include: { items: true, branch: true, customer: true },
      });
      if (!quotation) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Quotation not found',
        });
      }

      await this.assertBranchAccess(tenantId, user, quotation.branch_id);

      if (quotation.status === QuotationStatus.CONVERTED) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Quotation has already been converted to a sales order',
        });
      }
      if (
        quotation.status === QuotationStatus.EXPIRED ||
        quotation.status === QuotationStatus.CANCELLED
      ) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Cannot convert quotation in ${quotation.status} status`,
        });
      }
      if (quotation.valid_until && quotation.valid_until.getTime() < Date.now()) {
        await tx.quotation.update({
          where: { id: quotationId },
          data: { status: QuotationStatus.EXPIRED },
        });
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Quotation has expired and cannot be converted',
        });
      }

      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { allow_negative_stock: true },
      });

      const productIds = [...new Set(quotation.items.map((i) => i.product_id))];
      const products = await tx.product.findMany({
        where: { id: { in: productIds }, tenant_id: tenantId },
        select: { id: true, cost_price: true, reorder_level: true },
      });
      const productMap = new Map(products.map((p) => [p.id, p]));

      const reserveLines = quotation.items.map((item) => ({
        productId: item.product_id,
        quantity: Number(item.quantity),
        reorderLevel: productMap.get(item.product_id)?.reorder_level ?? new Prisma.Decimal(0),
      }));

      await this.reserveStockInternal(
        tx,
        tenantId,
        quotation.branch_id,
        reserveLines,
        tenant?.allow_negative_stock ?? false,
      );

      const orderNumber = await this.allocateB2bDocumentNumber(
        tx,
        tenantId,
        quotation.branch_id,
        quotation.branch.code,
        B2bDocumentType.SALES_ORDER,
      );

      const salesOrder = await tx.salesOrder.create({
        data: {
          tenant_id: tenantId,
          branch_id: quotation.branch_id,
          customer_id: quotation.customer_id,
          quotation_id: quotation.id,
          order_number: orderNumber,
          status: SalesOrderStatus.CONFIRMED,
          expected_delivery_date: dto.expectedDeliveryDate ?? null,
          credit_terms_days: dto.creditTermsDays ?? quotation.credit_terms_days,
          subtotal_paisa: quotation.subtotal_paisa,
          line_discount_paisa: quotation.line_discount_paisa,
          order_discount_paisa: quotation.order_discount_paisa,
          discount_paisa: quotation.discount_paisa,
          vat_paisa: quotation.vat_paisa,
          total_paisa: quotation.total_paisa,
          notes: dto.notes ?? quotation.notes,
          confirmed_at: new Date(),
          created_by: user.sub,
          items: {
            create: quotation.items.map((item) => ({
              tenant_id: tenantId,
              product_id: item.product_id,
              variant_id: item.variant_id,
              product_name: item.product_name,
              sku: item.sku,
              ordered_quantity: item.quantity,
              reserved_quantity: item.quantity,
              delivered_quantity: new Prisma.Decimal(0),
              invoiced_quantity: new Prisma.Decimal(0),
              unit_price_paisa: item.unit_price_paisa,
              unit_cost_paisa: productMap.get(item.product_id)?.cost_price ?? 0n,
              gross_paisa: item.gross_paisa,
              discount_paisa: item.discount_paisa,
              vat_rate_percent: item.vat_rate_percent,
              vat_paisa: item.vat_paisa,
              total_paisa: item.total_paisa,
            })),
          },
        },
        include: SALES_ORDER_INCLUDE,
      });

      await tx.quotation.update({
        where: { id: quotationId },
        data: {
          status: QuotationStatus.CONVERTED,
          converted_order_id: salesOrder.id,
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: user.sub,
          action: 'QUOTATION_CONVERTED_TO_ORDER',
          entity_type: 'SalesOrder',
          entity_id: salesOrder.id,
          new_values: { quotationId, quoteNumber: quotation.quote_number, orderNumber },
        },
      });

      return salesOrder;
    });
  }

  async getPublicQuotationByToken(token: string) {
    const quotation = await this.prisma.quotation.findFirst({
      where: { public_token: token },
      include: {
        tenant: { select: { name: true, currency: true } },
        branch: { select: { name: true, code: true, address: true, phone: true } },
        customer: { select: { name: true } },
        items: { orderBy: { created_at: 'asc' } },
      },
    });

    if (!quotation) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Public quotation link not found or invalid',
      });
    }

    const isPastExpiry =
      quotation.valid_until !== null &&
      quotation.valid_until.getTime() < Date.now() &&
      (quotation.status === QuotationStatus.DRAFT || quotation.status === QuotationStatus.SENT);

    return {
      quoteNumber: quotation.quote_number,
      status: isPastExpiry ? QuotationStatus.EXPIRED : quotation.status,
      createdAt: quotation.created_at,
      validUntil: quotation.valid_until,
      creditTermsDays: quotation.credit_terms_days,
      tenant: quotation.tenant,
      branch: quotation.branch,
      customerName: quotation.customer.name,
      subtotalPaisa: Number(quotation.subtotal_paisa),
      discountPaisa: Number(quotation.discount_paisa),
      vatPaisa: Number(quotation.vat_paisa),
      totalPaisa: Number(quotation.total_paisa),
      notes: quotation.notes,
      termsAndConditions: quotation.terms_and_conditions,
      items: quotation.items.map((item) => ({
        productName: item.product_name,
        sku: item.sku,
        quantity: Number(item.quantity),
        unitPricePaisa: Number(item.unit_price_paisa),
        discountPaisa: Number(item.discount_paisa),
        vatPaisa: Number(item.vat_paisa),
        totalPaisa: Number(item.total_paisa),
      })),
    };
  }

  async generateQuotationPdf(tenantId: string, quotationId: string) {
    const quotation = await this.getQuotationById(tenantId, quotationId);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, currency: true },
    });
    if (!tenant) {
      throw new NotFoundException({ code: ApiErrorCode.TENANT_NOT_FOUND, message: 'Tenant not found' });
    }

    const buffer = await this.pdfService.generateQuotationPdf({
      tenant,
      branch: quotation.branch,
      customer: {
        name: quotation.customer.name,
        phone: quotation.customer.phone,
        email: quotation.customer.email,
        address: quotation.customer.address,
      },
      quotation: {
        quoteNumber: quotation.quote_number,
        status: quotation.status,
        createdAt: quotation.created_at,
        validUntil: quotation.valid_until,
        creditTermsDays: quotation.credit_terms_days,
        subtotalPaisa: Number(quotation.subtotal_paisa),
        discountPaisa: Number(quotation.discount_paisa),
        vatPaisa: Number(quotation.vat_paisa),
        totalPaisa: Number(quotation.total_paisa),
        notes: quotation.notes,
        termsAndConditions: quotation.terms_and_conditions,
      },
      items: quotation.items.map((item) => ({
        productName: item.product_name,
        sku: item.sku,
        quantity: Number(item.quantity),
        unitPricePaisa: Number(item.unit_price_paisa),
        discountPaisa: Number(item.discount_paisa),
        vatPaisa: Number(item.vat_paisa),
        totalPaisa: Number(item.total_paisa),
      })),
    });

    return { filename: `quotation-${quotation.quote_number}.pdf`, buffer };
  }

  // ================= 4. SALES ORDERS & SOFT RESERVATION =================

  async createSalesOrder(tenantId: string, user: AuthTokenPayload, dto: CreateSalesOrderInput) {
    await this.assertBranchAccess(tenantId, user, dto.branchId);

    return await this.prisma.$transaction(async (tx) => {
      const { tenant, branch, customer } = await this.loadHeaderEntities(
        tx,
        tenantId,
        dto.branchId,
        dto.customerId,
      );

      const pricedLines = await this.priceB2bLines(
        tx,
        tenantId,
        Number(tenant.vat_rate_percent),
        customer.customer_group_id,
        dto.items,
      );

      const totals = calculateSaleTotals({
        lines: pricedLines.map((l) => ({
          quantity: l.quantity,
          unitPricePaisa: l.unitPricePaisa,
          vatRatePercent: l.vatRatePercent,
          discountPaisa: l.inputDiscountPaisa,
          discountPercent: l.inputDiscountPercent,
        })),
        orderDiscountPaisa: dto.orderDiscountPaisa,
        orderDiscountPercent: dto.orderDiscountPercent,
      });

      if (!dto.saveAsDraft) {
        await this.reserveStockInternal(
          tx,
          tenantId,
          branch.id,
          pricedLines.map((l) => ({
            productId: l.productId,
            quantity: l.quantity,
            reorderLevel: l.reorderLevel,
          })),
          tenant.allow_negative_stock,
        );
      }

      const orderNumber = await this.allocateB2bDocumentNumber(
        tx,
        tenantId,
        branch.id,
        branch.code,
        B2bDocumentType.SALES_ORDER,
      );

      const effectiveTerms =
        dto.creditTermsDays ??
        customer.credit_terms_days ??
        customer.customer_group?.default_credit_terms_days ??
        0;

      const order = await tx.salesOrder.create({
        data: {
          tenant_id: tenantId,
          branch_id: branch.id,
          customer_id: customer.id,
          order_number: orderNumber,
          status: dto.saveAsDraft ? SalesOrderStatus.DRAFT : SalesOrderStatus.CONFIRMED,
          expected_delivery_date: dto.expectedDeliveryDate ?? null,
          credit_terms_days: effectiveTerms > 0 ? effectiveTerms : null,
          subtotal_paisa: BigInt(totals.subtotalPaisa),
          line_discount_paisa: BigInt(totals.lineDiscountPaisa),
          order_discount_paisa: BigInt(totals.orderDiscountPaisa),
          discount_paisa: BigInt(totals.totalDiscountPaisa),
          vat_paisa: BigInt(totals.vatPaisa),
          total_paisa: BigInt(totals.totalPaisa),
          notes: dto.notes ?? null,
          confirmed_at: dto.saveAsDraft ? null : new Date(),
          created_by: user.sub,
          items: {
            create: pricedLines.map((line, i) => {
              const computed = totals.lines[i];
              const lineDiscount =
                computed.lineDiscountPaisa + computed.allocatedOrderDiscountPaisa;
              return {
                tenant_id: tenantId,
                product_id: line.productId,
                variant_id: line.variantId,
                product_name: line.productName,
                sku: line.sku,
                ordered_quantity: new Prisma.Decimal(line.quantity),
                reserved_quantity: dto.saveAsDraft
                  ? new Prisma.Decimal(0)
                  : new Prisma.Decimal(line.quantity),
                delivered_quantity: new Prisma.Decimal(0),
                invoiced_quantity: new Prisma.Decimal(0),
                unit_price_paisa: BigInt(line.unitPricePaisa),
                unit_cost_paisa: BigInt(line.unitCostPaisa),
                gross_paisa: BigInt(computed.grossPaisa),
                discount_paisa: BigInt(lineDiscount),
                vat_rate_percent: new Prisma.Decimal(line.vatRatePercent),
                vat_paisa: BigInt(computed.vatPaisa),
                total_paisa: BigInt(computed.lineTotalPaisa),
              };
            }),
          },
        },
        include: SALES_ORDER_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: user.sub,
          action: 'SALES_ORDER_CREATED',
          entity_type: 'SalesOrder',
          entity_id: order.id,
          new_values: { orderNumber, status: order.status, totalPaisa: totals.totalPaisa },
        },
      });

      return order;
    });
  }

  async listSalesOrders(tenantId: string, query: SalesOrderQueryInput) {
    const where: Prisma.SalesOrderWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.customerId ? { customer_id: query.customerId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { order_number: { contains: query.search, mode: 'insensitive' } },
              { customer: { name: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, orders] = await Promise.all([
      this.prisma.salesOrder.count({ where }),
      this.prisma.salesOrder.findMany({
        where,
        include: {
          branch: { select: { id: true, name: true, code: true } },
          customer: { select: { id: true, name: true, phone: true } },
          _count: { select: { items: true, challans: true, sales: true } },
        },
        orderBy: [{ created_at: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: orders,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getSalesOrderById(tenantId: string, orderId: string) {
    const order = await this.prisma.salesOrder.findFirst({
      where: { id: orderId, tenant_id: tenantId },
      include: SALES_ORDER_INCLUDE,
    });
    if (!order) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Sales order not found',
      });
    }
    return order;
  }

  async confirmSalesOrder(tenantId: string, user: AuthTokenPayload, orderId: string) {
    return await this.prisma.$transaction(async (tx) => {
      const [lock] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM sales_orders
        WHERE id = ${orderId}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `;
      if (!lock) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Sales order not found',
        });
      }

      const order = await tx.salesOrder.findFirst({
        where: { id: orderId, tenant_id: tenantId },
        include: { items: true },
      });
      if (!order) {
        throw new NotFoundException({ code: ApiErrorCode.NOT_FOUND, message: 'Sales order not found' });
      }
      await this.assertBranchAccess(tenantId, user, order.branch_id);

      if (order.status !== SalesOrderStatus.DRAFT) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Only DRAFT sales orders can be confirmed (current: ${order.status})`,
        });
      }

      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { allow_negative_stock: true },
      });
      const productIds = [...new Set(order.items.map((i) => i.product_id))];
      const products = await tx.product.findMany({
        where: { id: { in: productIds }, tenant_id: tenantId },
        select: { id: true, reorder_level: true },
      });
      const reorderMap = new Map(products.map((p) => [p.id, p.reorder_level]));

      await this.reserveStockInternal(
        tx,
        tenantId,
        order.branch_id,
        order.items.map((item) => ({
          productId: item.product_id,
          quantity: Number(item.ordered_quantity),
          reorderLevel: reorderMap.get(item.product_id) ?? new Prisma.Decimal(0),
        })),
        tenant?.allow_negative_stock ?? false,
      );

      for (const item of order.items) {
        await tx.salesOrderItem.update({
          where: { id: item.id },
          data: { reserved_quantity: item.ordered_quantity },
        });
      }

      const confirmed = await tx.salesOrder.update({
        where: { id: orderId },
        data: { status: SalesOrderStatus.CONFIRMED, confirmed_at: new Date() },
        include: SALES_ORDER_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: user.sub,
          action: 'SALES_ORDER_CONFIRMED',
          entity_type: 'SalesOrder',
          entity_id: orderId,
        },
      });

      return confirmed;
    });
  }

  async cancelSalesOrder(
    tenantId: string,
    user: AuthTokenPayload,
    orderId: string,
    dto: CancelSalesOrderInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      const [lock] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM sales_orders
        WHERE id = ${orderId}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `;
      if (!lock) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Sales order not found',
        });
      }

      const order = await tx.salesOrder.findFirst({
        where: { id: orderId, tenant_id: tenantId },
        include: { items: true },
      });
      if (!order) {
        throw new NotFoundException({ code: ApiErrorCode.NOT_FOUND, message: 'Sales order not found' });
      }
      await this.assertBranchAccess(tenantId, user, order.branch_id);

      if (
        order.status === SalesOrderStatus.DELIVERED ||
        order.status === SalesOrderStatus.CANCELLED
      ) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Cannot cancel sales order in ${order.status} status`,
        });
      }

      const releaseLines = order.items
        .filter((i) => Number(i.reserved_quantity) > 0)
        .map((i) => ({ productId: i.product_id, quantity: Number(i.reserved_quantity) }));

      if (releaseLines.length > 0) {
        await this.releaseStockReservationInternal(tx, tenantId, order.branch_id, releaseLines);
      }

      await tx.salesOrderItem.updateMany({
        where: { sales_order_id: orderId, tenant_id: tenantId },
        data: { reserved_quantity: new Prisma.Decimal(0) },
      });

      const cancelled = await tx.salesOrder.update({
        where: { id: orderId },
        data: {
          status: SalesOrderStatus.CANCELLED,
          cancelled_at: new Date(),
          cancelled_by: user.sub,
          cancel_reason: dto.reason,
        },
        include: SALES_ORDER_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: user.sub,
          action: 'SALES_ORDER_CANCELLED',
          entity_type: 'SalesOrder',
          entity_id: orderId,
          new_values: { reason: dto.reason, releasedProducts: releaseLines.length },
        },
      });

      return cancelled;
    });
  }

  async generateSalesOrderPdf(tenantId: string, orderId: string) {
    const order = await this.getSalesOrderById(tenantId, orderId);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, currency: true },
    });
    if (!tenant) {
      throw new NotFoundException({ code: ApiErrorCode.TENANT_NOT_FOUND, message: 'Tenant not found' });
    }

    const buffer = await this.pdfService.generateSalesOrderPdf({
      tenant,
      branch: order.branch,
      customer: {
        name: order.customer.name,
        phone: order.customer.phone,
        address: order.customer.address,
      },
      order: {
        orderNumber: order.order_number,
        status: order.status,
        createdAt: order.created_at,
        expectedDeliveryDate: order.expected_delivery_date,
        creditTermsDays: order.credit_terms_days,
        subtotalPaisa: Number(order.subtotal_paisa),
        discountPaisa: Number(order.discount_paisa),
        vatPaisa: Number(order.vat_paisa),
        totalPaisa: Number(order.total_paisa),
        notes: order.notes,
      },
      items: order.items.map((item) => ({
        productName: item.product_name,
        sku: item.sku,
        orderedQuantity: Number(item.ordered_quantity),
        deliveredQuantity: Number(item.delivered_quantity),
        invoicedQuantity: Number(item.invoiced_quantity),
        unitPricePaisa: Number(item.unit_price_paisa),
        discountPaisa: Number(item.discount_paisa),
        vatPaisa: Number(item.vat_paisa),
        totalPaisa: Number(item.total_paisa),
      })),
    });

    return { filename: `sales-order-${order.order_number}.pdf`, buffer };
  }

  // ================= 5. DELIVERY CHALLANS =================

  async createDeliveryChallan(
    tenantId: string,
    user: AuthTokenPayload,
    salesOrderId: string,
    dto: CreateDeliveryChallanInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      const [lock] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM sales_orders
        WHERE id = ${salesOrderId}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `;
      if (!lock) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Sales order not found',
        });
      }

      const order = await tx.salesOrder.findFirst({
        where: { id: salesOrderId, tenant_id: tenantId },
        include: { items: true, branch: true, customer: true },
      });
      if (!order) {
        throw new NotFoundException({ code: ApiErrorCode.NOT_FOUND, message: 'Sales order not found' });
      }
      await this.assertBranchAccess(tenantId, user, order.branch_id);

      if (
        order.status === SalesOrderStatus.DRAFT ||
        order.status === SalesOrderStatus.DELIVERED ||
        order.status === SalesOrderStatus.CANCELLED
      ) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Cannot create delivery challan for sales order in ${order.status} status`,
        });
      }

      let allocationPlan;
      try {
        allocationPlan = planDeliveryChallanAllocation(
          order.items.map((item) => ({
            salesOrderItemId: item.id,
            orderedQuantity: Number(item.ordered_quantity),
            deliveredQuantity: Number(item.delivered_quantity),
            reservedQuantity: Number(item.reserved_quantity),
          })),
          dto.items,
        );
      } catch (err) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: err instanceof Error ? err.message : 'Invalid delivery allocation',
        });
      }

      const orderItemMap = new Map(order.items.map((i) => [i.id, i]));
      const challanNumber = await this.allocateB2bDocumentNumber(
        tx,
        tenantId,
        order.branch_id,
        order.branch.code,
        B2bDocumentType.DELIVERY_CHALLAN,
      );

      const challan = await tx.deliveryChallan.create({
        data: {
          tenant_id: tenantId,
          branch_id: order.branch_id,
          customer_id: order.customer_id,
          sales_order_id: order.id,
          challan_number: challanNumber,
          status: DeliveryChallanStatus.DISPATCHED,
          delivery_address: dto.deliveryAddress ?? order.customer.address ?? null,
          driver_name: dto.driverName ?? null,
          vehicle_number: dto.vehicleNumber ?? null,
          notes: dto.notes ?? null,
          created_by: user.sub,
          items: {
            create: allocationPlan.lines.map((line) => {
              const orderItem = orderItemMap.get(line.salesOrderItemId)!;
              return {
                tenant_id: tenantId,
                sales_order_item_id: orderItem.id,
                product_id: orderItem.product_id,
                variant_id: orderItem.variant_id,
                product_name: orderItem.product_name,
                sku: orderItem.sku,
                quantity: new Prisma.Decimal(line.deliverQuantity),
                invoiced_quantity: new Prisma.Decimal(0),
              };
            }),
          },
        },
      });

      // Release reserved stock and deduct physical stock in deterministic product order
      const releaseByProduct = new Map<string, number>();
      const deductLines: Array<{
        productId: string;
        deliverQuantity: number;
        unitCostPaisa: number;
      }> = [];

      for (const line of allocationPlan.lines) {
        const orderItem = orderItemMap.get(line.salesOrderItemId)!;
        if (line.reservationReleasedQuantity > 0) {
          releaseByProduct.set(
            orderItem.product_id,
            (releaseByProduct.get(orderItem.product_id) ?? 0) + line.reservationReleasedQuantity,
          );
        }
        deductLines.push({
          productId: orderItem.product_id,
          deliverQuantity: line.deliverQuantity,
          unitCostPaisa: Number(orderItem.unit_cost_paisa),
        });

        await tx.salesOrderItem.update({
          where: { id: orderItem.id },
          data: {
            delivered_quantity: new Prisma.Decimal(line.newDeliveredQuantity),
            reserved_quantity: new Prisma.Decimal(line.newReservedQuantity),
          },
        });
      }

      if (releaseByProduct.size > 0) {
        await this.releaseStockReservationInternal(
          tx,
          tenantId,
          order.branch_id,
          [...releaseByProduct.entries()].map(([productId, quantity]) => ({ productId, quantity })),
        );
      }

      // Deduct physical stock sequentially in ascending product_id order
      deductLines.sort((a, b) => a.productId.localeCompare(b.productId));
      for (const dl of deductLines) {
        await this.inventoryService.recordMovementInternal(tx, {
          tenantId,
          branchId: order.branch_id,
          productId: dl.productId,
          type: StockMovementType.SALE,
          quantity: -dl.deliverQuantity,
          unitCostPaisa: dl.unitCostPaisa,
          referenceType: 'DELIVERY_CHALLAN',
          referenceId: challan.id,
          notes: `Delivery Challan ${challanNumber} for ${order.order_number}`,
          userId: user.sub,
        });
      }

      await tx.salesOrder.update({
        where: { id: order.id },
        data: {
          status: allocationPlan.orderCompleted
            ? SalesOrderStatus.DELIVERED
            : SalesOrderStatus.PARTIALLY_DELIVERED,
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: user.sub,
          action: 'DELIVERY_CHALLAN_CREATED',
          entity_type: 'DeliveryChallan',
          entity_id: challan.id,
          new_values: {
            challanNumber,
            salesOrderId: order.id,
            orderCompleted: allocationPlan.orderCompleted,
          },
        },
      });

      return await tx.deliveryChallan.findUnique({
        where: { id: challan.id },
        include: CHALLAN_INCLUDE,
      });
    });
  }

  async listDeliveryChallans(tenantId: string, query: DeliveryChallanQueryInput) {
    const where: Prisma.DeliveryChallanWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.customerId ? { customer_id: query.customerId } : {}),
      ...(query.salesOrderId ? { sales_order_id: query.salesOrderId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { challan_number: { contains: query.search, mode: 'insensitive' } },
              { customer: { name: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, challans] = await Promise.all([
      this.prisma.deliveryChallan.count({ where }),
      this.prisma.deliveryChallan.findMany({
        where,
        include: {
          branch: { select: { id: true, name: true, code: true } },
          customer: { select: { id: true, name: true, phone: true } },
          sales_order: { select: { id: true, order_number: true, status: true } },
          items: true,
        },
        orderBy: [{ dispatched_at: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: challans,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getDeliveryChallanById(tenantId: string, challanId: string) {
    const challan = await this.prisma.deliveryChallan.findFirst({
      where: { id: challanId, tenant_id: tenantId },
      include: CHALLAN_INCLUDE,
    });
    if (!challan) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Delivery challan not found',
      });
    }
    return challan;
  }

  async generateDeliveryChallanPdf(tenantId: string, challanId: string) {
    const challan = await this.getDeliveryChallanById(tenantId, challanId);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, currency: true },
    });
    if (!tenant) {
      throw new NotFoundException({ code: ApiErrorCode.TENANT_NOT_FOUND, message: 'Tenant not found' });
    }

    const buffer = await this.pdfService.generateDeliveryChallanPdf({
      tenant,
      branch: challan.branch,
      customer: {
        name: challan.customer.name,
        phone: challan.customer.phone,
        address: challan.customer.address,
      },
      challan: {
        challanNumber: challan.challan_number,
        orderNumber: challan.sales_order.order_number,
        status: challan.status,
        dispatchedAt: challan.dispatched_at,
        deliveryAddress: challan.delivery_address,
        driverName: challan.driver_name,
        vehicleNumber: challan.vehicle_number,
        notes: challan.notes,
      },
      items: challan.items.map((item) => ({
        productName: item.product_name,
        sku: item.sku,
        quantity: Number(item.quantity),
        invoicedQuantity: Number(item.invoiced_quantity),
      })),
    });

    return { filename: `delivery-challan-${challan.challan_number}.pdf`, buffer };
  }

  // ================= 6. INVOICE FROM DELIVERY CHALLANS =================

  async createInvoiceFromChallans(
    tenantId: string,
    user: AuthTokenPayload,
    dto: CreateInvoiceFromChallansInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      // 1. Expand challanIds into unbilled challan items if explicit items weren't supplied
      let requestedItems: Array<{ deliveryChallanItemId: string; quantity: number }> = [];

      if (dto.items && dto.items.length > 0) {
        const merged = new Map<string, number>();
        for (const item of dto.items) {
          merged.set(
            item.deliveryChallanItemId,
            Number(((merged.get(item.deliveryChallanItemId) ?? 0) + item.quantity).toFixed(3)),
          );
        }
        requestedItems = [...merged.entries()].map(([deliveryChallanItemId, quantity]) => ({
          deliveryChallanItemId,
          quantity,
        }));
      } else if (dto.challanIds && dto.challanIds.length > 0) {
        const challanItems = await tx.deliveryChallanItem.findMany({
          where: {
            tenant_id: tenantId,
            delivery_challan_id: { in: dto.challanIds },
          },
          orderBy: { created_at: 'asc' },
        });
        for (const ci of challanItems) {
          const remaining = Number((Number(ci.quantity) - Number(ci.invoiced_quantity)).toFixed(3));
          if (remaining > 0) {
            requestedItems.push({ deliveryChallanItemId: ci.id, quantity: remaining });
          }
        }
      }

      if (requestedItems.length === 0) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'No unbilled delivery challan quantities available to invoice',
        });
      }

      const itemIds = requestedItems.map((i) => i.deliveryChallanItemId).sort();
      await tx.$queryRaw`
        SELECT id FROM delivery_challan_items
        WHERE tenant_id = ${tenantId}::uuid AND id = ANY(${itemIds}::uuid[])
        ORDER BY id ASC
        FOR UPDATE
      `;

      const challanItems = await tx.deliveryChallanItem.findMany({
        where: { tenant_id: tenantId, id: { in: itemIds } },
        include: {
          delivery_challan: {
            include: {
              branch: { select: { id: true, code: true, name: true } },
              customer: {
                select: {
                  id: true,
                  name: true,
                  credit_terms_days: true,
                  customer_group: { select: { default_credit_terms_days: true } },
                },
              },
              sales_order: { select: { id: true, order_number: true, credit_terms_days: true } },
            },
          },
          sales_order_item: true,
        },
      });

      if (challanItems.length !== itemIds.length) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'One or more delivery challan items not found',
        });
      }

      const firstChallan = challanItems[0].delivery_challan;
      await this.assertBranchAccess(tenantId, user, firstChallan.branch_id);

      for (const ci of challanItems) {
        if (ci.delivery_challan.status === DeliveryChallanStatus.CANCELLED) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: `Challan ${ci.delivery_challan.challan_number} is cancelled`,
          });
        }
        if (
          ci.delivery_challan.branch_id !== firstChallan.branch_id ||
          ci.delivery_challan.customer_id !== firstChallan.customer_id
        ) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: 'All invoiced challan items must belong to the same branch and customer',
          });
        }
      }

      const distinctOrderIds = [
        ...new Set(challanItems.map((ci) => ci.delivery_challan.sales_order_id)),
      ];
      const linkedSalesOrderId = distinctOrderIds.length === 1 ? distinctOrderIds[0] : null;

      const challanItemMap = new Map(challanItems.map((ci) => [ci.id, ci]));

      // Compute prior invoiced discount per sales_order_item so cumulative discount never drifts
      const orderItemIds = [...new Set(challanItems.map((ci) => ci.sales_order_item_id))];
      const existingBillings = await tx.deliveryChallanItem.findMany({
        where: {
          tenant_id: tenantId,
          sales_order_item_id: { in: orderItemIds },
        },
        select: { sales_order_item_id: true, invoiced_quantity: true },
      });
      const invoicedQtyByOrderItem = new Map<string, number>();
      for (const eb of existingBillings) {
        invoicedQtyByOrderItem.set(
          eb.sales_order_item_id,
          (invoicedQtyByOrderItem.get(eb.sales_order_item_id) ?? 0) + Number(eb.invoiced_quantity),
        );
      }

      let billingSummary;
      try {
        billingSummary = calculateChallanInvoiceBilling(
          requestedItems.map((req) => {
            const ci = challanItemMap.get(req.deliveryChallanItemId)!;
            const orderItem = ci.sales_order_item;
            const orderedQty = Number(orderItem.ordered_quantity);
            const totalOrderItemDiscount = Number(orderItem.discount_paisa);
            const priorInvoicedQty = invoicedQtyByOrderItem.get(orderItem.id) ?? 0;
            const priorDiscount =
              orderedQty > 0
                ? Math.round((totalOrderItemDiscount * priorInvoicedQty) / orderedQty)
                : 0;

            return {
              deliveryChallanItemId: ci.id,
              deliveredQuantity: Number(ci.quantity),
              alreadyInvoicedQuantity: Number(ci.invoiced_quantity),
              requestedBillingQuantity: req.quantity,
              unitPricePaisa: Number(orderItem.unit_price_paisa),
              orderLineOrderedQuantity: orderedQty,
              orderLineTotalDiscountPaisa: totalOrderItemDiscount,
              alreadyInvoicedOrderDiscountPaisa: priorDiscount,
              vatRatePercent: Number(orderItem.vat_rate_percent),
            };
          }),
        );
      } catch (err) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: err instanceof Error ? err.message : 'Invalid challan invoice quantities',
        });
      }

      const payments =
        dto.payments && dto.payments.length > 0
          ? dto.payments
          : [{ method: SalePaymentMethod.DUE, amountPaisa: billingSummary.totalPaisa }];

      const paymentCheck = validateSalePaymentSum(billingSummary.totalPaisa, payments);
      if (!paymentCheck.valid) {
        throw new BadRequestException({
          code: ApiErrorCode.INVALID_PAYMENT_SUM,
          message: `Payment sum (${paymentCheck.sumPaisa}) must equal invoice total (${billingSummary.totalPaisa})`,
        });
      }

      const effectiveCreditTermsDays =
        dto.creditTermsDays ??
        firstChallan.sales_order.credit_terms_days ??
        firstChallan.customer.credit_terms_days ??
        firstChallan.customer.customer_group?.default_credit_terms_days ??
        0;

      const invoiceDate = new Date();
      const dueDate =
        effectiveCreditTermsDays > 0
          ? calculateCreditTermsDueDate(invoiceDate, effectiveCreditTermsDays)
          : null;

      const invoiceNumber = await this.allocateBranchInvoiceNumber(
        tx,
        tenantId,
        firstChallan.branch_id,
        firstChallan.branch.code,
      );

      const sale = await tx.sale.create({
        data: {
          tenant_id: tenantId,
          branch_id: firstChallan.branch_id,
          customer_id: firstChallan.customer_id,
          cashier_id: user.sub,
          sales_order_id: linkedSalesOrderId,
          is_b2b: true,
          credit_terms_days: effectiveCreditTermsDays > 0 ? effectiveCreditTermsDays : null,
          due_date: dueDate,
          invoice_number: invoiceNumber,
          status: SaleStatus.COMPLETED,
          subtotal_paisa: BigInt(billingSummary.subtotalPaisa),
          line_discount_paisa: BigInt(billingSummary.discountPaisa),
          order_discount_paisa: 0n,
          discount_paisa: BigInt(billingSummary.discountPaisa),
          vat_paisa: BigInt(billingSummary.vatPaisa),
          total_paisa: BigInt(billingSummary.totalPaisa),
          paid_paisa: BigInt(paymentCheck.paidNonDuePaisa),
          due_paisa: BigInt(paymentCheck.duePaisa),
          change_paisa: 0n,
          notes:
            dto.notes ??
            `B2B Invoice from Challans (${[...new Set(challanItems.map((c) => c.delivery_challan.challan_number))].join(', ')})`,
        },
      });

      const affectedChallanIds = new Set<string>();
      for (const line of billingSummary.lines) {
        const ci = challanItemMap.get(line.deliveryChallanItemId)!;
        const orderItem = ci.sales_order_item;
        affectedChallanIds.add(ci.delivery_challan_id);

        await tx.saleItem.create({
          data: {
            tenant_id: tenantId,
            sale_id: sale.id,
            product_id: ci.product_id,
            variant_id: ci.variant_id,
            product_name: ci.product_name,
            sku: ci.sku,
            quantity: new Prisma.Decimal(line.quantity),
            unit_price_paisa: BigInt(line.unitPricePaisa),
            unit_cost_paisa: orderItem.unit_cost_paisa,
            gross_paisa: BigInt(line.grossPaisa),
            discount_paisa: BigInt(line.discountPaisa),
            vat_rate_percent: new Prisma.Decimal(line.vatRatePercent),
            vat_paisa: BigInt(line.vatPaisa),
            total_paisa: BigInt(line.lineTotalPaisa),
          },
        });

        await tx.deliveryChallanBilling.create({
          data: {
            tenant_id: tenantId,
            sale_id: sale.id,
            delivery_challan_id: ci.delivery_challan_id,
            delivery_challan_item_id: ci.id,
            quantity: new Prisma.Decimal(line.quantity),
          },
        });

        await tx.deliveryChallanItem.update({
          where: { id: ci.id },
          data: { invoiced_quantity: new Prisma.Decimal(line.newChallanItemInvoicedQuantity) },
        });

        await tx.salesOrderItem.update({
          where: { id: orderItem.id },
          data: {
            invoiced_quantity: {
              increment: new Prisma.Decimal(line.quantity),
            },
          },
        });
      }

      for (const challanId of affectedChallanIds) {
        const items = await tx.deliveryChallanItem.findMany({
          where: { delivery_challan_id: challanId, tenant_id: tenantId },
        });
        const allInvoiced = items.every(
          (item) => Number(item.invoiced_quantity) >= Number(item.quantity) - 0.0005,
        );
        await tx.deliveryChallan.update({
          where: { id: challanId },
          data: {
            status: allInvoiced
              ? DeliveryChallanStatus.INVOICED
              : DeliveryChallanStatus.PARTIALLY_INVOICED,
          },
        });
      }

      for (const p of payments) {
        if (p.amountPaisa === 0 && billingSummary.totalPaisa > 0) continue;
        await tx.salePayment.create({
          data: {
            tenant_id: tenantId,
            sale_id: sale.id,
            method: p.method,
            amount_paisa: BigInt(p.amountPaisa),
            reference_number: p.referenceNumber ?? null,
          },
        });

        if (p.method !== SalePaymentMethod.DUE && p.amountPaisa > 0 && this.accountsService) {
          await this.accountsService.recordByPaymentMethodInternal(tx, {
            tenantId,
            branchId: firstChallan.branch_id,
            paymentMethod: p.method,
            type: AccountTransactionType.SALE_RECEIPT,
            direction: AccountTransactionDirection.INFLOW,
            amountPaisa: p.amountPaisa,
            referenceType: 'SALE',
            referenceId: sale.id,
            notes: `B2B Invoice ${invoiceNumber}`,
            userId: user.sub,
          });
        }
      }

      if (paymentCheck.duePaisa > 0) {
        await this.customersService.appendLedgerEntryInternal(tx, {
          tenantId,
          customerId: firstChallan.customer_id,
          branchId: firstChallan.branch_id,
          type: CustomerLedgerEntryType.SALE_DUE,
          amountPaisa: paymentCheck.duePaisa,
          referenceType: 'SALE',
          referenceId: sale.id,
          dueDate,
          notes: `B2B Invoice ${invoiceNumber}${effectiveCreditTermsDays > 0 ? ` (Net ${effectiveCreditTermsDays})` : ''}`,
          userId: user.sub,
        });
      }

      if (this.accountingService) {
        const b2bCogsPaisa = billingSummary.lines.reduce((sum, line) => {
          const ci = challanItemMap.get(line.deliveryChallanItemId)!;
          return sum + Math.round(line.quantity * Number(ci.sales_order_item.unit_cost_paisa));
        }, 0);
        await this.accountingService.autoPostSaleInternal(tx, {
          tenantId,
          branchId: firstChallan.branch_id,
          saleId: sale.id,
          invoiceNumber,
          saleDate: new Date(),
          totalPaisa: billingSummary.totalPaisa,
          vatPaisa: billingSummary.vatPaisa,
          duePaisa: paymentCheck.duePaisa,
          cogsPaisa: b2bCogsPaisa,
          payments: payments.map((p) => ({ method: p.method, amountPaisa: p.amountPaisa })),
          userId: user.sub,
          isB2b: true,
        });
      }

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: user.sub,
          action: 'B2B_CHALLAN_INVOICED',
          entity_type: 'Sale',
          entity_id: sale.id,
          new_values: {
            invoiceNumber,
            totalPaisa: billingSummary.totalPaisa,
            duePaisa: paymentCheck.duePaisa,
            creditTermsDays: effectiveCreditTermsDays,
            challanIds: [...affectedChallanIds],
          },
        },
      });

      return await tx.sale.findUnique({
        where: { id: sale.id },
        include: {
          branch: { select: { id: true, name: true, code: true } },
          customer: { select: { id: true, name: true, phone: true, current_due_paisa: true } },
          items: { orderBy: { created_at: 'asc' } },
          payments: { orderBy: { created_at: 'asc' } },
          challan_billings: true,
        },
      });
    });
  }

  // ================= INTERNAL HELPERS =================

  private async validatePriceListItemsInput(
    tenantId: string,
    items: Array<{ productId: string; variantId?: string | null }>,
  ) {
    if (items.length === 0) return;

    const productIds = [...new Set(items.map((i) => i.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, tenant_id: tenantId },
      select: { id: true },
    });
    if (products.length !== productIds.length) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'One or more products not found for this tenant',
      });
    }

    const variantIds = [
      ...new Set(items.map((i) => i.variantId).filter((v): v is string => Boolean(v))),
    ];
    if (variantIds.length > 0) {
      const variants = await this.prisma.productVariant.findMany({
        where: { id: { in: variantIds }, tenant_id: tenantId },
        select: { id: true, product_id: true },
      });
      const variantMap = new Map(variants.map((v) => [v.id, v.product_id]));
      for (const item of items) {
        if (item.variantId && variantMap.get(item.variantId) !== item.productId) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: 'Product variant not found or does not belong to product',
          });
        }
      }
    }
  }

  private async loadHeaderEntities(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    customerId: string,
  ) {
    const [tenant, branch, customer] = await Promise.all([
      tx.tenant.findUnique({
        where: { id: tenantId },
        select: { id: true, allow_negative_stock: true, vat_rate_percent: true },
      }),
      tx.branch.findFirst({
        where: { id: branchId, tenant_id: tenantId },
        select: { id: true, code: true, name: true },
      }),
      tx.customer.findFirst({
        where: { id: customerId, tenant_id: tenantId, is_active: true },
        select: {
          id: true,
          name: true,
          customer_group_id: true,
          credit_terms_days: true,
          customer_group: { select: { default_credit_terms_days: true } },
        },
      }),
    ]);

    if (!tenant) {
      throw new NotFoundException({ code: ApiErrorCode.TENANT_NOT_FOUND, message: 'Tenant not found' });
    }
    if (!branch) {
      throw new NotFoundException({ code: ApiErrorCode.NOT_FOUND, message: 'Branch not found' });
    }
    if (!customer) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Active customer not found for this tenant',
      });
    }

    return { tenant, branch, customer };
  }

  private async loadActivePriceListsForProducts(
    db: Prisma.TransactionClient | PrismaService,
    tenantId: string,
    productIds: string[],
    customerGroupId: string | null,
  ): Promise<TieredPriceListInput[]> {
    const rawLists = await db.priceList.findMany({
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
          select: {
            product_id: true,
            variant_id: true,
            min_qty: true,
            unit_price_paisa: true,
          },
        },
      },
    });

    return rawLists.map((pl) => ({
      id: pl.id,
      name: pl.name,
      customerGroupId: pl.customer_group_id,
      priority: pl.priority,
      isActive: pl.is_active,
      validFrom: pl.valid_from,
      validTo: pl.valid_to,
      items: pl.items.map((item) => ({
        productId: item.product_id,
        variantId: item.variant_id,
        minQty: Number(item.min_qty),
        unitPricePaisa: Number(item.unit_price_paisa),
      })),
    }));
  }

  private async priceB2bLines(
    tx: Prisma.TransactionClient,
    tenantId: string,
    tenantVatPercent: number,
    customerGroupId: string | null,
    items: B2bLineItemInput[],
  ) {
    const productIds = [...new Set(items.map((i) => i.productId))];
    const products = await tx.product.findMany({
      where: { id: { in: productIds }, tenant_id: tenantId, is_active: true },
      select: {
        id: true,
        name: true,
        sku: true,
        cost_price: true,
        selling_price: true,
        vat_rate_percent: true,
        reorder_level: true,
      },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));
    if (productMap.size !== productIds.length) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'One or more products not found or inactive for this tenant',
      });
    }

    const variantIds = [
      ...new Set(items.map((i) => i.variantId).filter((v): v is string => Boolean(v))),
    ];
    const variants =
      variantIds.length > 0
        ? await tx.productVariant.findMany({
            where: { id: { in: variantIds }, tenant_id: tenantId, is_active: true },
            select: {
              id: true,
              product_id: true,
              name: true,
              sku: true,
              cost_price: true,
              selling_price: true,
            },
          })
        : [];
    const variantMap = new Map(variants.map((v) => [v.id, v]));

    const priceLists = await this.loadActivePriceListsForProducts(
      tx,
      tenantId,
      productIds,
      customerGroupId,
    );
    const now = new Date();

    return items.map((item) => {
      const product = productMap.get(item.productId)!;
      const variant = item.variantId ? variantMap.get(item.variantId) : undefined;
      if (item.variantId && (!variant || variant.product_id !== product.id)) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Product variant not found or does not belong to product',
        });
      }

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

      const unitPricePaisa = item.unitPricePaisa ?? resolved.unitPricePaisa;
      const unitCostPaisa = Number(variant?.cost_price ?? product.cost_price);
      const productVat = Number(product.vat_rate_percent);
      const vatRatePercent = productVat > 0 ? productVat : tenantVatPercent;

      return {
        productId: product.id,
        variantId: variant?.id ?? null,
        productName: variant ? `${product.name} (${variant.name})` : product.name,
        sku: variant?.sku ?? product.sku,
        reorderLevel: product.reorder_level,
        quantity: item.quantity,
        unitPricePaisa,
        unitCostPaisa,
        vatRatePercent,
        inputDiscountPaisa: item.discountPaisa,
        inputDiscountPercent: item.discountPercent,
      };
    });
  }

  private async reserveStockInternal(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    lines: Array<{ productId: string; quantity: number; reorderLevel: Prisma.Decimal }>,
    allowNegativeStock: boolean,
  ) {
    const qtyByProduct = new Map<string, { qty: number; reorderLevel: Prisma.Decimal }>();
    for (const line of lines) {
      const existing = qtyByProduct.get(line.productId);
      qtyByProduct.set(line.productId, {
        qty: (existing?.qty ?? 0) + line.quantity,
        reorderLevel: line.reorderLevel,
      });
    }

    const sortedProductIds = [...qtyByProduct.keys()].sort();
    for (const productId of sortedProductIds) {
      const info = qtyByProduct.get(productId)!;
      await tx.$executeRaw`
        INSERT INTO stock_levels (id, tenant_id, branch_id, product_id, current_quantity, reserved_quantity, reorder_point, updated_at)
        VALUES (gen_random_uuid(), ${tenantId}::uuid, ${branchId}::uuid, ${productId}::uuid, 0, 0, ${info.reorderLevel}, NOW())
        ON CONFLICT (tenant_id, branch_id, product_id) DO NOTHING
      `;
    }

    const lockedRows = await tx.$queryRaw<
      Array<{ id: string; product_id: string; current_quantity: string; reserved_quantity: string }>
    >`
      SELECT id, product_id, current_quantity, reserved_quantity
      FROM stock_levels
      WHERE tenant_id = ${tenantId}::uuid
        AND branch_id = ${branchId}::uuid
        AND product_id = ANY(${sortedProductIds}::uuid[])
      ORDER BY product_id ASC
      FOR UPDATE
    `;

    const levelByProduct = new Map(lockedRows.map((r) => [r.product_id, r]));

    for (const productId of sortedProductIds) {
      const row = levelByProduct.get(productId)!;
      const current = Number(row.current_quantity);
      const reserved = Number(row.reserved_quantity);
      const available = current - reserved;
      const requested = qtyByProduct.get(productId)!.qty;

      if (!allowNegativeStock && available - requested < 0) {
        throw new BadRequestException({
          code: ApiErrorCode.INSUFFICIENT_STOCK,
          message: `Insufficient available stock to reserve for product ${productId}. Available: ${available}, Requested: ${requested}`,
          details: { productId, available, current, reserved, requested },
        });
      }

      await tx.stockLevel.update({
        where: { id: row.id },
        data: { reserved_quantity: new Prisma.Decimal(Number((reserved + requested).toFixed(3))) },
      });
    }
  }

  private async releaseStockReservationInternal(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    lines: Array<{ productId: string; quantity: number }>,
  ) {
    const qtyByProduct = new Map<string, number>();
    for (const line of lines) {
      qtyByProduct.set(line.productId, (qtyByProduct.get(line.productId) ?? 0) + line.quantity);
    }

    const sortedProductIds = [...qtyByProduct.keys()].sort();
    const lockedRows = await tx.$queryRaw<
      Array<{ id: string; product_id: string; reserved_quantity: string }>
    >`
      SELECT id, product_id, reserved_quantity
      FROM stock_levels
      WHERE tenant_id = ${tenantId}::uuid
        AND branch_id = ${branchId}::uuid
        AND product_id = ANY(${sortedProductIds}::uuid[])
      ORDER BY product_id ASC
      FOR UPDATE
    `;

    for (const row of lockedRows) {
      const releaseQty = qtyByProduct.get(row.product_id) ?? 0;
      const currentReserved = Number(row.reserved_quantity);
      const nextReserved = Math.max(0, Number((currentReserved - releaseQty).toFixed(3)));
      await tx.stockLevel.update({
        where: { id: row.id },
        data: { reserved_quantity: new Prisma.Decimal(nextReserved) },
      });
    }
  }

  private async allocateB2bDocumentNumber(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    branchCode: string,
    docType: B2bDocumentType,
  ): Promise<string> {
    await tx.$executeRaw`
      INSERT INTO b2b_document_counters (id, tenant_id, branch_id, doc_type, last_number, updated_at)
      VALUES (gen_random_uuid(), ${tenantId}::uuid, ${branchId}::uuid, ${docType}::"B2bDocumentType", 0, NOW())
      ON CONFLICT (tenant_id, branch_id, doc_type) DO NOTHING
    `;

    const [counter] = await tx.$queryRaw<Array<{ id: string; last_number: number }>>`
      SELECT id, last_number
      FROM b2b_document_counters
      WHERE tenant_id = ${tenantId}::uuid
        AND branch_id = ${branchId}::uuid
        AND doc_type = ${docType}::"B2bDocumentType"
      FOR UPDATE
    `;

    const nextNumber = Number(counter.last_number) + 1;
    await tx.b2bDocumentCounter.update({
      where: { id: counter.id },
      data: { last_number: nextNumber },
    });

    const prefixMap: Record<B2bDocumentType, string> = {
      [B2bDocumentType.QUOTATION]: 'QT',
      [B2bDocumentType.SALES_ORDER]: 'SO',
      [B2bDocumentType.DELIVERY_CHALLAN]: 'DC',
    };
    const padded = String(nextNumber).padStart(6, '0');
    return `${prefixMap[docType]}-${branchCode.toUpperCase()}-${padded}`;
  }

  private async allocateBranchInvoiceNumber(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    branchCode: string,
  ): Promise<string> {
    await tx.$executeRaw`
      INSERT INTO invoice_counters (id, tenant_id, branch_id, last_number, updated_at)
      VALUES (gen_random_uuid(), ${tenantId}::uuid, ${branchId}::uuid, 0, NOW())
      ON CONFLICT (tenant_id, branch_id) DO NOTHING
    `;

    const [counter] = await tx.$queryRaw<Array<{ id: string; last_number: number }>>`
      SELECT id, last_number
      FROM invoice_counters
      WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid
      FOR UPDATE
    `;

    const nextNumber = Number(counter.last_number) + 1;
    await tx.invoiceCounter.update({
      where: { id: counter.id },
      data: { last_number: nextNumber },
    });

    return formatBranchInvoiceNumber(branchCode, nextNumber);
  }

  private async assertBranchAccess(tenantId: string, user: AuthTokenPayload, branchId: string) {
    if (user.role === Role.OWNER || user.role === Role.MANAGER) {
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
      return;
    }

    const assignment = await this.prisma.userBranch.findFirst({
      where: { tenant_id: tenantId, user_id: user.sub, branch_id: branchId },
    });
    if (!assignment) {
      throw new ForbiddenException({
        code: ApiErrorCode.BRANCH_ACCESS_DENIED,
        message: 'You do not have access to this branch',
      });
    }
  }
}
