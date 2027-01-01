import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  ApiErrorCode,
  type PublicApiCreateOrderInput,
  type PublicOrdersQueryInput,
  type PublicProductsQueryInput,
  type PublicSalesQueryInput,
  type PublicStockQueryInput,
} from '@dokandesk/shared';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { OnlineOrdersService } from '../commerce/online-orders.service.js';

@Injectable()
export class PublicApiService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(OnlineOrdersService) private readonly onlineOrdersService: OnlineOrdersService,
  ) {}

  async listProducts(tenantId: string, query: PublicProductsQueryInput) {
    const where: Prisma.ProductWhereInput = {
      tenant_id: tenantId,
      ...(query.activeOnly ? { is_active: true } : {}),
      ...(query.categoryId ? { category_id: query.categoryId } : {}),
      ...(query.brandId ? { brand_id: query.brandId } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { sku: { contains: query.search, mode: 'insensitive' } },
              { barcode: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, products] = await Promise.all([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        select: {
          id: true,
          name: true,
          description: true,
          sku: true,
          barcode: true,
          selling_price: true,
          mrp: true,
          vat_rate_percent: true,
          reorder_level: true,
          is_active: true,
          is_bundle: true,
          image_url: true,
          updated_at: true,
          category: { select: { id: true, name: true } },
          brand: { select: { id: true, name: true } },
          unit: { select: { id: true, name: true, code: true } },
          variants: {
            where: { is_active: true },
            select: {
              id: true,
              name: true,
              sku: true,
              barcode: true,
              selling_price: true,
            },
          },
        },
        orderBy: { name: 'asc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: products.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        sku: p.sku,
        barcode: p.barcode,
        sellingPricePaisa: Number(p.selling_price),
        mrpPaisa: p.mrp !== null ? Number(p.mrp) : null,
        vatRatePercent: Number(p.vat_rate_percent),
        reorderLevel: p.reorder_level,
        isActive: p.is_active,
        isBundle: p.is_bundle,
        imageUrl: p.image_url,
        category: p.category,
        brand: p.brand,
        unit: p.unit,
        variants: p.variants.map((v) => ({
          id: v.id,
          name: v.name,
          sku: v.sku,
          barcode: v.barcode,
          sellingPricePaisa: v.selling_price !== null ? Number(v.selling_price) : Number(p.selling_price),
        })),
        updatedAt: p.updated_at,
      })),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getProduct(tenantId: string, productId: string) {
    const p = await this.prisma.product.findFirst({
      where: { id: productId, tenant_id: tenantId },
      select: {
        id: true,
        name: true,
        description: true,
        sku: true,
        barcode: true,
        selling_price: true,
        mrp: true,
        vat_rate_percent: true,
        reorder_level: true,
        is_active: true,
        is_bundle: true,
        image_url: true,
        updated_at: true,
        category: { select: { id: true, name: true } },
        brand: { select: { id: true, name: true } },
        unit: { select: { id: true, name: true, code: true } },
        variants: {
          where: { is_active: true },
          select: {
            id: true,
            name: true,
            sku: true,
            barcode: true,
            selling_price: true,
          },
        },
      },
    });

    if (!p) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Product not found',
      });
    }

    return {
      id: p.id,
      name: p.name,
      description: p.description,
      sku: p.sku,
      barcode: p.barcode,
      sellingPricePaisa: Number(p.selling_price),
      mrpPaisa: p.mrp !== null ? Number(p.mrp) : null,
      vatRatePercent: Number(p.vat_rate_percent),
      reorderLevel: p.reorder_level,
      isActive: p.is_active,
      isBundle: p.is_bundle,
      imageUrl: p.image_url,
      category: p.category,
      brand: p.brand,
      unit: p.unit,
      variants: p.variants.map((v) => ({
        id: v.id,
        name: v.name,
        sku: v.sku,
        barcode: v.barcode,
        sellingPricePaisa: v.selling_price !== null ? Number(v.selling_price) : Number(p.selling_price),
      })),
      updatedAt: p.updated_at,
    };
  }

  async listStock(tenantId: string, query: PublicStockQueryInput) {
    const where: Prisma.StockLevelWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.productId ? { product_id: query.productId } : {}),
      ...(query.search
        ? {
            product: {
              OR: [
                { name: { contains: query.search, mode: 'insensitive' } },
                { sku: { contains: query.search, mode: 'insensitive' } },
                { barcode: { contains: query.search, mode: 'insensitive' } },
              ],
            },
          }
        : {}),
    };

    const levels = await this.prisma.stockLevel.findMany({
      where,
      include: {
        branch: { select: { id: true, name: true, code: true } },
        product: {
          select: {
            id: true,
            name: true,
            sku: true,
            barcode: true,
            reorder_level: true,
            is_active: true,
          },
        },
      },
      orderBy: [{ product: { name: 'asc' } }, { branch: { name: 'asc' } }],
    });

    const mapped = levels
      .map((row) => {
        const currentQuantity = Number(row.current_quantity);
        const reservedQuantity = Number(row.reserved_quantity);
        const reorderPoint = Number(row.reorder_point || row.product.reorder_level || 0);
        const availableQuantity = Number((currentQuantity - reservedQuantity).toFixed(3));
        const isLowStock = reorderPoint > 0 && currentQuantity <= reorderPoint;
        return {
          branchId: row.branch.id,
          branchName: row.branch.name,
          branchCode: row.branch.code,
          productId: row.product.id,
          productName: row.product.name,
          sku: row.product.sku,
          barcode: row.product.barcode,
          currentQuantity,
          reservedQuantity,
          availableQuantity,
          reorderPoint,
          isLowStock,
          updatedAt: row.updated_at,
        };
      })
      .filter((item) => (!query.lowStockOnly ? true : item.isLowStock));

    const total = mapped.length;
    const start = (query.page - 1) * query.limit;
    const paged = mapped.slice(start, start + query.limit);

    return {
      data: paged,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async createOrder(tenantId: string, apiKeyId: string, dto: PublicApiCreateOrderInput) {
    return this.onlineOrdersService.createOrderFromPublicApi(tenantId, apiKeyId, dto);
  }

  async listOrders(tenantId: string, query: PublicOrdersQueryInput) {
    const where: Prisma.OnlineOrderWhereInput = {
      tenant_id: tenantId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { order_number: { contains: query.search, mode: 'insensitive' } },
              { external_reference: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, orders] = await Promise.all([
      this.prisma.onlineOrder.count({ where }),
      this.prisma.onlineOrder.findMany({
        where,
        select: {
          id: true,
          order_number: true,
          external_reference: true,
          source: true,
          status: true,
          branch_id: true,
          is_cod: true,
          subtotal_paisa: true,
          discount_paisa: true,
          delivery_charge_paisa: true,
          vat_paisa: true,
          total_paisa: true,
          created_at: true,
          updated_at: true,
          items: {
            select: {
              id: true,
              product_id: true,
              variant_id: true,
              product_name: true,
              sku: true,
              quantity: true,
              unit_price_paisa: true,
              vat_paisa: true,
              total_paisa: true,
            },
          },
        },
        orderBy: { created_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: orders.map((o) => ({
        id: o.id,
        orderNumber: o.order_number,
        externalReference: o.external_reference,
        source: o.source,
        status: o.status,
        branchId: o.branch_id,
        isCod: o.is_cod,
        subtotalPaisa: Number(o.subtotal_paisa),
        discountPaisa: Number(o.discount_paisa),
        deliveryChargePaisa: Number(o.delivery_charge_paisa),
        vatPaisa: Number(o.vat_paisa),
        totalPaisa: Number(o.total_paisa),
        createdAt: o.created_at,
        updatedAt: o.updated_at,
        items: o.items.map((i) => ({
          id: i.id,
          productId: i.product_id,
          variantId: i.variant_id,
          productName: i.product_name,
          sku: i.sku,
          quantity: Number(i.quantity),
          unitPricePaisa: Number(i.unit_price_paisa),
          vatPaisa: Number(i.vat_paisa),
          totalPaisa: Number(i.total_paisa),
        })),
      })),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getOrder(tenantId: string, orderId: string) {
    const order = await this.prisma.onlineOrder.findFirst({
      where: { id: orderId, tenant_id: tenantId },
      select: {
        id: true,
        order_number: true,
        external_reference: true,
        source: true,
        status: true,
        branch_id: true,
        delivery_area: true,
        is_cod: true,
        subtotal_paisa: true,
        discount_paisa: true,
        delivery_charge_paisa: true,
        vat_paisa: true,
        total_paisa: true,
        created_at: true,
        updated_at: true,
        items: {
          select: {
            id: true,
            product_id: true,
            variant_id: true,
            product_name: true,
            sku: true,
            quantity: true,
            unit_price_paisa: true,
            vat_paisa: true,
            total_paisa: true,
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Order not found',
      });
    }

    return {
      id: order.id,
      orderNumber: order.order_number,
      externalReference: order.external_reference,
      source: order.source,
      status: order.status,
      branchId: order.branch_id,
      deliveryArea: order.delivery_area,
      isCod: order.is_cod,
      subtotalPaisa: Number(order.subtotal_paisa),
      discountPaisa: Number(order.discount_paisa),
      deliveryChargePaisa: Number(order.delivery_charge_paisa),
      vatPaisa: Number(order.vat_paisa),
      totalPaisa: Number(order.total_paisa),
      createdAt: order.created_at,
      updatedAt: order.updated_at,
      items: order.items.map((i) => ({
        id: i.id,
        productId: i.product_id,
        variantId: i.variant_id,
        productName: i.product_name,
        sku: i.sku,
        quantity: Number(i.quantity),
        unitPricePaisa: Number(i.unit_price_paisa),
        vatPaisa: Number(i.vat_paisa),
        totalPaisa: Number(i.total_paisa),
      })),
    };
  }

  async listSales(tenantId: string, query: PublicSalesQueryInput) {
    const startDate = query.startDate ? new Date(query.startDate) : undefined;
    const endDate = query.endDate ? new Date(query.endDate) : undefined;

    const where: Prisma.SaleWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(startDate || endDate
        ? {
            created_at: {
              ...(startDate && !Number.isNaN(startDate.getTime()) ? { gte: startDate } : {}),
              ...(endDate && !Number.isNaN(endDate.getTime()) ? { lte: endDate } : {}),
            },
          }
        : {}),
    };

    const [total, sales] = await Promise.all([
      this.prisma.sale.count({ where }),
      this.prisma.sale.findMany({
        where,
        select: {
          id: true,
          invoice_number: true,
          branch_id: true,
          status: true,
          subtotal_paisa: true,
          discount_paisa: true,
          vat_paisa: true,
          total_paisa: true,
          paid_paisa: true,
          due_paisa: true,
          created_at: true,
          branch: { select: { id: true, name: true, code: true } },
          items: {
            select: {
              product_id: true,
              product_name: true,
              sku: true,
              quantity: true,
              unit_price_paisa: true,
              total_paisa: true,
            },
          },
        },
        orderBy: { created_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: sales.map((s) => ({
        id: s.id,
        invoiceNumber: s.invoice_number,
        branchId: s.branch_id,
        branchName: s.branch.name,
        branchCode: s.branch.code,
        status: s.status,
        subtotalPaisa: Number(s.subtotal_paisa),
        discountPaisa: Number(s.discount_paisa),
        vatPaisa: Number(s.vat_paisa),
        totalPaisa: Number(s.total_paisa),
        paidPaisa: Number(s.paid_paisa),
        duePaisa: Number(s.due_paisa),
        createdAt: s.created_at,
        items: s.items.map((item) => ({
          productId: item.product_id,
          productName: item.product_name,
          sku: item.sku,
          quantity: Number(item.quantity),
          unitPricePaisa: Number(item.unit_price_paisa),
          totalPaisa: Number(item.total_paisa),
        })),
      })),
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }
}
