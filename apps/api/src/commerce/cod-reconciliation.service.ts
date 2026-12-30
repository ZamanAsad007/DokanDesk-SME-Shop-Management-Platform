import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AccountTransactionDirection,
  AccountTransactionType,
  CodDisputeStatus,
  CodStatus,
  CustomerLedgerEntryType,
  Prisma,
  ShipmentStatus,
} from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { AccountsService } from '../accounts/accounts.service.js';
import { AccountingService } from '../accounting/accounting.service.js';
import { CustomersService } from '../customers/customers.service.js';
import {
  ApiErrorCode,
  CodDisputeStatus as SharedCodDisputeStatus,
  CodStatus as SharedCodStatus,
  ShipmentStatus as SharedShipmentStatus,
  calculateCodShipmentMetrics,
} from '@dokandesk/shared';
import type {
  CodReconciliationQueryInput,
  CodRemittanceQueryInput,
  CreateCodRemittanceInput,
  OpenCodDisputeInput,
  ResolveCodDisputeInput,
} from './dto/commerce.dto.js';
import { allocateCommerceNumber } from './commerce-counter.helper.js';

@Injectable()
export class CodReconciliationService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CustomersService) private readonly customersService: CustomersService,
    @Optional() @Inject(AccountsService) private readonly accountsService?: AccountsService,
    @Optional() @Inject(AccountingService) private readonly accountingService?: AccountingService,
  ) {}

  async getReconciliation(tenantId: string, query: CodReconciliationQueryInput) {
    const where: Prisma.ShipmentWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.providerCode ? { provider_code: query.providerCode.toUpperCase() } : {}),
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

    const allRows = await this.prisma.shipment.findMany({
      where,
      include: {
        branch: { select: { id: true, name: true, code: true } },
        online_order: { select: { id: true, order_number: true } },
        sale: { select: { id: true, invoice_number: true, due_paisa: true, total_paisa: true } },
      },
      orderBy: { created_at: 'desc' },
    });

    const enriched = allRows.map((row) => {
      const codExpectedPaisa = Number(row.cod_expected_paisa);
      const codCollectedPaisa = Number(row.cod_collected_paisa);
      const codRemittedPaisa = Number(row.cod_remitted_paisa);
      const courierFeePaisa = Number(row.courier_fee_paisa);

      const metrics = calculateCodShipmentMetrics({
        status: row.status as unknown as SharedShipmentStatus,
        codStatus: row.cod_status as unknown as SharedCodStatus,
        disputeStatus: row.dispute_status as unknown as SharedCodDisputeStatus,
        codExpectedPaisa,
        codCollectedPaisa,
        codRemittedPaisa,
        courierFeePaisa,
      });

      return {
        id: row.id,
        shipmentNumber: row.shipment_number,
        providerCode: row.provider_code,
        trackingCode: row.tracking_code,
        recipientName: row.recipient_name,
        recipientPhone: row.recipient_phone,
        branch: row.branch,
        onlineOrder: row.online_order
          ? { id: row.online_order.id, orderNumber: row.online_order.order_number }
          : null,
        sale: row.sale
          ? {
              id: row.sale.id,
              invoiceNumber: row.sale.invoice_number,
              duePaisa: Number(row.sale.due_paisa),
              totalPaisa: Number(row.sale.total_paisa),
            }
          : null,
        status: row.status,
        codStatus: row.cod_status,
        disputeStatus: row.dispute_status,
        disputeReason: row.dispute_reason,
        disputeResolution: row.dispute_resolution,
        codExpectedPaisa,
        codCollectedPaisa,
        codRemittedPaisa,
        courierFeePaisa,
        pendingCollectionPaisa: metrics.pendingCollectionPaisa,
        pendingRemittancePaisa: metrics.pendingRemittancePaisa,
        collectionVariancePaisa: metrics.collectionVariancePaisa,
        remittanceVariancePaisa: metrics.remittanceVariancePaisa,
        hasMismatch: metrics.hasMismatch,
        deliveredAt: row.delivered_at,
        codRemittedAt: row.cod_remitted_at,
        createdAt: row.created_at,
      };
    });

    const filtered = query.onlyMismatches
      ? enriched.filter((item) => item.hasMismatch)
      : enriched;

    const summary = filtered.reduce(
      (acc, item) => {
        acc.totalShipments += 1;
        acc.totalExpectedPaisa += item.codExpectedPaisa;
        acc.totalCollectedPaisa += item.codCollectedPaisa;
        acc.totalRemittedPaisa += item.codRemittedPaisa;
        acc.totalCourierFeePaisa += item.courierFeePaisa;
        acc.pendingCollectionPaisa += item.pendingCollectionPaisa;
        acc.pendingRemittancePaisa += item.pendingRemittancePaisa;
        acc.totalVariancePaisa += item.collectionVariancePaisa + item.remittanceVariancePaisa;
        if (item.disputeStatus === CodDisputeStatus.OPEN) {
          acc.openDisputesCount += 1;
        }
        return acc;
      },
      {
        totalShipments: 0,
        totalExpectedPaisa: 0,
        totalCollectedPaisa: 0,
        totalRemittedPaisa: 0,
        totalCourierFeePaisa: 0,
        pendingCollectionPaisa: 0,
        pendingRemittancePaisa: 0,
        totalVariancePaisa: 0,
        openDisputesCount: 0,
      },
    );

    const total = filtered.length;
    const start = (query.page - 1) * query.limit;
    const items = filtered.slice(start, start + query.limit);

    return {
      summary,
      items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async createRemittance(tenantId: string, userId: string, dto: CreateCodRemittanceInput) {
    return await this.prisma.$transaction(async (tx) => {
      const account = await tx.moneyAccount.findFirst({
        where: { id: dto.moneyAccountId, tenant_id: tenantId, is_active: true },
        select: { id: true, type: true, name: true },
      });
      if (!account) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Active money account not found in this shop',
        });
      }

      if (dto.branchId) {
        const branch = await tx.branch.findFirst({
          where: { id: dto.branchId, tenant_id: tenantId },
          select: { id: true },
        });
        if (!branch) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: 'Branch not found in this shop',
          });
        }
      }

      // Deduplicate shipment IDs in request
      const uniqueShipmentIds = new Set(dto.items.map((i) => i.shipmentId));
      if (uniqueShipmentIds.size !== dto.items.length) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Duplicate shipment IDs are not allowed in a single remittance',
        });
      }

      const sortedItems = [...dto.items].sort((a, b) =>
        a.shipmentId.localeCompare(b.shipmentId),
      );
      const remittanceNumber = await allocateCommerceNumber(tx, tenantId, 'COD_REMITTANCE', 'COD');
      const remittedAt = dto.remittedAt ?? new Date();

      let grossCodPaisa = 0;
      let totalCourierFeePaisa = 0;
      let arSettledTotalPaisa = 0;
      let resolvedBranchId = dto.branchId ?? null;

      const preparedItems: Array<{
        shipmentId: string;
        remittedPaisa: number;
        courierFeePaisa: number;
        netPaisa: number;
        saleId: string | null;
        customerId: string | null;
        branchId: string;
        newCodRemittedPaisa: number;
        codCollectedPaisa: number;
        disputeStatus: CodDisputeStatus;
      }> = [];

      for (const item of sortedItems) {
        const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM shipments
          WHERE id = ${item.shipmentId}::uuid AND tenant_id = ${tenantId}::uuid
          FOR UPDATE
        `;
        if (!locked) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: `Shipment ${item.shipmentId} not found in this shop`,
          });
        }

        const shipment = await tx.shipment.findFirst({
          where: { id: item.shipmentId, tenant_id: tenantId },
          include: {
            sale: { select: { id: true, customer_id: true } },
          },
        });
        if (!shipment) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: 'Shipment not found',
          });
        }

        if (shipment.provider_code !== dto.providerCode) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: `Shipment ${shipment.shipment_number} belongs to ${shipment.provider_code}, expected ${dto.providerCode}`,
          });
        }

        if (shipment.status !== ShipmentStatus.DELIVERED) {
          throw new ConflictException({
            code: ApiErrorCode.BAD_REQUEST,
            message: `Shipment ${shipment.shipment_number} must be DELIVERED before COD remittance (current: ${shipment.status})`,
          });
        }

        const collectedPaisa = Number(shipment.cod_collected_paisa);
        const alreadyRemittedPaisa = Number(shipment.cod_remitted_paisa);
        const remainingToRemit = collectedPaisa - alreadyRemittedPaisa;

        if (remainingToRemit <= 0) {
          throw new ConflictException({
            code: ApiErrorCode.BAD_REQUEST,
            message: `Shipment ${shipment.shipment_number} has no remaining COD balance to remit`,
          });
        }

        if (item.remittedPaisa > remainingToRemit) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: `Remitted amount (${item.remittedPaisa}) exceeds remaining collected COD (${remainingToRemit}) for ${shipment.shipment_number}`,
          });
        }

        if (item.courierFeePaisa > item.remittedPaisa) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: `Courier fee (${item.courierFeePaisa}) cannot exceed remitted COD (${item.remittedPaisa})`,
          });
        }

        const netPaisa = item.remittedPaisa - item.courierFeePaisa;
        grossCodPaisa += item.remittedPaisa;
        totalCourierFeePaisa += item.courierFeePaisa;
        if (!resolvedBranchId) {
          resolvedBranchId = shipment.branch_id;
        }

        preparedItems.push({
          shipmentId: shipment.id,
          remittedPaisa: item.remittedPaisa,
          courierFeePaisa: item.courierFeePaisa,
          netPaisa,
          saleId: shipment.sale?.id ?? null,
          customerId: shipment.sale?.customer_id ?? null,
          branchId: shipment.branch_id,
          newCodRemittedPaisa: alreadyRemittedPaisa + item.remittedPaisa,
          codCollectedPaisa: collectedPaisa,
          disputeStatus: shipment.dispute_status,
        });
      }

      const netReceivedPaisa = grossCodPaisa - totalCourierFeePaisa;

      const remittance = await tx.codRemittance.create({
        data: {
          tenant_id: tenantId,
          branch_id: resolvedBranchId,
          money_account_id: account.id,
          remittance_number: remittanceNumber,
          provider_code: dto.providerCode,
          reference_number: dto.referenceNumber ?? null,
          gross_cod_paisa: BigInt(grossCodPaisa),
          courier_fee_paisa: BigInt(totalCourierFeePaisa),
          net_received_paisa: BigInt(netReceivedPaisa),
          remitted_at: remittedAt,
          notes: dto.notes ?? null,
          created_by: userId,
          items: {
            create: preparedItems.map((pi) => ({
              tenant_id: tenantId,
              shipment_id: pi.shipmentId,
              remitted_paisa: BigInt(pi.remittedPaisa),
              courier_fee_paisa: BigInt(pi.courierFeePaisa),
              net_paisa: BigInt(pi.netPaisa),
            })),
          },
        },
        include: {
          money_account: { select: { id: true, name: true, type: true } },
          items: true,
        },
      });

      for (const pi of preparedItems) {
        const nextCodStatus =
          pi.disputeStatus === CodDisputeStatus.OPEN
            ? CodStatus.DISPUTED
            : pi.newCodRemittedPaisa >= pi.codCollectedPaisa
              ? CodStatus.REMITTED
              : CodStatus.PARTIALLY_REMITTED;

        await tx.shipment.update({
          where: { id: pi.shipmentId },
          data: {
            cod_remitted_paisa: BigInt(pi.newCodRemittedPaisa),
            ...(pi.courierFeePaisa > 0 ? { courier_fee_paisa: BigInt(pi.courierFeePaisa) } : {}),
            cod_status: nextCodStatus,
            cod_remitted_at: remittedAt,
          },
        });

        if (pi.customerId) {
          const customer = await tx.customer.findFirst({
            where: { id: pi.customerId, tenant_id: tenantId },
            select: { id: true, current_due_paisa: true },
          });
          if (customer && Number(customer.current_due_paisa) > 0) {
            const settleAmount = Math.min(pi.remittedPaisa, Number(customer.current_due_paisa));
            if (settleAmount > 0) {
              arSettledTotalPaisa += settleAmount;
              await this.customersService.appendLedgerEntryInternal(tx, {
                tenantId,
                customerId: customer.id,
                branchId: pi.branchId,
                type: CustomerLedgerEntryType.PAYMENT,
                amountPaisa: -settleAmount,
                referenceType: 'COD_REMITTANCE',
                referenceId: remittance.id,
                notes: `COD remittance ${remittanceNumber} (${dto.providerCode})`,
                userId,
              });
            }
          }
        }
      }

      if (netReceivedPaisa > 0 && this.accountsService) {
        await this.accountsService.appendTransactionInternal(tx, {
          tenantId,
          accountId: account.id,
          branchId: resolvedBranchId,
          type: AccountTransactionType.COD_REMITTANCE,
          direction: AccountTransactionDirection.INFLOW,
          amountPaisa: netReceivedPaisa,
          referenceType: 'COD_REMITTANCE',
          referenceId: remittance.id,
          notes: `COD remittance ${remittanceNumber} (${dto.providerCode})`,
          occurredAt: remittedAt,
          userId,
        });
      }

      if (this.accountingService) {
        await this.accountingService.autoPostCodRemittanceInternal(tx, {
          tenantId,
          branchId: resolvedBranchId,
          remittanceId: remittance.id,
          remittanceNumber,
          providerCode: dto.providerCode,
          remittedAt,
          moneyAccountType: account.type,
          grossCodPaisa,
          courierFeePaisa: totalCourierFeePaisa,
          netReceivedPaisa,
          arSettledPaisa: arSettledTotalPaisa,
          userId,
        });
      }

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'COD_REMITTANCE_CREATED',
          entity_type: 'CodRemittance',
          entity_id: remittance.id,
          new_values: {
            remittanceNumber,
            providerCode: dto.providerCode,
            grossCodPaisa,
            courierFeePaisa: totalCourierFeePaisa,
            netReceivedPaisa,
            shipmentCount: preparedItems.length,
          },
        },
      });

      return remittance;
    });
  }

  async listRemittances(tenantId: string, query: CodRemittanceQueryInput) {
    const where: Prisma.CodRemittanceWhereInput = {
      tenant_id: tenantId,
      ...(query.providerCode ? { provider_code: query.providerCode.toUpperCase() } : {}),
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.startDate || query.endDate
        ? {
            remitted_at: {
              ...(query.startDate ? { gte: query.startDate } : {}),
              ...(query.endDate ? { lte: query.endDate } : {}),
            },
          }
        : {}),
    };

    const [total, remittances] = await Promise.all([
      this.prisma.codRemittance.count({ where }),
      this.prisma.codRemittance.findMany({
        where,
        include: {
          branch: { select: { id: true, name: true, code: true } },
          money_account: { select: { id: true, name: true, type: true } },
          items: {
            include: {
              shipment: {
                select: { id: true, shipment_number: true, tracking_code: true },
              },
            },
          },
        },
        orderBy: { remitted_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: remittances,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async openDispute(
    tenantId: string,
    userId: string,
    shipmentId: string,
    dto: OpenCodDisputeInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      const shipment = await tx.shipment.findFirst({
        where: { id: shipmentId, tenant_id: tenantId },
      });
      if (!shipment) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Shipment not found',
        });
      }

      if (shipment.dispute_status === CodDisputeStatus.OPEN) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'A COD dispute is already open for this shipment',
        });
      }

      const expectedPaisa =
        dto.expectedPaisa !== undefined ? dto.expectedPaisa : Number(shipment.cod_expected_paisa);
      const actualPaisa =
        dto.actualPaisa !== undefined ? dto.actualPaisa : Number(shipment.cod_collected_paisa);

      const updated = await tx.shipment.update({
        where: { id: shipment.id },
        data: {
          cod_status: CodStatus.DISPUTED,
          dispute_status: CodDisputeStatus.OPEN,
          dispute_reason: dto.reason,
          dispute_expected_paisa: BigInt(expectedPaisa),
          dispute_actual_paisa: BigInt(actualPaisa),
          dispute_opened_at: new Date(),
          dispute_opened_by: userId,
          dispute_resolved_at: null,
          dispute_resolved_by: null,
          dispute_resolution: null,
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'COD_DISPUTE_OPENED',
          entity_type: 'Shipment',
          entity_id: shipment.id,
          new_values: {
            shipmentNumber: shipment.shipment_number,
            reason: dto.reason,
            expectedPaisa,
            actualPaisa,
          },
        },
      });

      return updated;
    });
  }

  async resolveDispute(
    tenantId: string,
    userId: string,
    shipmentId: string,
    dto: ResolveCodDisputeInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      const shipment = await tx.shipment.findFirst({
        where: { id: shipmentId, tenant_id: tenantId },
      });
      if (!shipment) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Shipment not found',
        });
      }

      if (shipment.dispute_status !== CodDisputeStatus.OPEN) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'No open COD dispute exists for this shipment',
        });
      }

      const nextCollected =
        dto.adjustedCollectedPaisa !== undefined
          ? dto.adjustedCollectedPaisa
          : Number(shipment.cod_collected_paisa);
      const remitted = Number(shipment.cod_remitted_paisa);

      let nextCodStatus: CodStatus;
      if (dto.markAsRemitted || (nextCollected > 0 && remitted >= nextCollected)) {
        nextCodStatus = CodStatus.REMITTED;
      } else if (remitted > 0) {
        nextCodStatus = CodStatus.PARTIALLY_REMITTED;
      } else if (nextCollected > 0) {
        nextCodStatus = CodStatus.COLLECTED;
      } else if (Number(shipment.cod_expected_paisa) > 0) {
        nextCodStatus =
          shipment.status === ShipmentStatus.RETURNED
            ? CodStatus.CANCELLED
            : CodStatus.PENDING_COLLECTION;
      } else {
        nextCodStatus = CodStatus.NOT_APPLICABLE;
      }

      const updated = await tx.shipment.update({
        where: { id: shipment.id },
        data: {
          cod_collected_paisa: BigInt(nextCollected),
          cod_status: nextCodStatus,
          dispute_status: CodDisputeStatus.RESOLVED,
          dispute_resolved_at: new Date(),
          dispute_resolved_by: userId,
          dispute_resolution: dto.resolution,
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'COD_DISPUTE_RESOLVED',
          entity_type: 'Shipment',
          entity_id: shipment.id,
          new_values: {
            shipmentNumber: shipment.shipment_number,
            resolution: dto.resolution,
            adjustedCollectedPaisa: nextCollected,
            codStatus: nextCodStatus,
          },
        },
      });

      return updated;
    });
  }
}
