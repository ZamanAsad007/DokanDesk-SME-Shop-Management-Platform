import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import {
  AccountTransactionDirection,
  AccountTransactionType,
  CustomerLedgerEntryType,
  OnlineOrderSource,
  OnlineOrderStatus,
  Prisma,
  SalePaymentMethod,
  SaleStatus,
  StockMovementType,
  TenantStatus,
} from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { AccountsService } from '../accounts/accounts.service.js';
import { AccountingService } from '../accounting/accounting.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { WebhooksService } from '../integrations/webhooks.service.js';
import { resolvePublicWebBaseUrl } from '../common/security/public-link-token.js';
import {
  ApiErrorCode,
  MessagingPurpose,
  WebhookEvent,
  calculateOnlineOrderTotals,
  formatBranchInvoiceNumber,
  isHoneypotTriggered,
  maskPhoneNumber,
  validateSalePaymentSum,
  type PublicApiCreateOrderInput,
  type SendOrderUpdateMessageInput,
} from '@dokandesk/shared';
import type {
  CancelOnlineOrderInput,
  ConvertOnlineOrderToInvoiceInput,
  CreateOnlineOrderInput,
  OnlineOrderItemInput,
  OnlineOrderQueryInput,
  PublicCatalogQueryInput,
  SubmitPublicOrderInput,
  UpdateOnlineOrderInput,
} from './dto/commerce.dto.js';
import { allocateCommerceNumber } from './commerce-counter.helper.js';

const ONLINE_ORDER_INCLUDE = {
  branch: { select: { id: true, name: true, code: true, address: true, phone: true } },
  customer: { select: { id: true, name: true, phone: true, email: true, current_due_paisa: true } },
  sale: {
    select: {
      id: true,
      invoice_number: true,
      status: true,
      total_paisa: true,
      paid_paisa: true,
      due_paisa: true,
      created_at: true,
    },
  },
  items: { orderBy: { created_at: 'asc' as const } },
  shipments: {
    select: {
      id: true,
      shipment_number: true,
      provider_code: true,
      tracking_code: true,
      status: true,
      cod_status: true,
      cod_expected_paisa: true,
      cod_collected_paisa: true,
      cod_remitted_paisa: true,
      dispute_status: true,
      created_at: true,
    },
    orderBy: { created_at: 'desc' as const },
  },
} satisfies Prisma.OnlineOrderInclude;

@Injectable()
export class OnlineOrdersService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(InventoryService) private readonly inventoryService: InventoryService,
    @Inject(CustomersService) private readonly customersService: CustomersService,
    @Optional() @Inject(AccountsService) private readonly accountsService?: AccountsService,
    @Optional() @Inject(AccountingService) private readonly accountingService?: AccountingService,
    @Optional() @Inject(NotificationsService) private readonly notificationsService?: NotificationsService,
    @Optional() @Inject(WebhooksService) private readonly webhooksService?: WebhooksService,
  ) {}

  // ================= PUBLIC CATALOG & ORDER SUBMISSION =================

  async getPublicCatalogBySlug(slug: string, query: PublicCatalogQueryInput) {
    const tenant = await this.prisma.tenant.findFirst({
      where: { slug, status: TenantStatus.ACTIVE },
      select: {
        id: true,
        name: true,
        slug: true,
        currency: true,
        vat_rate_percent: true,
        branches: {
          select: { id: true, name: true, code: true, is_main: true, address: true },
          orderBy: [{ is_main: 'desc' }, { name: 'asc' }],
        },
      },
    });

    if (!tenant) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Public shop catalog not found',
      });
    }

    const where: Prisma.ProductWhereInput = {
      tenant_id: tenant.id,
      is_active: true,
      ...(query.categoryId ? { category_id: query.categoryId } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { sku: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, products, categories] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        select: {
          id: true,
          name: true,
          description: true,
          sku: true,
          selling_price: true,
          mrp: true,
          vat_rate_percent: true,
          image_url: true,
          is_bundle: true,
          category: { select: { id: true, name: true } },
          brand: { select: { id: true, name: true } },
          unit: { select: { id: true, name: true, code: true } },
          variants: {
            where: { is_active: true },
            select: {
              id: true,
              name: true,
              sku: true,
              selling_price: true,
              attributes: true,
            },
            orderBy: { name: 'asc' },
          },
          stock_levels: {
            select: { branch_id: true, current_quantity: true },
          },
        },
        orderBy: { name: 'asc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.category.findMany({
        where: { tenant_id: tenant.id },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
    ]);

    return {
      shop: {
        name: tenant.name,
        slug: tenant.slug,
        currency: tenant.currency,
        vatRatePercent: Number(tenant.vat_rate_percent),
        branches: tenant.branches.map((b) => ({
          id: b.id,
          name: b.name,
          code: b.code,
          isMain: b.is_main,
          address: b.address,
        })),
      },
      categories,
      items: products.map((p) => {
        const totalAvailable = p.stock_levels.reduce(
          (sum, sl) => sum + Math.max(0, Number(sl.current_quantity)),
          0,
        );
        return {
          id: p.id,
          name: p.name,
          description: p.description,
          sku: p.sku,
          sellingPricePaisa: Number(p.selling_price),
          mrpPaisa: p.mrp !== null ? Number(p.mrp) : null,
          vatRatePercent:
            Number(p.vat_rate_percent) > 0
              ? Number(p.vat_rate_percent)
              : Number(tenant.vat_rate_percent),
          imageUrl: p.image_url,
          isBundle: p.is_bundle,
          availableQty: totalAvailable,
          inStock: totalAvailable > 0,
          category: p.category,
          brand: p.brand,
          unit: {
            id: p.unit.id,
            name: p.unit.name,
            code: p.unit.code,
          },
          variants: p.variants.map((v) => ({
            id: v.id,
            name: v.name,
            sku: v.sku,
            sellingPricePaisa:
              v.selling_price !== null ? Number(v.selling_price) : Number(p.selling_price),
            attributes: v.attributes,
          })),
        };
      }),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async submitPublicOrder(slug: string, dto: SubmitPublicOrderInput) {
    if (isHoneypotTriggered(dto.website, dto.honeypot)) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Order submission could not be verified. Please refresh and try again.',
      });
    }

    const tenant = await this.prisma.tenant.findFirst({
      where: { slug, status: TenantStatus.ACTIVE },
      select: {
        id: true,
        name: true,
        slug: true,
        currency: true,
        vat_rate_percent: true,
        branches: {
          select: { id: true, name: true, code: true, is_main: true },
          orderBy: [{ is_main: 'desc' }, { created_at: 'asc' }],
        },
      },
    });

    if (!tenant || tenant.branches.length === 0) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Public shop not found',
      });
    }

    const selectedBranch = dto.branchId
      ? tenant.branches.find((b) => b.id === dto.branchId)
      : tenant.branches[0];

    if (!selectedBranch) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Selected branch not found for this shop',
      });
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const pricedItems = await this.priceOrderItems(
        tx,
        tenant.id,
        Number(tenant.vat_rate_percent),
        dto.items.map((i) => ({
          productId: i.productId,
          variantId: i.variantId ?? null,
          quantity: i.quantity,
          discountPaisa: 0,
        })),
      );

      const totals = calculateOnlineOrderTotals({
        lines: pricedItems.map((item) => ({
          quantity: item.quantity,
          unitPricePaisa: item.unitPricePaisa,
          discountPaisa: 0,
          vatRatePercent: item.vatRatePercent,
        })),
        orderDiscountPaisa: 0,
        deliveryChargePaisa: 0,
      });

      const orderNumber = await allocateCommerceNumber(tx, tenant.id, 'ONLINE_ORDER', 'ONL');
      const publicToken = randomBytes(24).toString('hex');

      const order = await tx.onlineOrder.create({
        data: {
          tenant_id: tenant.id,
          branch_id: selectedBranch.id,
          order_number: orderNumber,
          public_token: publicToken,
          source: OnlineOrderSource.PUBLIC_CATALOG,
          status: OnlineOrderStatus.PENDING,
          customer_name: dto.customerName,
          customer_phone: dto.customerPhone,
          customer_email: dto.customerEmail ?? null,
          delivery_address: dto.deliveryAddress,
          delivery_area: dto.deliveryArea ?? null,
          notes: dto.notes ?? null,
          is_cod: true,
          subtotal_paisa: BigInt(totals.subtotalPaisa),
          discount_paisa: BigInt(totals.totalDiscountPaisa),
          delivery_charge_paisa: BigInt(totals.deliveryChargePaisa),
          vat_paisa: BigInt(totals.vatPaisa),
          total_paisa: BigInt(totals.totalPaisa),
          items: {
            create: pricedItems.map((item, idx) => ({
              tenant_id: tenant.id,
              product_id: item.productId,
              variant_id: item.variantId,
              product_name: item.productName,
              sku: item.sku,
              quantity: new Prisma.Decimal(item.quantity),
              unit_price_paisa: BigInt(item.unitPricePaisa),
              discount_paisa: BigInt(totals.lines[idx].discountPaisa),
              vat_rate_percent: new Prisma.Decimal(item.vatRatePercent),
              vat_paisa: BigInt(totals.lines[idx].vatPaisa),
              total_paisa: BigInt(totals.lines[idx].lineTotalPaisa),
            })),
          },
        },
        include: {
          items: { orderBy: { created_at: 'asc' } },
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenant.id,
          action: 'PUBLIC_ONLINE_ORDER_SUBMITTED',
          entity_type: 'OnlineOrder',
          entity_id: order.id,
          new_values: {
            orderNumber: order.order_number,
            source: OnlineOrderSource.PUBLIC_CATALOG,
            totalPaisa: Number(order.total_paisa),
            itemCount: order.items.length,
          },
        },
      });

      // Return opaque public token and order summary without leaking sensitive PII
      return {
        orderId: order.id,
        branchId: order.branch_id,
        orderNumber: order.order_number,
        publicToken: order.public_token,
        status: order.status,
        shopName: tenant.name,
        shopSlug: tenant.slug,
        currency: tenant.currency,
        subtotalPaisa: Number(order.subtotal_paisa),
        vatPaisa: Number(order.vat_paisa),
        deliveryChargePaisa: Number(order.delivery_charge_paisa),
        totalPaisa: Number(order.total_paisa),
        createdAt: order.created_at,
        items: order.items.map((item) => ({
          productName: item.product_name,
          sku: item.sku,
          quantity: Number(item.quantity),
          unitPricePaisa: Number(item.unit_price_paisa),
          vatPaisa: Number(item.vat_paisa),
          totalPaisa: Number(item.total_paisa),
        })),
      };
    });

    await this.webhooksService
      ?.emitEvent(tenant.id, WebhookEvent.ORDER_CREATED, {
        orderId: created.orderId,
        orderNumber: created.orderNumber,
        branchId: created.branchId,
        source: OnlineOrderSource.PUBLIC_CATALOG,
        status: created.status,
        subtotalPaisa: created.subtotalPaisa,
        vatPaisa: created.vatPaisa,
        deliveryChargePaisa: created.deliveryChargePaisa,
        totalPaisa: created.totalPaisa,
        isCod: true,
        itemCount: created.items.length,
        createdAt: created.createdAt,
      })
      .catch(() => undefined);

    const { orderId: _omitOrderId, branchId: _omitBranchId, ...publicResponse } = created;
    return publicResponse;
  }

  async getPublicOrderStatus(token: string) {
    const order = await this.prisma.onlineOrder.findFirst({
      where: { public_token: token },
      include: {
        tenant: { select: { name: true, slug: true, currency: true, status: true } },
        branch: { select: { name: true, code: true } },
        items: { orderBy: { created_at: 'asc' } },
        shipments: {
          select: {
            shipment_number: true,
            provider_code: true,
            tracking_code: true,
            status: true,
            delivered_at: true,
            returned_at: true,
            created_at: true,
          },
          orderBy: { created_at: 'desc' },
          take: 1,
        },
      },
    });

    if (!order || order.tenant.status !== TenantStatus.ACTIVE) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Order tracking token not found',
      });
    }

    const latestShipment = order.shipments[0] ?? null;

    return {
      orderNumber: order.order_number,
      status: order.status,
      isCod: order.is_cod,
      shop: {
        name: order.tenant.name,
        slug: order.tenant.slug,
        currency: order.tenant.currency,
      },
      branch: order.branch,
      customerName: order.customer_name,
      maskedPhone: maskPhoneNumber(order.customer_phone),
      subtotalPaisa: Number(order.subtotal_paisa),
      discountPaisa: Number(order.discount_paisa),
      deliveryChargePaisa: Number(order.delivery_charge_paisa),
      vatPaisa: Number(order.vat_paisa),
      totalPaisa: Number(order.total_paisa),
      createdAt: order.created_at,
      items: order.items.map((item) => ({
        productName: item.product_name,
        sku: item.sku,
        quantity: Number(item.quantity),
        unitPricePaisa: Number(item.unit_price_paisa),
        totalPaisa: Number(item.total_paisa),
      })),
      shipment: latestShipment
        ? {
            shipmentNumber: latestShipment.shipment_number,
            providerCode: latestShipment.provider_code,
            trackingCode: latestShipment.tracking_code,
            status: latestShipment.status,
            deliveredAt: latestShipment.delivered_at,
            returnedAt: latestShipment.returned_at,
          }
        : null,
    };
  }

  // ================= ONLINE ORDERS INBOX (AUTHENTICATED) =================

  async createOnlineOrder(tenantId: string, userId: string, dto: CreateOnlineOrderInput) {
    const order = await this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { id: true, vat_rate_percent: true },
      });
      if (!tenant) {
        throw new NotFoundException({
          code: ApiErrorCode.TENANT_NOT_FOUND,
          message: 'Tenant not found',
        });
      }

      const branch = await this.resolveTenantBranch(tx, tenantId, dto.branchId ?? null);

      if (dto.customerId) {
        const customer = await tx.customer.findFirst({
          where: { id: dto.customerId, tenant_id: tenantId, is_active: true },
          select: { id: true },
        });
        if (!customer) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: 'Customer not found in this shop',
          });
        }
      }

      const pricedItems = await this.priceOrderItems(
        tx,
        tenantId,
        Number(tenant.vat_rate_percent),
        dto.items,
      );

      let totals;
      try {
        totals = calculateOnlineOrderTotals({
          lines: pricedItems.map((item) => ({
            quantity: item.quantity,
            unitPricePaisa: item.unitPricePaisa,
            discountPaisa: item.discountPaisa,
            vatRatePercent: item.vatRatePercent,
          })),
          orderDiscountPaisa: dto.discountPaisa,
          deliveryChargePaisa: dto.deliveryChargePaisa,
        });
      } catch (err) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: err instanceof Error ? err.message : 'Invalid order totals',
        });
      }

      const orderNumber = await allocateCommerceNumber(tx, tenantId, 'ONLINE_ORDER', 'ONL');
      const publicToken = randomBytes(24).toString('hex');

      const created = await tx.onlineOrder.create({
        data: {
          tenant_id: tenantId,
          branch_id: branch.id,
          customer_id: dto.customerId ?? null,
          order_number: orderNumber,
          public_token: publicToken,
          source: dto.source,
          status: OnlineOrderStatus.PENDING,
          customer_name: dto.customerName,
          customer_phone: dto.customerPhone,
          customer_email: dto.customerEmail ?? null,
          delivery_address: dto.deliveryAddress,
          delivery_area: dto.deliveryArea ?? null,
          notes: dto.notes ?? null,
          is_cod: dto.isCod,
          subtotal_paisa: BigInt(totals.subtotalPaisa),
          discount_paisa: BigInt(totals.totalDiscountPaisa),
          delivery_charge_paisa: BigInt(totals.deliveryChargePaisa),
          vat_paisa: BigInt(totals.vatPaisa),
          total_paisa: BigInt(totals.totalPaisa),
          created_by: userId,
          items: {
            create: pricedItems.map((item, idx) => ({
              tenant_id: tenantId,
              product_id: item.productId,
              variant_id: item.variantId,
              product_name: item.productName,
              sku: item.sku,
              quantity: new Prisma.Decimal(item.quantity),
              unit_price_paisa: BigInt(item.unitPricePaisa),
              discount_paisa: BigInt(totals.lines[idx].discountPaisa),
              vat_rate_percent: new Prisma.Decimal(item.vatRatePercent),
              vat_paisa: BigInt(totals.lines[idx].vatPaisa),
              total_paisa: BigInt(totals.lines[idx].lineTotalPaisa),
            })),
          },
        },
        include: ONLINE_ORDER_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'ONLINE_ORDER_CREATED',
          entity_type: 'OnlineOrder',
          entity_id: created.id,
          new_values: {
            orderNumber: created.order_number,
            source: created.source,
            totalPaisa: Number(created.total_paisa),
          },
        },
      });

      return created;
    });

    await this.webhooksService
      ?.emitEvent(tenantId, WebhookEvent.ORDER_CREATED, {
        orderId: order.id,
        orderNumber: order.order_number,
        branchId: order.branch_id,
        source: order.source,
        status: order.status,
        subtotalPaisa: Number(order.subtotal_paisa),
        vatPaisa: Number(order.vat_paisa),
        deliveryChargePaisa: Number(order.delivery_charge_paisa),
        totalPaisa: Number(order.total_paisa),
        isCod: order.is_cod,
        itemCount: order.items.length,
        createdAt: order.created_at,
      })
      .catch(() => undefined);

    return order;
  }

  async createOrderFromPublicApi(
    tenantId: string,
    apiKeyId: string,
    dto: PublicApiCreateOrderInput,
  ) {
    const order = await this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { id: true, vat_rate_percent: true },
      });
      if (!tenant) {
        throw new NotFoundException({
          code: ApiErrorCode.TENANT_NOT_FOUND,
          message: 'Tenant not found',
        });
      }

      const branch = await this.resolveTenantBranch(tx, tenantId, dto.branchId ?? null);

      const pricedItems = await this.priceOrderItems(
        tx,
        tenantId,
        Number(tenant.vat_rate_percent),
        dto.items.map((item) => ({
          productId: item.productId,
          variantId: item.variantId ?? null,
          quantity: item.quantity,
          discountPaisa: 0,
        })),
      );

      const totals = calculateOnlineOrderTotals({
        lines: pricedItems.map((item) => ({
          quantity: item.quantity,
          unitPricePaisa: item.unitPricePaisa,
          discountPaisa: 0,
          vatRatePercent: item.vatRatePercent,
        })),
        orderDiscountPaisa: 0,
        deliveryChargePaisa: 0,
      });

      const orderNumber = await allocateCommerceNumber(tx, tenantId, 'ONLINE_ORDER', 'ONL');
      const publicToken = randomBytes(24).toString('hex');

      const created = await tx.onlineOrder.create({
        data: {
          tenant_id: tenantId,
          branch_id: branch.id,
          order_number: orderNumber,
          public_token: publicToken,
          source: OnlineOrderSource.PUBLIC_API,
          status: OnlineOrderStatus.PENDING,
          customer_name: dto.customerName,
          customer_phone: dto.customerPhone,
          customer_email: dto.customerEmail ?? null,
          delivery_address: dto.deliveryAddress,
          delivery_area: dto.deliveryArea ?? null,
          notes: dto.notes ?? null,
          external_reference: dto.externalReference ?? null,
          api_key_id: apiKeyId,
          is_cod: dto.isCod,
          subtotal_paisa: BigInt(totals.subtotalPaisa),
          discount_paisa: BigInt(totals.totalDiscountPaisa),
          delivery_charge_paisa: BigInt(totals.deliveryChargePaisa),
          vat_paisa: BigInt(totals.vatPaisa),
          total_paisa: BigInt(totals.totalPaisa),
          items: {
            create: pricedItems.map((item, idx) => ({
              tenant_id: tenantId,
              product_id: item.productId,
              variant_id: item.variantId,
              product_name: item.productName,
              sku: item.sku,
              quantity: new Prisma.Decimal(item.quantity),
              unit_price_paisa: BigInt(item.unitPricePaisa),
              discount_paisa: BigInt(totals.lines[idx].discountPaisa),
              vat_rate_percent: new Prisma.Decimal(item.vatRatePercent),
              vat_paisa: BigInt(totals.lines[idx].vatPaisa),
              total_paisa: BigInt(totals.lines[idx].lineTotalPaisa),
            })),
          },
        },
        include: {
          items: { orderBy: { created_at: 'asc' } },
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          action: 'PUBLIC_API_ORDER_CREATED',
          entity_type: 'OnlineOrder',
          entity_id: created.id,
          new_values: {
            orderNumber: created.order_number,
            source: OnlineOrderSource.PUBLIC_API,
            apiKeyId,
            externalReference: dto.externalReference ?? null,
            totalPaisa: Number(created.total_paisa),
          },
        },
      });

      return created;
    });

    await this.webhooksService
      ?.emitEvent(tenantId, WebhookEvent.ORDER_CREATED, {
        orderId: order.id,
        orderNumber: order.order_number,
        externalReference: order.external_reference,
        branchId: order.branch_id,
        source: order.source,
        status: order.status,
        subtotalPaisa: Number(order.subtotal_paisa),
        vatPaisa: Number(order.vat_paisa),
        deliveryChargePaisa: Number(order.delivery_charge_paisa),
        totalPaisa: Number(order.total_paisa),
        isCod: order.is_cod,
        itemCount: order.items.length,
        createdAt: order.created_at,
      })
      .catch(() => undefined);

    return {
      id: order.id,
      orderNumber: order.order_number,
      externalReference: order.external_reference,
      source: order.source,
      status: order.status,
      branchId: order.branch_id,
      isCod: order.is_cod,
      subtotalPaisa: Number(order.subtotal_paisa),
      vatPaisa: Number(order.vat_paisa),
      totalPaisa: Number(order.total_paisa),
      createdAt: order.created_at,
      items: order.items.map((item) => ({
        id: item.id,
        productId: item.product_id,
        variantId: item.variant_id,
        productName: item.product_name,
        sku: item.sku,
        quantity: Number(item.quantity),
        unitPricePaisa: Number(item.unit_price_paisa),
        vatPaisa: Number(item.vat_paisa),
        totalPaisa: Number(item.total_paisa),
      })),
    };
  }

  async listOnlineOrders(tenantId: string, query: OnlineOrderQueryInput) {
    const where: Prisma.OnlineOrderWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.source ? { source: query.source } : {}),
      ...(query.isCod !== undefined ? { is_cod: query.isCod } : {}),
      ...(query.search
        ? {
            OR: [
              { order_number: { contains: query.search, mode: 'insensitive' } },
              { customer_name: { contains: query.search, mode: 'insensitive' } },
              { customer_phone: { contains: query.search, mode: 'insensitive' } },
              { delivery_area: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.startDate || query.endDate
        ? {
            created_at: {
              ...(query.startDate ? { gte: query.startDate } : {}),
              ...(query.endDate ? { lte: query.endDate } : {}),
            },
          }
        : {}),
    };

    const [total, orders] = await Promise.all([
      this.prisma.onlineOrder.count({ where }),
      this.prisma.onlineOrder.findMany({
        where,
        include: ONLINE_ORDER_INCLUDE,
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

  async getOnlineOrderById(tenantId: string, orderId: string) {
    const order = await this.prisma.onlineOrder.findFirst({
      where: { id: orderId, tenant_id: tenantId },
      include: ONLINE_ORDER_INCLUDE,
    });

    if (!order) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Online order not found',
      });
    }

    return order;
  }

  async updateOnlineOrder(
    tenantId: string,
    userId: string,
    orderId: string,
    dto: UpdateOnlineOrderInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      const existing = await tx.onlineOrder.findFirst({
        where: { id: orderId, tenant_id: tenantId },
        include: { items: true },
      });
      if (!existing) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Online order not found',
        });
      }

      if (
        existing.status !== OnlineOrderStatus.PENDING &&
        existing.status !== OnlineOrderStatus.CONFIRMED
      ) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Cannot edit online order in status ${existing.status}`,
        });
      }

      if (dto.branchId) {
        await this.resolveTenantBranch(tx, tenantId, dto.branchId);
      }

      if (dto.customerId) {
        const customer = await tx.customer.findFirst({
          where: { id: dto.customerId, tenant_id: tenantId, is_active: true },
          select: { id: true },
        });
        if (!customer) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: 'Customer not found in this shop',
          });
        }
      }

      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { vat_rate_percent: true },
      });

      const itemsInput: OnlineOrderItemInput[] = dto.items
        ? dto.items
        : existing.items.map((item) => ({
            productId: item.product_id,
            variantId: item.variant_id,
            quantity: Number(item.quantity),
            unitPricePaisa: Number(item.unit_price_paisa),
            discountPaisa: Number(item.discount_paisa),
          }));

      const pricedItems = await this.priceOrderItems(
        tx,
        tenantId,
        Number(tenant?.vat_rate_percent ?? 0),
        itemsInput,
      );

      const nextDeliveryChargePaisa =
        dto.deliveryChargePaisa !== undefined
          ? dto.deliveryChargePaisa
          : Number(existing.delivery_charge_paisa);

      // When editing items without passing discountPaisa, reset order-level extra discount unless specified
      const existingLineDiscountSum = existing.items.reduce(
        (sum, i) => sum + Number(i.discount_paisa),
        0,
      );
      const nextOrderDiscountPaisa =
        dto.discountPaisa !== undefined
          ? dto.discountPaisa
          : dto.items
            ? 0
            : Math.max(0, Number(existing.discount_paisa) - existingLineDiscountSum);

      let totals;
      try {
        totals = calculateOnlineOrderTotals({
          lines: pricedItems.map((item) => ({
            quantity: item.quantity,
            unitPricePaisa: item.unitPricePaisa,
            discountPaisa: item.discountPaisa,
            vatRatePercent: item.vatRatePercent,
          })),
          orderDiscountPaisa: nextOrderDiscountPaisa,
          deliveryChargePaisa: nextDeliveryChargePaisa,
        });
      } catch (err) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: err instanceof Error ? err.message : 'Invalid order totals',
        });
      }

      if (dto.items) {
        await tx.onlineOrderItem.deleteMany({
          where: { online_order_id: existing.id, tenant_id: tenantId },
        });
      }

      const updated = await tx.onlineOrder.update({
        where: { id: existing.id },
        data: {
          ...(dto.branchId !== undefined ? { branch_id: dto.branchId } : {}),
          ...(dto.customerId !== undefined ? { customer_id: dto.customerId } : {}),
          ...(dto.source !== undefined ? { source: dto.source } : {}),
          ...(dto.customerName !== undefined ? { customer_name: dto.customerName } : {}),
          ...(dto.customerPhone !== undefined ? { customer_phone: dto.customerPhone } : {}),
          ...(dto.customerEmail !== undefined ? { customer_email: dto.customerEmail } : {}),
          ...(dto.deliveryAddress !== undefined ? { delivery_address: dto.deliveryAddress } : {}),
          ...(dto.deliveryArea !== undefined ? { delivery_area: dto.deliveryArea } : {}),
          ...(dto.notes !== undefined ? { notes: dto.notes } : {}),
          ...(dto.isCod !== undefined ? { is_cod: dto.isCod } : {}),
          subtotal_paisa: BigInt(totals.subtotalPaisa),
          discount_paisa: BigInt(totals.totalDiscountPaisa),
          delivery_charge_paisa: BigInt(totals.deliveryChargePaisa),
          vat_paisa: BigInt(totals.vatPaisa),
          total_paisa: BigInt(totals.totalPaisa),
          ...(dto.items
            ? {
                items: {
                  create: pricedItems.map((item, idx) => ({
                    tenant_id: tenantId,
                    product_id: item.productId,
                    variant_id: item.variantId,
                    product_name: item.productName,
                    sku: item.sku,
                    quantity: new Prisma.Decimal(item.quantity),
                    unit_price_paisa: BigInt(item.unitPricePaisa),
                    discount_paisa: BigInt(totals.lines[idx].discountPaisa),
                    vat_rate_percent: new Prisma.Decimal(item.vatRatePercent),
                    vat_paisa: BigInt(totals.lines[idx].vatPaisa),
                    total_paisa: BigInt(totals.lines[idx].lineTotalPaisa),
                  })),
                },
              }
            : {}),
        },
        include: ONLINE_ORDER_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'ONLINE_ORDER_UPDATED',
          entity_type: 'OnlineOrder',
          entity_id: updated.id,
          old_values: { totalPaisa: Number(existing.total_paisa) },
          new_values: { totalPaisa: Number(updated.total_paisa) },
        },
      });

      return updated;
    });
  }

  async confirmOnlineOrder(tenantId: string, userId: string, orderId: string) {
    return await this.prisma.$transaction(async (tx) => {
      const order = await tx.onlineOrder.findFirst({
        where: { id: orderId, tenant_id: tenantId },
      });
      if (!order) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Online order not found',
        });
      }
      if (order.status !== OnlineOrderStatus.PENDING) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Only PENDING orders can be confirmed (current: ${order.status})`,
        });
      }

      // Link existing customer by phone if not already linked
      let customerId = order.customer_id;
      if (!customerId && order.customer_phone) {
        const matchedCustomer = await tx.customer.findFirst({
          where: { tenant_id: tenantId, phone: order.customer_phone },
          select: { id: true },
        });
        customerId = matchedCustomer?.id ?? null;
      }

      const confirmed = await tx.onlineOrder.update({
        where: { id: order.id },
        data: {
          status: OnlineOrderStatus.CONFIRMED,
          customer_id: customerId,
          confirmed_by: userId,
          confirmed_at: new Date(),
        },
        include: ONLINE_ORDER_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'ONLINE_ORDER_CONFIRMED',
          entity_type: 'OnlineOrder',
          entity_id: order.id,
          new_values: { orderNumber: order.order_number, customerId },
        },
      });

      return confirmed;
    });
  }

  async cancelOnlineOrder(
    tenantId: string,
    userId: string,
    orderId: string,
    dto: CancelOnlineOrderInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      const order = await tx.onlineOrder.findFirst({
        where: { id: orderId, tenant_id: tenantId },
      });
      if (!order) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Online order not found',
        });
      }
      if (
        order.status !== OnlineOrderStatus.PENDING &&
        order.status !== OnlineOrderStatus.CONFIRMED
      ) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Cannot cancel online order in status ${order.status}`,
        });
      }

      const cancelled = await tx.onlineOrder.update({
        where: { id: order.id },
        data: {
          status: OnlineOrderStatus.CANCELLED,
          cancelled_by: userId,
          cancelled_at: new Date(),
          cancel_reason: dto.reason,
        },
        include: ONLINE_ORDER_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'ONLINE_ORDER_CANCELLED',
          entity_type: 'OnlineOrder',
          entity_id: order.id,
          new_values: { orderNumber: order.order_number, reason: dto.reason },
        },
      });

      return cancelled;
    });
  }

  async convertOnlineOrderToInvoice(
    tenantId: string,
    userId: string,
    orderId: string,
    dto: ConvertOnlineOrderToInvoiceInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM online_orders
        WHERE id = ${orderId}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `;

      if (!locked) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Online order not found',
        });
      }

      const order = await tx.onlineOrder.findFirst({
        where: { id: orderId, tenant_id: tenantId },
        include: { items: { orderBy: { created_at: 'asc' } } },
      });

      if (!order) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Online order not found',
        });
      }

      if (
        order.status !== OnlineOrderStatus.PENDING &&
        order.status !== OnlineOrderStatus.CONFIRMED
      ) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Cannot convert order in status ${order.status} to invoice`,
        });
      }

      if (order.sale_id) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Online order has already been converted to an invoice',
        });
      }

      const branch = await this.resolveTenantBranch(
        tx,
        tenantId,
        dto.branchId ?? order.branch_id,
      );

      // Resolve or auto-create Customer
      const customerId = await this.findOrCreateCustomerForOrder(tx, tenantId, userId, order);

      // Load product cost & bundle metadata
      const productIds = [...new Set(order.items.map((i) => i.product_id))];
      const products = await tx.product.findMany({
        where: { id: { in: productIds }, tenant_id: tenantId },
        include: {
          bundle: {
            include: {
              items: {
                include: {
                  component_product: {
                    select: { id: true, name: true, sku: true, cost_price: true },
                  },
                },
              },
            },
          },
        },
      });
      const productMap = new Map(products.map((p) => [p.id, p]));

      const variantIds = [
        ...new Set(order.items.map((i) => i.variant_id).filter((v): v is string => Boolean(v))),
      ];
      const variants =
        variantIds.length > 0
          ? await tx.productVariant.findMany({
              where: { id: { in: variantIds }, tenant_id: tenantId },
              select: { id: true, cost_price: true },
            })
          : [];
      const variantMap = new Map(variants.map((v) => [v.id, v]));

      const totalPaisa = Number(order.total_paisa);
      const effectivePayments =
        dto.payments && dto.payments.length > 0
          ? dto.payments
          : [
              {
                method: order.is_cod ? SalePaymentMethod.DUE : SalePaymentMethod.CASH,
                amountPaisa: totalPaisa,
                referenceNumber: order.order_number,
              },
            ];

      const paymentCheck = validateSalePaymentSum(totalPaisa, effectivePayments);
      if (!paymentCheck.valid) {
        throw new BadRequestException({
          code: ApiErrorCode.INVALID_PAYMENT_SUM,
          message: `Payment sum (${paymentCheck.sumPaisa}) must equal order total (${totalPaisa})`,
        });
      }

      const invoiceNumber = await this.allocateInvoiceNumber(tx, tenantId, branch.id, branch.code);
      const saleNow = new Date();

      const lineDiscountSum = order.items.reduce((sum, i) => sum + Number(i.discount_paisa), 0);
      const orderDiscountPaisa = Math.max(0, Number(order.discount_paisa) - lineDiscountSum);

      const sale = await tx.sale.create({
        data: {
          tenant_id: tenantId,
          branch_id: branch.id,
          customer_id: customerId,
          cashier_id: userId,
          shift_id: dto.shiftId ?? null,
          invoice_number: invoiceNumber,
          status: SaleStatus.COMPLETED,
          subtotal_paisa: order.subtotal_paisa,
          line_discount_paisa: BigInt(lineDiscountSum),
          order_discount_paisa: BigInt(orderDiscountPaisa),
          promo_discount_paisa: 0n,
          discount_paisa: order.discount_paisa,
          vat_paisa: order.vat_paisa,
          delivery_charge_paisa: order.delivery_charge_paisa,
          total_paisa: order.total_paisa,
          paid_paisa: BigInt(paymentCheck.paidNonDuePaisa),
          due_paisa: BigInt(paymentCheck.duePaisa),
          change_paisa: 0n,
          notes:
            dto.notes ??
            `Online Order ${order.order_number} (${order.source})${order.notes ? ` - ${order.notes}` : ''}`,
        },
      });

      // Deterministic product sort for stock movement locking
      const stockDeductions: Array<{
        productId: string;
        qty: number;
        unitCostPaisa: number;
        note: string;
      }> = [];
      let totalCogsPaisa = 0;

      for (const item of order.items) {
        const product = productMap.get(item.product_id);
        const variant = item.variant_id ? variantMap.get(item.variant_id) : undefined;
        const unitCostPaisa = Number(variant?.cost_price ?? product?.cost_price ?? 0);
        const qty = Number(item.quantity);
        const grossPaisa = Math.round(Number(item.unit_price_paisa) * qty);

        const bundleComponents =
          product?.is_bundle && product.bundle
            ? product.bundle.items.map((bi) => ({
                productId: bi.component_product_id,
                productName: bi.component_product.name,
                sku: bi.component_product.sku,
                componentQty: Number(bi.quantity),
                unitCostPaisa: Number(bi.component_product.cost_price),
              }))
            : [];

        const effectiveUnitCost =
          bundleComponents.length > 0
            ? bundleComponents.reduce(
                (sum, comp) => sum + Math.round(comp.componentQty * comp.unitCostPaisa),
                0,
              )
            : unitCostPaisa;

        totalCogsPaisa += Math.round(qty * effectiveUnitCost);

        await tx.saleItem.create({
          data: {
            tenant_id: tenantId,
            sale_id: sale.id,
            product_id: item.product_id,
            variant_id: item.variant_id,
            product_name: item.product_name,
            sku: item.sku,
            quantity: item.quantity,
            unit_price_paisa: item.unit_price_paisa,
            unit_cost_paisa: BigInt(effectiveUnitCost),
            gross_paisa: BigInt(grossPaisa),
            promo_discount_paisa: 0n,
            discount_paisa: item.discount_paisa,
            vat_rate_percent: item.vat_rate_percent,
            vat_paisa: item.vat_paisa,
            total_paisa: item.total_paisa,
            is_bundle: bundleComponents.length > 0,
            bundle_components:
              bundleComponents.length > 0
                ? (bundleComponents as unknown as Prisma.InputJsonValue)
                : Prisma.JsonNull,
          },
        });

        if (bundleComponents.length > 0) {
          for (const comp of bundleComponents) {
            stockDeductions.push({
              productId: comp.productId,
              qty: Number((qty * comp.componentQty).toFixed(3)),
              unitCostPaisa: comp.unitCostPaisa,
              note: `Online Order ${order.order_number} / Sale ${invoiceNumber} (Bundle: ${item.product_name})`,
            });
          }
        } else {
          stockDeductions.push({
            productId: item.product_id,
            qty,
            unitCostPaisa: effectiveUnitCost,
            note: `Online Order ${order.order_number} / Sale ${invoiceNumber}`,
          });
        }
      }

      // Deduct stock in ascending productId order to prevent deadlocks
      stockDeductions.sort((a, b) => a.productId.localeCompare(b.productId));
      for (const ded of stockDeductions) {
        await this.inventoryService.recordMovementInternal(tx, {
          tenantId,
          branchId: branch.id,
          productId: ded.productId,
          type: StockMovementType.SALE,
          quantity: -ded.qty,
          unitCostPaisa: ded.unitCostPaisa,
          referenceType: 'SALE',
          referenceId: sale.id,
          notes: ded.note,
          userId,
        });
      }

      for (const p of effectivePayments) {
        if (p.amountPaisa === 0 && totalPaisa > 0) continue;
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
            branchId: branch.id,
            paymentMethod: p.method,
            type: AccountTransactionType.SALE_RECEIPT,
            direction: AccountTransactionDirection.INFLOW,
            amountPaisa: p.amountPaisa,
            referenceType: 'SALE',
            referenceId: sale.id,
            notes: `Online Order ${order.order_number} (${invoiceNumber})`,
            userId,
          });
        }
      }

      if (paymentCheck.duePaisa > 0) {
        await this.customersService.appendLedgerEntryInternal(tx, {
          tenantId,
          customerId,
          branchId: branch.id,
          type: CustomerLedgerEntryType.SALE_DUE,
          amountPaisa: paymentCheck.duePaisa,
          referenceType: 'SALE',
          referenceId: sale.id,
          notes: `Online Order ${order.order_number} (${invoiceNumber})`,
          userId,
        });
      }

      if (this.accountingService) {
        await this.accountingService.autoPostSaleInternal(tx, {
          tenantId,
          branchId: branch.id,
          saleId: sale.id,
          invoiceNumber,
          saleDate: saleNow,
          totalPaisa,
          vatPaisa: Number(order.vat_paisa),
          duePaisa: paymentCheck.duePaisa,
          cogsPaisa: totalCogsPaisa,
          payments: effectivePayments.map((p) => ({
            method: p.method,
            amountPaisa: p.amountPaisa,
          })),
          userId,
          isB2b: false,
        });
      }

      const updatedOrder = await tx.onlineOrder.update({
        where: { id: order.id },
        data: {
          status: OnlineOrderStatus.INVOICED,
          sale_id: sale.id,
          customer_id: customerId,
          branch_id: branch.id,
          ...(order.confirmed_at ? {} : { confirmed_by: userId, confirmed_at: saleNow }),
        },
        include: ONLINE_ORDER_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'ONLINE_ORDER_CONVERTED_TO_INVOICE',
          entity_type: 'OnlineOrder',
          entity_id: order.id,
          new_values: {
            orderNumber: order.order_number,
            saleId: sale.id,
            invoiceNumber,
            totalPaisa,
            duePaisa: paymentCheck.duePaisa,
          },
        },
      });

      return updatedOrder;
    });
  }

  // ================= INTERNAL HELPERS =================

  private async resolveTenantBranch(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string | null,
  ) {
    if (branchId) {
      const branch = await tx.branch.findFirst({
        where: { id: branchId, tenant_id: tenantId },
        select: { id: true, code: true, name: true },
      });
      if (!branch) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Branch not found in this shop',
        });
      }
      return branch;
    }

    const defaultBranch = await tx.branch.findFirst({
      where: { tenant_id: tenantId },
      orderBy: [{ is_main: 'desc' }, { created_at: 'asc' }],
      select: { id: true, code: true, name: true },
    });

    if (!defaultBranch) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'No active branch found for this shop',
      });
    }
    return defaultBranch;
  }

  private async priceOrderItems(
    tx: Prisma.TransactionClient,
    tenantId: string,
    tenantVatPercent: number,
    items: Array<{
      productId: string;
      variantId?: string | null;
      quantity: number;
      unitPricePaisa?: number;
      discountPaisa?: number;
    }>,
  ) {
    const productIds = [...new Set(items.map((i) => i.productId))];
    const products = await tx.product.findMany({
      where: { id: { in: productIds }, tenant_id: tenantId, is_active: true },
      select: {
        id: true,
        name: true,
        sku: true,
        selling_price: true,
        vat_rate_percent: true,
      },
    });

    const productMap = new Map(products.map((p) => [p.id, p]));
    if (productMap.size !== productIds.length) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'One or more products were not found or are inactive',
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
              selling_price: true,
            },
          })
        : [];
    const variantMap = new Map(variants.map((v) => [v.id, v]));

    return items.map((item) => {
      const product = productMap.get(item.productId)!;
      let variant = null;
      if (item.variantId) {
        variant = variantMap.get(item.variantId);
        if (!variant || variant.product_id !== product.id) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: `Variant does not belong to product ${product.name}`,
          });
        }
      }

      const unitPricePaisa =
        item.unitPricePaisa !== undefined
          ? item.unitPricePaisa
          : Number(variant?.selling_price ?? product.selling_price);

      const vatRatePercent =
        Number(product.vat_rate_percent) > 0
          ? Number(product.vat_rate_percent)
          : tenantVatPercent;

      return {
        productId: product.id,
        variantId: variant?.id ?? null,
        productName: variant ? `${product.name} (${variant.name})` : product.name,
        sku: variant?.sku ?? product.sku,
        quantity: item.quantity,
        unitPricePaisa,
        discountPaisa: item.discountPaisa ?? 0,
        vatRatePercent,
      };
    });
  }

  private async findOrCreateCustomerForOrder(
    tx: Prisma.TransactionClient,
    tenantId: string,
    userId: string,
    order: {
      customer_id: string | null;
      customer_name: string;
      customer_phone: string;
      customer_email: string | null;
      delivery_address: string;
    },
  ): Promise<string> {
    if (order.customer_id) {
      const existing = await tx.customer.findFirst({
        where: { id: order.customer_id, tenant_id: tenantId, is_active: true },
        select: { id: true },
      });
      if (existing) return existing.id;
    }

    const byPhone = await tx.customer.findFirst({
      where: { tenant_id: tenantId, phone: order.customer_phone },
      select: { id: true, is_active: true },
    });

    if (byPhone) {
      if (!byPhone.is_active) {
        await tx.customer.update({
          where: { id: byPhone.id },
          data: { is_active: true },
        });
      }
      return byPhone.id;
    }

    const created = await tx.customer.create({
      data: {
        tenant_id: tenantId,
        name: order.customer_name,
        phone: order.customer_phone,
        email: order.customer_email,
        address: order.delivery_address,
        created_by: userId,
      },
      select: { id: true },
    });

    return created.id;
  }

  private async allocateInvoiceNumber(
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

  async sendOrderUpdateNotification(
    tenantId: string,
    orderId: string,
    dto: SendOrderUpdateMessageInput,
  ) {
    if (!this.notificationsService) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Notifications service is not available',
      });
    }

    const order = await this.getOnlineOrderById(tenantId, orderId);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true },
    });

    const trackUrl = `${resolvePublicWebBaseUrl()}/shop/track/${order.public_token}`;
    const latestShipment = order.shipments[0];
    const shipmentSnippet = latestShipment
      ? ` Shipment ${latestShipment.tracking_code} is ${latestShipment.status}.`
      : '';
    const message =
      dto.customMessage?.trim() ||
      `${tenant?.name ?? 'Shop'} update for order ${order.order_number}: status is ${order.status}.${shipmentSnippet} Track: ${trackUrl}`;

    return this.notificationsService.sendCustomerMessage({
      tenantId,
      channel: dto.channel,
      type: MessagingPurpose.ORDER_UPDATE,
      purpose: MessagingPurpose.ORDER_UPDATE,
      recipientPhone: order.customer_phone,
      customerId: order.customer_id,
      message,
      metadata: {
        onlineOrderId: order.id,
        orderNumber: order.order_number,
        status: order.status,
      },
    });
  }
}
