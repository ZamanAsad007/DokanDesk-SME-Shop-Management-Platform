import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import {
  AccountTransactionDirection,
  AccountTransactionType,
  CodDisputeStatus,
  CodStatus,
  CustomerLedgerEntryType,
  OnlineOrderStatus,
  Prisma,
  SalePaymentMethod,
  SaleStatus,
  SerialHistoryEventType,
  ShipmentStatus,
  StockMovementType,
} from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { AccountsService } from '../accounts/accounts.service.js';
import { AccountingService } from '../accounting/accounting.service.js';
import {
  ApiErrorCode,
  canTransitionShipmentStatus,
  ShipmentStatus as SharedShipmentStatus,
} from '@dokandesk/shared';
import type {
  CourierWebhookPayloadInput,
  CreateShipmentInput,
  ShipmentQueryInput,
  SimulateCourierWebhookInput,
  UpsertCourierProviderConfigInput,
} from './dto/commerce.dto.js';
import { allocateCommerceNumber } from './commerce-counter.helper.js';
import { CourierProviderRegistry } from './providers/mock-courier.providers.js';
import type { ParsedCourierWebhookEvent } from './providers/courier-provider.interface.js';

const SHIPMENT_DETAIL_INCLUDE = {
  branch: { select: { id: true, name: true, code: true } },
  online_order: {
    select: {
      id: true,
      order_number: true,
      source: true,
      status: true,
      is_cod: true,
      total_paisa: true,
      sale_id: true,
    },
  },
  sale: {
    select: {
      id: true,
      invoice_number: true,
      status: true,
      total_paisa: true,
      paid_paisa: true,
      due_paisa: true,
      customer_id: true,
    },
  },
  rto_sale_return: {
    select: {
      id: true,
      return_number: true,
      total_paisa: true,
      due_reversed_paisa: true,
      created_at: true,
    },
  },
  events: {
    orderBy: { occurred_at: 'asc' as const },
  },
} satisfies Prisma.ShipmentInclude;

@Injectable()
export class ShipmentsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CourierProviderRegistry) private readonly providerRegistry: CourierProviderRegistry,
    @Inject(InventoryService) private readonly inventoryService: InventoryService,
    @Inject(CustomersService) private readonly customersService: CustomersService,
    @Optional() @Inject(AccountsService) private readonly accountsService?: AccountsService,
    @Optional() @Inject(AccountingService) private readonly accountingService?: AccountingService,
  ) {}

  // ================= COURIER PROVIDERS =================

  async listProviders(tenantId: string) {
    const builtins = this.providerRegistry.listProviders();
    const configs = await this.prisma.courierProviderConfig.findMany({
      where: { tenant_id: tenantId },
    });
    const configMap = new Map(configs.map((c) => [c.provider_code, c]));

    return builtins.map((provider) => {
      const cfg = configMap.get(provider.code);
      return {
        providerCode: provider.code,
        displayName: cfg?.display_name ?? provider.displayName,
        isActive: cfg ? cfg.is_active : true,
        supportsWebhook: provider.supportsWebhook,
        defaultChargePaisa: cfg ? Number(cfg.default_charge_paisa) : provider.defaultChargePaisa,
        hasWebhookSecret: Boolean(cfg?.webhook_secret),
        configured: Boolean(cfg),
      };
    });
  }

  async upsertProviderConfig(
    tenantId: string,
    userId: string,
    dto: UpsertCourierProviderConfigInput,
  ) {
    // Verify provider is registered in our interface registry
    this.providerRegistry.getProvider(dto.providerCode);

    const existing = await this.prisma.courierProviderConfig.findFirst({
      where: { tenant_id: tenantId, provider_code: dto.providerCode },
    });

    const config = existing
      ? await this.prisma.courierProviderConfig.update({
          where: { id: existing.id },
          data: {
            display_name: dto.displayName,
            is_active: dto.isActive,
            default_charge_paisa: BigInt(dto.defaultChargePaisa),
            ...(dto.webhookSecret !== undefined
              ? { webhook_secret: dto.webhookSecret?.trim() || null }
              : {}),
          },
        })
      : await this.prisma.courierProviderConfig.create({
          data: {
            tenant_id: tenantId,
            provider_code: dto.providerCode,
            display_name: dto.displayName,
            is_active: dto.isActive,
            default_charge_paisa: BigInt(dto.defaultChargePaisa),
            webhook_secret: dto.webhookSecret?.trim() || null,
          },
        });

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'UPSERT_COURIER_PROVIDER_CONFIG',
        entity_type: 'CourierProviderConfig',
        entity_id: config.id,
        new_values: {
          providerCode: config.provider_code,
          displayName: config.display_name,
          isActive: config.is_active,
          defaultChargePaisa: Number(config.default_charge_paisa),
        },
      },
    });

    return {
      id: config.id,
      providerCode: config.provider_code,
      displayName: config.display_name,
      isActive: config.is_active,
      defaultChargePaisa: Number(config.default_charge_paisa),
      hasWebhookSecret: Boolean(config.webhook_secret),
    };
  }

  // ================= SHIPMENTS =================

  async createShipment(tenantId: string, userId: string, dto: CreateShipmentInput) {
    const provider = this.providerRegistry.getProvider(dto.providerCode);

    const providerConfig = await this.prisma.courierProviderConfig.findFirst({
      where: { tenant_id: tenantId, provider_code: provider.code },
    });
    if (providerConfig && !providerConfig.is_active) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Courier provider '${provider.code}' is disabled for this shop`,
      });
    }

    return await this.prisma.$transaction(async (tx) => {
      let onlineOrder: {
        id: string;
        branch_id: string;
        sale_id: string | null;
        status: OnlineOrderStatus;
        customer_name: string;
        customer_phone: string;
        delivery_address: string;
        delivery_area: string | null;
        is_cod: boolean;
        total_paisa: bigint;
      } | null = null;

      if (dto.onlineOrderId) {
        onlineOrder = await tx.onlineOrder.findFirst({
          where: { id: dto.onlineOrderId, tenant_id: tenantId },
          select: {
            id: true,
            branch_id: true,
            sale_id: true,
            status: true,
            customer_name: true,
            customer_phone: true,
            delivery_address: true,
            delivery_area: true,
            is_cod: true,
            total_paisa: true,
          },
        });
        if (!onlineOrder) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: 'Online order not found in this shop',
          });
        }
        if (onlineOrder.status === OnlineOrderStatus.CANCELLED) {
          throw new ConflictException({
            code: ApiErrorCode.BAD_REQUEST,
            message: 'Cannot create a shipment for a cancelled online order',
          });
        }
      }

      const resolvedSaleId = dto.saleId ?? onlineOrder?.sale_id ?? null;
      let sale: {
        id: string;
        branch_id: string;
        status: SaleStatus;
        due_paisa: bigint;
        total_paisa: bigint;
        customer: { name: string; phone: string | null; address: string | null } | null;
      } | null = null;

      if (resolvedSaleId) {
        sale = await tx.sale.findFirst({
          where: { id: resolvedSaleId, tenant_id: tenantId },
          select: {
            id: true,
            branch_id: true,
            status: true,
            due_paisa: true,
            total_paisa: true,
            customer: { select: { name: true, phone: true, address: true } },
          },
        });
        if (!sale) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: 'Sale invoice not found in this shop',
          });
        }
        if (sale.status === SaleStatus.VOIDED) {
          throw new ConflictException({
            code: ApiErrorCode.BAD_REQUEST,
            message: 'Cannot create a shipment for a voided invoice',
          });
        }
      }

      const resolvedBranchId = dto.branchId ?? onlineOrder?.branch_id ?? sale?.branch_id;
      if (!resolvedBranchId) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Branch ID could not be resolved for shipment',
        });
      }

      const branch = await tx.branch.findFirst({
        where: { id: resolvedBranchId, tenant_id: tenantId },
        select: { id: true },
      });
      if (!branch) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Branch not found in this shop',
        });
      }

      const recipientName =
        dto.recipientName ?? onlineOrder?.customer_name ?? sale?.customer?.name ?? '';
      const recipientPhone =
        dto.recipientPhone ?? onlineOrder?.customer_phone ?? sale?.customer?.phone ?? '';
      const deliveryAddress =
        dto.deliveryAddress ?? onlineOrder?.delivery_address ?? sale?.customer?.address ?? '';
      const deliveryArea = dto.deliveryArea ?? onlineOrder?.delivery_area ?? null;

      if (!recipientName || !recipientPhone || !deliveryAddress) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Recipient name, phone, and delivery address are required for shipment',
        });
      }

      const codExpectedPaisa =
        dto.codExpectedPaisa !== undefined
          ? dto.codExpectedPaisa
          : sale
            ? Number(sale.due_paisa)
            : onlineOrder?.is_cod
              ? Number(onlineOrder.total_paisa)
              : 0;

      const courierFeePaisa =
        dto.courierFeePaisa !== undefined
          ? dto.courierFeePaisa
          : providerConfig
            ? Number(providerConfig.default_charge_paisa)
            : provider.defaultChargePaisa;

      const shipmentNumber = await allocateCommerceNumber(tx, tenantId, 'SHIPMENT', 'SHP');

      const providerRes = await provider.createShipment({
        tenantId,
        shipmentNumber,
        recipientName,
        recipientPhone,
        deliveryAddress,
        deliveryArea,
        codExpectedPaisa,
        notes: dto.notes ?? null,
      });

      const codStatus =
        codExpectedPaisa > 0 ? CodStatus.PENDING_COLLECTION : CodStatus.NOT_APPLICABLE;

      const shipment = await tx.shipment.create({
        data: {
          tenant_id: tenantId,
          branch_id: branch.id,
          online_order_id: onlineOrder?.id ?? null,
          sale_id: sale?.id ?? null,
          shipment_number: shipmentNumber,
          provider_code: provider.code,
          provider_shipment_id: providerRes.providerShipmentId,
          tracking_code: providerRes.trackingCode,
          recipient_name: recipientName,
          recipient_phone: recipientPhone,
          delivery_address: deliveryAddress,
          delivery_area: deliveryArea,
          status: ShipmentStatus.PENDING,
          cod_status: codStatus,
          cod_expected_paisa: BigInt(codExpectedPaisa),
          cod_collected_paisa: 0n,
          cod_remitted_paisa: 0n,
          courier_fee_paisa: BigInt(courierFeePaisa),
          notes: dto.notes ?? null,
          created_by: userId,
          events: {
            create: {
              tenant_id: tenantId,
              status: ShipmentStatus.PENDING,
              source: 'CREATE',
              notes: `Booked with ${provider.displayName} (${providerRes.trackingCode})`,
              raw_payload: providerRes.rawResponse as Prisma.InputJsonValue,
            },
          },
        },
        include: SHIPMENT_DETAIL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'SHIPMENT_CREATED',
          entity_type: 'Shipment',
          entity_id: shipment.id,
          new_values: {
            shipmentNumber: shipment.shipment_number,
            providerCode: shipment.provider_code,
            trackingCode: shipment.tracking_code,
            codExpectedPaisa,
          },
        },
      });

      return shipment;
    });
  }

  async listShipments(tenantId: string, query: ShipmentQueryInput) {
    const where: Prisma.ShipmentWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.providerCode ? { provider_code: query.providerCode.toUpperCase() } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.codStatus ? { cod_status: query.codStatus } : {}),
      ...(query.disputeStatus ? { dispute_status: query.disputeStatus } : {}),
      ...(query.search
        ? {
            OR: [
              { shipment_number: { contains: query.search, mode: 'insensitive' } },
              { tracking_code: { contains: query.search, mode: 'insensitive' } },
              { recipient_name: { contains: query.search, mode: 'insensitive' } },
              { recipient_phone: { contains: query.search, mode: 'insensitive' } },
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

    const [total, shipments] = await Promise.all([
      this.prisma.shipment.count({ where }),
      this.prisma.shipment.findMany({
        where,
        include: SHIPMENT_DETAIL_INCLUDE,
        orderBy: { created_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: shipments,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getShipmentById(tenantId: string, shipmentId: string) {
    const shipment = await this.prisma.shipment.findFirst({
      where: { id: shipmentId, tenant_id: tenantId },
      include: SHIPMENT_DETAIL_INCLUDE,
    });
    if (!shipment) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Shipment not found',
      });
    }
    return shipment;
  }

  // ================= WEBHOOKS & TRACKING LIFECYCLE =================

  async simulateWebhook(
    tenantId: string,
    userId: string,
    shipmentId: string,
    dto: SimulateCourierWebhookInput,
  ) {
    const shipment = await this.prisma.shipment.findFirst({
      where: { id: shipmentId, tenant_id: tenantId },
      select: { id: true, provider_code: true, tracking_code: true },
    });
    if (!shipment) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Shipment not found',
      });
    }

    const provider = this.providerRegistry.getProvider(shipment.provider_code);
    const parsed = provider.parseWebhookPayload({
      trackingCode: shipment.tracking_code,
      status: dto.status,
      codCollectedPaisa: dto.codCollectedPaisa,
      notes: dto.notes ?? `Simulated webhook: ${dto.status}`,
      eventTime: dto.eventTime?.toISOString(),
    });

    return await this.prisma.$transaction((tx) =>
      this.processWebhookEventInternal(tx, shipment.id, parsed, 'SIMULATED_WEBHOOK', userId),
    );
  }

  async ingestProviderWebhook(
    providerCode: string,
    payload: CourierWebhookPayloadInput,
    rawBody: string,
    signature?: string,
  ) {
    const provider = this.providerRegistry.getProvider(providerCode);
    const parsed = provider.parseWebhookPayload(payload);

    const shipment = await this.prisma.shipment.findFirst({
      where: {
        provider_code: provider.code,
        tracking_code: parsed.trackingCode,
      },
      select: { id: true, tenant_id: true },
    });

    if (!shipment) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Shipment not found for tracking code',
      });
    }

    const config = await this.prisma.courierProviderConfig.findFirst({
      where: { tenant_id: shipment.tenant_id, provider_code: provider.code },
      select: { webhook_secret: true },
    });

    if (config?.webhook_secret) {
      const valid = provider.verifyWebhookSignature(rawBody, signature, config.webhook_secret);
      if (!valid) {
        throw new UnauthorizedException({
          code: ApiErrorCode.UNAUTHORIZED,
          message: 'Invalid courier webhook signature',
        });
      }
    }

    return await this.prisma.$transaction((tx) =>
      this.processWebhookEventInternal(tx, shipment.id, parsed, 'WEBHOOK', null),
    );
  }

  private async processWebhookEventInternal(
    tx: Prisma.TransactionClient,
    shipmentId: string,
    event: ParsedCourierWebhookEvent,
    source: 'WEBHOOK' | 'SIMULATED_WEBHOOK',
    userId: string | null,
  ) {
    const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM shipments WHERE id = ${shipmentId}::uuid FOR UPDATE
    `;
    if (!locked) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Shipment not found',
      });
    }

    const shipment = await tx.shipment.findUnique({
      where: { id: shipmentId },
    });
    if (!shipment) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Shipment not found',
      });
    }

    const targetStatus = event.status as ShipmentStatus;
    if (
      !canTransitionShipmentStatus(
        shipment.status as unknown as SharedShipmentStatus,
        targetStatus as unknown as SharedShipmentStatus,
      )
    ) {
      throw new ConflictException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Cannot transition shipment from ${shipment.status} to ${targetStatus}`,
      });
    }

    // Idempotent duplicate delivery of current status
    if (shipment.status === targetStatus) {
      await tx.shipmentEvent.create({
        data: {
          tenant_id: shipment.tenant_id,
          shipment_id: shipment.id,
          status: targetStatus,
          source,
          notes: event.notes ?? `Duplicate ${targetStatus} event acknowledged`,
          raw_payload: event.rawPayload as Prisma.InputJsonValue,
          occurred_at: event.eventTime,
        },
      });
      return tx.shipment.findUnique({
        where: { id: shipment.id },
        include: SHIPMENT_DETAIL_INCLUDE,
      });
    }

    const now = event.eventTime;
    const expectedCod = Number(shipment.cod_expected_paisa);
    let nextCodCollected = Number(shipment.cod_collected_paisa);
    let nextCodStatus = shipment.cod_status;
    let disputeUpdate: Prisma.ShipmentUpdateInput = {};

    if (targetStatus === ShipmentStatus.DELIVERED) {
      if (expectedCod > 0) {
        nextCodCollected =
          event.codCollectedPaisa !== undefined ? event.codCollectedPaisa : expectedCod;

        if (nextCodCollected === expectedCod) {
          nextCodStatus = CodStatus.COLLECTED;
        } else {
          nextCodStatus = CodStatus.DISPUTED;
          disputeUpdate = {
            dispute_status: CodDisputeStatus.OPEN,
            dispute_reason: `COD mismatch on delivery: expected ${expectedCod} paisa, courier reported ${nextCodCollected} paisa`,
            dispute_expected_paisa: BigInt(expectedCod),
            dispute_actual_paisa: BigInt(nextCodCollected),
            dispute_opened_at: now,
            dispute_opened_by: userId,
          };
        }
      } else {
        nextCodCollected = event.codCollectedPaisa ?? 0;
        nextCodStatus = CodStatus.NOT_APPLICABLE;
      }
    } else if (targetStatus === ShipmentStatus.RETURNED) {
      nextCodCollected = 0;
      nextCodStatus = expectedCod > 0 ? CodStatus.CANCELLED : CodStatus.NOT_APPLICABLE;
    }

    await tx.shipment.update({
      where: { id: shipment.id },
      data: {
        status: targetStatus,
        cod_status: nextCodStatus,
        cod_collected_paisa: BigInt(nextCodCollected),
        ...(targetStatus === ShipmentStatus.PICKED && !shipment.picked_at
          ? { picked_at: now }
          : {}),
        ...(targetStatus === ShipmentStatus.IN_TRANSIT && !shipment.in_transit_at
          ? { in_transit_at: now }
          : {}),
        ...(targetStatus === ShipmentStatus.DELIVERED ? { delivered_at: now } : {}),
        ...(targetStatus === ShipmentStatus.RETURNED ? { returned_at: now } : {}),
        ...disputeUpdate,
      },
    });

    await tx.shipmentEvent.create({
      data: {
        tenant_id: shipment.tenant_id,
        shipment_id: shipment.id,
        status: targetStatus,
        source,
        notes: event.notes ?? `Status updated to ${targetStatus}`,
        raw_payload: event.rawPayload as Prisma.InputJsonValue,
        occurred_at: now,
      },
    });

    // Return-to-Origin (RTO): idempotently restock inventory & reverse sale/accounting
    if (
      targetStatus === ShipmentStatus.RETURNED &&
      !shipment.rto_restocked_at &&
      shipment.sale_id
    ) {
      await this.restockRtoForSaleInternal(
        tx,
        shipment.tenant_id,
        shipment.id,
        shipment.tracking_code,
        shipment.sale_id,
        userId,
        now,
      );
    }

    await tx.auditLog.create({
      data: {
        tenant_id: shipment.tenant_id,
        user_id: userId,
        action: 'SHIPMENT_STATUS_UPDATED',
        entity_type: 'Shipment',
        entity_id: shipment.id,
        old_values: { status: shipment.status, codStatus: shipment.cod_status },
        new_values: {
          status: targetStatus,
          codStatus: nextCodStatus,
          codCollectedPaisa: nextCodCollected,
          source,
        },
      },
    });

    return tx.shipment.findUnique({
      where: { id: shipment.id },
      include: SHIPMENT_DETAIL_INCLUDE,
    });
  }

  /**
   * Restocks all unreturned items of the linked Sale when a shipment returns to origin (RTO),
   * reversing customer due, posting a SaleReturn, and reversing double-entry accounting.
   */
  private async restockRtoForSaleInternal(
    tx: Prisma.TransactionClient,
    tenantId: string,
    shipmentId: string,
    trackingCode: string,
    saleId: string,
    userId: string | null,
    occurredAt: Date,
  ) {
    const [saleLock] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM sales WHERE id = ${saleId}::uuid AND tenant_id = ${tenantId}::uuid FOR UPDATE
    `;
    if (!saleLock) return;

    const sale = await tx.sale.findFirst({
      where: { id: saleId, tenant_id: tenantId },
      include: {
        items: true,
        returns: { select: { due_reversed_paisa: true } },
      },
    });
    if (!sale || sale.status === SaleStatus.VOIDED) return;

    const unreturnedItems = sale.items.filter(
      (item) => Number(item.quantity) - Number(item.returned_quantity) > 1e-9,
    );
    if (unreturnedItems.length === 0) return;

    const returnItems = unreturnedItems.map((item) => {
      const remainingQty = Number((Number(item.quantity) - Number(item.returned_quantity)).toFixed(3));
      const origQty = Number(item.quantity);
      const ratio = origQty > 0 ? remainingQty / origQty : 1;
      const vatPaisa = Math.round(Number(item.vat_paisa) * ratio);
      const totalPaisa = Math.round(Number(item.total_paisa) * ratio);

      return {
        saleItem: item,
        returnQty: remainingQty,
        unitPricePaisa: Number(item.unit_price_paisa),
        vatPaisa,
        totalPaisa,
      };
    });

    const totalReturnPaisa = returnItems.reduce((sum, r) => sum + r.totalPaisa, 0);
    const previouslyReversedDue = sale.returns.reduce(
      (sum, r) => sum + Number(r.due_reversed_paisa),
      0,
    );
    const remainingSaleDue = Math.max(0, Number(sale.due_paisa) - previouslyReversedDue);
    const dueReversedPaisa = sale.customer_id ? Math.min(remainingSaleDue, totalReturnPaisa) : 0;
    const cashRefundPaisa = totalReturnPaisa - dueReversedPaisa;

    const returnNumber = `RTO-${Date.now().toString(36).toUpperCase()}-${Math.floor(
      1000 + Math.random() * 9000,
    )}`;
    const actorUserId = userId ?? sale.cashier_id;

    const saleReturn = await tx.saleReturn.create({
      data: {
        tenant_id: tenantId,
        sale_id: sale.id,
        branch_id: sale.branch_id,
        return_number: returnNumber,
        total_paisa: BigInt(totalReturnPaisa),
        due_reversed_paisa: BigInt(dueReversedPaisa),
        cash_refund_paisa: BigInt(cashRefundPaisa),
        refund_method: 'AUTO',
        reason: `Return-to-origin (${trackingCode})`,
        created_by: actorUserId,
      },
    });

    const restockMovements: Array<{
      productId: string;
      qty: number;
      unitCostPaisa: number;
      note: string;
    }> = [];

    for (const rItem of returnItems) {
      const hasSerials =
        Array.isArray(rItem.saleItem.serial_numbers) && rItem.saleItem.serial_numbers.length > 0;
      let restoredSerials: string[] = [];

      if (hasSerials) {
        restoredSerials = await this.inventoryService.restoreSerialsOnReturnInternal(tx, {
          tenantId,
          branchId: sale.branch_id,
          saleId: sale.id,
          saleItemId: rItem.saleItem.id,
          productId: rItem.saleItem.product_id,
          requestedSerialNumbers: rItem.saleItem.serial_numbers as string[],
          returnQty: rItem.returnQty,
          eventType: SerialHistoryEventType.SALE_RETURNED,
          referenceType: 'SALE_RETURN',
          referenceId: saleReturn.id,
          notes: `RTO restock ${returnNumber} (${trackingCode})`,
          userId: actorUserId,
        });
      }

      await tx.saleReturnItem.create({
        data: {
          tenant_id: tenantId,
          sale_return_id: saleReturn.id,
          sale_item_id: rItem.saleItem.id,
          product_id: rItem.saleItem.product_id,
          quantity: new Prisma.Decimal(rItem.returnQty),
          unit_price_paisa: BigInt(rItem.unitPricePaisa),
          vat_paisa: BigInt(rItem.vatPaisa),
          total_paisa: BigInt(rItem.totalPaisa),
          serial_numbers:
            restoredSerials.length > 0
              ? (restoredSerials as unknown as Prisma.InputJsonValue)
              : Prisma.JsonNull,
        },
      });

      await tx.saleItem.update({
        where: { id: rItem.saleItem.id },
        data: {
          returned_quantity: new Prisma.Decimal(
            Number(rItem.saleItem.returned_quantity) + rItem.returnQty,
          ),
        },
      });

      const bundleComponents =
        rItem.saleItem.is_bundle && Array.isArray(rItem.saleItem.bundle_components)
          ? (rItem.saleItem.bundle_components as Array<{
              productId: string;
              componentQty: number;
              unitCostPaisa: number;
            }>)
          : [];

      if (bundleComponents.length > 0) {
        for (const comp of bundleComponents) {
          restockMovements.push({
            productId: comp.productId,
            qty: Number((rItem.returnQty * comp.componentQty).toFixed(3)),
            unitCostPaisa: comp.unitCostPaisa,
            note: `RTO restock ${returnNumber} for ${sale.invoice_number} (Bundle: ${rItem.saleItem.product_name})`,
          });
        }
      } else {
        restockMovements.push({
          productId: rItem.saleItem.product_id,
          qty: rItem.returnQty,
          unitCostPaisa: Number(rItem.saleItem.unit_cost_paisa),
          note: `RTO restock ${returnNumber} for ${sale.invoice_number} (${trackingCode})`,
        });
      }
    }

    restockMovements.sort((a, b) => a.productId.localeCompare(b.productId));
    for (const mov of restockMovements) {
      await this.inventoryService.recordMovementInternal(tx, {
        tenantId,
        branchId: sale.branch_id,
        productId: mov.productId,
        type: StockMovementType.SALE_RETURN,
        quantity: mov.qty,
        unitCostPaisa: mov.unitCostPaisa,
        referenceType: 'SALE_RETURN',
        referenceId: saleReturn.id,
        notes: mov.note,
        userId: actorUserId,
      });
    }

    if (dueReversedPaisa > 0 && sale.customer_id) {
      await this.customersService.appendLedgerEntryInternal(tx, {
        tenantId,
        customerId: sale.customer_id,
        branchId: sale.branch_id,
        type: CustomerLedgerEntryType.RETURN,
        amountPaisa: -dueReversedPaisa,
        referenceType: 'SALE_RETURN',
        referenceId: saleReturn.id,
        notes: `RTO return ${returnNumber} (${sale.invoice_number})`,
        userId: actorUserId,
      });
    }

    if (cashRefundPaisa > 0 && this.accountsService) {
      await this.accountsService.recordByPaymentMethodInternal(tx, {
        tenantId,
        branchId: sale.branch_id,
        paymentMethod: SalePaymentMethod.CASH,
        type: AccountTransactionType.SALE_REFUND,
        direction: AccountTransactionDirection.OUTFLOW,
        amountPaisa: cashRefundPaisa,
        referenceType: 'SALE_RETURN',
        referenceId: saleReturn.id,
        notes: `RTO refund ${returnNumber} (${sale.invoice_number})`,
        userId: actorUserId,
      });
    }

    if (this.accountingService) {
      const vatReturnedPaisa = returnItems.reduce((sum, r) => sum + r.vatPaisa, 0);
      const returnedCogsPaisa = returnItems.reduce(
        (sum, r) => sum + Math.round(r.returnQty * Number(r.saleItem.unit_cost_paisa)),
        0,
      );
      await this.accountingService.autoPostSaleReturnInternal(tx, {
        tenantId,
        branchId: sale.branch_id,
        saleReturnId: saleReturn.id,
        returnNumber,
        invoiceNumber: sale.invoice_number,
        returnDate: occurredAt,
        totalReturnPaisa,
        vatReturnedPaisa,
        dueReversedPaisa,
        cashRefundPaisa,
        refundMethod: SalePaymentMethod.CASH,
        returnedCogsPaisa,
        userId: actorUserId,
      });
    }

    await tx.sale.update({
      where: { id: sale.id },
      data: { status: SaleStatus.RETURNED },
    });

    await tx.shipment.update({
      where: { id: shipmentId },
      data: {
        rto_restocked_at: occurredAt,
        rto_sale_return_id: saleReturn.id,
      },
    });
  }
}
