import {
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import {
  Prisma,
  SerialHistoryEventType,
  SerialNumberStatus,
  StockMovementType,
  WarrantyClaimStatus,
} from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import {
  ApiErrorCode,
  WarrantyCoverageStatus,
  evaluateWarrantyStatus,
  normalizeSerialNumber,
} from '@dokandesk/shared';
import type {
  CreateWarrantyClaimInput,
  DeliverWarrantyClaimInput,
  DiagnoseWarrantyClaimInput,
  RejectWarrantyClaimInput,
  ResolveWarrantyClaimInput,
  WarrantyClaimQueryInput,
  WarrantyLookupQueryInput,
} from './dto/warranty.dto.js';

const CLAIM_DETAIL_INCLUDE = {
  branch: { select: { id: true, name: true, code: true } },
  product: {
    select: {
      id: true,
      name: true,
      sku: true,
      warranty_months: true,
      warranty_terms: true,
    },
  },
  customer: { select: { id: true, name: true, phone: true, email: true } },
  sale: { select: { id: true, invoice_number: true, created_at: true } },
  serial: {
    include: {
      history: {
        include: { branch: { select: { id: true, name: true, code: true } } },
        orderBy: { created_at: 'asc' as const },
      },
    },
  },
  replacement_serial: {
    select: { id: true, serial_number: true, status: true },
  },
} satisfies Prisma.WarrantyClaimInclude;

@Injectable()
export class WarrantyService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(InventoryService) private readonly inventoryService: InventoryService,
  ) {}

  // ================= 1. WARRANTY LOOKUP & SERIAL TIMELINE =================

  async lookupWarranty(tenantId: string, query: WarrantyLookupQueryInput) {
    const serialSearch = query.serial?.trim() ? normalizeSerialNumber(query.serial) : undefined;
    const phoneSearch = query.phone?.trim() || undefined;
    const qSearch = query.q?.trim() || undefined;

    const orFilters: Prisma.ProductSerialWhereInput[] = [];
    if (serialSearch) {
      orFilters.push({ serial_number: { contains: serialSearch, mode: 'insensitive' } });
    }
    if (phoneSearch) {
      orFilters.push({ customer: { phone: { contains: phoneSearch, mode: 'insensitive' } } });
      orFilters.push({
        warranty_claims: {
          some: { customer_phone: { contains: phoneSearch, mode: 'insensitive' } },
        },
      });
    }
    if (qSearch) {
      const normalizedQ = normalizeSerialNumber(qSearch);
      orFilters.push({ serial_number: { contains: normalizedQ, mode: 'insensitive' } });
      orFilters.push({ customer: { phone: { contains: qSearch, mode: 'insensitive' } } });
      orFilters.push({ customer: { name: { contains: qSearch, mode: 'insensitive' } } });
      orFilters.push({ sale: { invoice_number: { contains: qSearch, mode: 'insensitive' } } });
      orFilters.push({
        warranty_claims: {
          some: { customer_phone: { contains: qSearch, mode: 'insensitive' } },
        },
      });
    }

    const where: Prisma.ProductSerialWhereInput = {
      tenant_id: tenantId,
      ...(orFilters.length > 0 ? { OR: orFilters } : {}),
    };

    const [total, serials] = await Promise.all([
      this.prisma.productSerial.count({ where }),
      this.prisma.productSerial.findMany({
        where,
        include: {
          product: {
            select: {
              id: true,
              name: true,
              sku: true,
              warranty_months: true,
              warranty_terms: true,
            },
          },
          branch: { select: { id: true, name: true, code: true } },
          customer: { select: { id: true, name: true, phone: true, email: true } },
          supplier: { select: { id: true, name: true } },
          purchase_invoice: { select: { id: true, invoice_number: true, invoice_date: true } },
          sale: { select: { id: true, invoice_number: true, created_at: true } },
          warranty_claims: {
            orderBy: { created_at: 'desc' },
            include: {
              replacement_serial: { select: { id: true, serial_number: true } },
            },
          },
          history: {
            include: { branch: { select: { id: true, name: true, code: true } } },
            orderBy: { created_at: 'asc' },
          },
        },
        orderBy: [{ sold_at: 'desc' }, { created_at: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    const now = new Date();
    const items = serials.map((s) => ({
      ...s,
      warrantyEvaluation: evaluateWarrantyStatus({
        warrantyMonths: s.warranty_months > 0 ? s.warranty_months : s.product.warranty_months,
        warrantyStartAt: s.warranty_start_at,
        warrantyEndAt: s.warranty_end_at,
        asOf: now,
      }),
    }));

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

  async getSerialTimeline(tenantId: string, serialNumber: string) {
    const normalized = normalizeSerialNumber(serialNumber);
    const serial = await this.prisma.productSerial.findFirst({
      where: { tenant_id: tenantId, serial_number: normalized },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            sku: true,
            warranty_months: true,
            warranty_terms: true,
          },
        },
        branch: { select: { id: true, name: true, code: true } },
        customer: { select: { id: true, name: true, phone: true, email: true } },
        supplier: { select: { id: true, name: true } },
        purchase_invoice: { select: { id: true, invoice_number: true, invoice_date: true } },
        sale: { select: { id: true, invoice_number: true, created_at: true } },
        warranty_claims: {
          orderBy: { created_at: 'desc' },
          include: {
            replacement_serial: { select: { id: true, serial_number: true } },
          },
        },
        history: {
          include: { branch: { select: { id: true, name: true, code: true } } },
          orderBy: { created_at: 'asc' },
        },
      },
    });

    if (!serial) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: `Serial/IMEI '${normalized}' not found`,
      });
    }

    return {
      ...serial,
      warrantyEvaluation: evaluateWarrantyStatus({
        warrantyMonths:
          serial.warranty_months > 0 ? serial.warranty_months : serial.product.warranty_months,
        warrantyStartAt: serial.warranty_start_at,
        warrantyEndAt: serial.warranty_end_at,
      }),
    };
  }

  // ================= 2. WARRANTY CLAIMS WORKFLOW =================

  async listClaims(tenantId: string, query: WarrantyClaimQueryInput) {
    const where: Prisma.WarrantyClaimWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { claim_number: { contains: query.search, mode: 'insensitive' } },
              { serial: { serial_number: { contains: query.search, mode: 'insensitive' } } },
              { customer_name: { contains: query.search, mode: 'insensitive' } },
              { customer_phone: { contains: query.search, mode: 'insensitive' } },
              { product: { name: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.warrantyClaim.count({ where }),
      this.prisma.warrantyClaim.findMany({
        where,
        include: {
          branch: { select: { id: true, name: true, code: true } },
          product: { select: { id: true, name: true, sku: true, warranty_months: true } },
          customer: { select: { id: true, name: true, phone: true } },
          sale: { select: { id: true, invoice_number: true } },
          serial: {
            select: {
              id: true,
              serial_number: true,
              status: true,
              warranty_start_at: true,
              warranty_end_at: true,
            },
          },
          replacement_serial: { select: { id: true, serial_number: true } },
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

  async getClaimById(tenantId: string, claimId: string) {
    const claim = await this.prisma.warrantyClaim.findFirst({
      where: { id: claimId, tenant_id: tenantId },
      include: CLAIM_DETAIL_INCLUDE,
    });
    if (!claim) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Warranty claim not found',
      });
    }
    return claim;
  }

  async createClaim(tenantId: string, userId: string, dto: CreateWarrantyClaimInput) {
    const normalizedSerial = normalizeSerialNumber(dto.serialNumber);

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

      const [serialRow] = await tx.$queryRaw<
        Array<{
          id: string;
          serial_number: string;
          product_id: string;
          status: SerialNumberStatus;
          sale_id: string | null;
          customer_id: string | null;
          warranty_months: number;
          warranty_start_at: Date | null;
          warranty_end_at: Date | null;
        }>
      >`
        SELECT id, serial_number, product_id, status, sale_id, customer_id,
               warranty_months, warranty_start_at, warranty_end_at
        FROM product_serials
        WHERE tenant_id = ${tenantId}::uuid AND serial_number = ${normalizedSerial}
        FOR UPDATE
      `;

      if (!serialRow) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: `Serial/IMEI '${normalizedSerial}' not found`,
        });
      }

      if (serialRow.status !== SerialNumberStatus.SOLD) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Warranty claims can only be opened for SOLD serials (current status: ${serialRow.status})`,
        });
      }

      const existingActiveClaim = await tx.warrantyClaim.findFirst({
        where: {
          tenant_id: tenantId,
          serial_id: serialRow.id,
          status: {
            in: [
              WarrantyClaimStatus.RECEIVED,
              WarrantyClaimStatus.DIAGNOSED,
              WarrantyClaimStatus.REPAIRED,
            ],
          },
        },
        select: { id: true, claim_number: true },
      });

      if (existingActiveClaim) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `An active warranty claim (${existingActiveClaim.claim_number}) already exists for this serial`,
        });
      }

      const [product, customer] = await Promise.all([
        tx.product.findFirst({
          where: { id: serialRow.product_id, tenant_id: tenantId },
          select: { id: true, warranty_months: true },
        }),
        serialRow.customer_id
          ? tx.customer.findFirst({
              where: { id: serialRow.customer_id, tenant_id: tenantId },
              select: { id: true, name: true, phone: true },
            })
          : Promise.resolve(null),
      ]);

      const effectiveWarrantyMonths =
        serialRow.warranty_months > 0 ? serialRow.warranty_months : (product?.warranty_months ?? 0);
      const evaluation = evaluateWarrantyStatus({
        warrantyMonths: effectiveWarrantyMonths,
        warrantyStartAt: serialRow.warranty_start_at,
        warrantyEndAt: serialRow.warranty_end_at,
      });
      const isUnderWarranty = evaluation.status === WarrantyCoverageStatus.ACTIVE;

      const claimNumber = `WC-${Date.now().toString(36).toUpperCase()}-${Math.floor(
        1000 + Math.random() * 9000,
      )}`;

      const claim = await tx.warrantyClaim.create({
        data: {
          tenant_id: tenantId,
          branch_id: dto.branchId,
          claim_number: claimNumber,
          serial_id: serialRow.id,
          product_id: serialRow.product_id,
          customer_id: serialRow.customer_id,
          sale_id: serialRow.sale_id,
          status: WarrantyClaimStatus.RECEIVED,
          is_under_warranty: isUnderWarranty,
          customer_name: dto.customerName?.trim() || customer?.name || null,
          customer_phone: dto.customerPhone?.trim() || customer?.phone || null,
          issue_description: dto.issueDescription,
          received_by: userId,
        },
      });

      await tx.productSerial.update({
        where: { id: serialRow.id },
        data: { status: SerialNumberStatus.IN_CLAIM },
      });

      await tx.serialHistory.create({
        data: {
          tenant_id: tenantId,
          serial_id: serialRow.id,
          product_id: serialRow.product_id,
          branch_id: dto.branchId,
          event_type: SerialHistoryEventType.CLAIM_RECEIVED,
          reference_type: 'WARRANTY_CLAIM',
          reference_id: claim.id,
          customer_id: serialRow.customer_id,
          notes: dto.issueDescription,
          metadata: {
            claimNumber,
            isUnderWarranty,
            warrantyStatus: evaluation.status,
          } as Prisma.InputJsonValue,
          created_by: userId,
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'WARRANTY_CLAIM_CREATED',
          entity_type: 'WarrantyClaim',
          entity_id: claim.id,
          new_values: { claimNumber, serialNumber: normalizedSerial, isUnderWarranty },
        },
      });

      return await tx.warrantyClaim.findUnique({
        where: { id: claim.id },
        include: CLAIM_DETAIL_INCLUDE,
      });
    });
  }

  async diagnoseClaim(
    tenantId: string,
    userId: string,
    claimId: string,
    dto: DiagnoseWarrantyClaimInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      const claim = await this.lockClaimForUpdate(tx, tenantId, claimId);
      if (
        claim.status !== WarrantyClaimStatus.RECEIVED &&
        claim.status !== WarrantyClaimStatus.DIAGNOSED
      ) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Cannot diagnose claim in ${claim.status} status`,
        });
      }

      await tx.warrantyClaim.update({
        where: { id: claim.id },
        data: {
          status: WarrantyClaimStatus.DIAGNOSED,
          diagnosis_notes: dto.diagnosisNotes,
          repair_cost_paisa: BigInt(dto.repairCostPaisa),
          parts_cost_paisa: BigInt(dto.partsCostPaisa),
          customer_charge_paisa: BigInt(dto.customerChargePaisa),
          diagnosed_at: new Date(),
          updated_by: userId,
        },
      });

      await tx.serialHistory.create({
        data: {
          tenant_id: tenantId,
          serial_id: claim.serial_id,
          product_id: claim.product_id,
          branch_id: claim.branch_id,
          event_type: SerialHistoryEventType.CLAIM_DIAGNOSED,
          reference_type: 'WARRANTY_CLAIM',
          reference_id: claim.id,
          customer_id: claim.customer_id,
          notes: dto.diagnosisNotes,
          metadata: {
            claimNumber: claim.claim_number,
            repairCostPaisa: dto.repairCostPaisa,
            partsCostPaisa: dto.partsCostPaisa,
            customerChargePaisa: dto.customerChargePaisa,
          } as Prisma.InputJsonValue,
          created_by: userId,
        },
      });

      return await tx.warrantyClaim.findUnique({
        where: { id: claim.id },
        include: CLAIM_DETAIL_INCLUDE,
      });
    });
  }

  async resolveClaim(
    tenantId: string,
    userId: string,
    claimId: string,
    dto: ResolveWarrantyClaimInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      const claim = await this.lockClaimForUpdate(tx, tenantId, claimId);
      if (
        claim.status !== WarrantyClaimStatus.RECEIVED &&
        claim.status !== WarrantyClaimStatus.DIAGNOSED
      ) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Cannot resolve claim in ${claim.status} status`,
        });
      }

      const originalSerial = await tx.productSerial.findUnique({
        where: { id: claim.serial_id },
      });
      if (!originalSerial) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Claimed serial record not found',
        });
      }

      let replacementSerialId: string | null = null;
      let replacementSerialNumber: string | null = null;

      if (dto.resolutionType === 'REPLACED') {
        const reqReplacement = normalizeSerialNumber(dto.replacementSerialNumber ?? '');
        if (!reqReplacement) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: 'Replacement serial number is required when resolving as REPLACED',
          });
        }
        if (reqReplacement === originalSerial.serial_number) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: 'Replacement serial cannot be the same as the defective serial',
          });
        }

        const [replacement] = await this.inventoryService.lockAndValidateInStockSerials(tx, {
          tenantId,
          branchId: claim.branch_id,
          productId: claim.product_id,
          serialNumbers: [reqReplacement],
        });

        // Deduct 1 unit of physical stock for the warranty replacement unit leaving inventory
        await this.inventoryService.recordMovementInternal(tx, {
          tenantId,
          branchId: claim.branch_id,
          productId: claim.product_id,
          type: StockMovementType.DAMAGE,
          quantity: -1,
          referenceType: 'WARRANTY_CLAIM',
          referenceId: claim.id,
          notes: `Warranty replacement (${reqReplacement} replacing ${originalSerial.serial_number}) for ${claim.claim_number}`,
          userId,
        });

        await tx.productSerial.update({
          where: { id: originalSerial.id },
          data: { status: SerialNumberStatus.REPLACED },
        });

        await tx.productSerial.update({
          where: { id: replacement.id },
          data: {
            status: SerialNumberStatus.SOLD,
            sale_id: originalSerial.sale_id,
            customer_id: originalSerial.customer_id,
            sold_at: originalSerial.sold_at ?? new Date(),
            warranty_months: originalSerial.warranty_months,
            warranty_start_at: originalSerial.warranty_start_at,
            warranty_end_at: originalSerial.warranty_end_at,
          },
        });

        await tx.serialHistory.create({
          data: {
            tenant_id: tenantId,
            serial_id: replacement.id,
            product_id: claim.product_id,
            branch_id: claim.branch_id,
            event_type: SerialHistoryEventType.SOLD,
            reference_type: 'WARRANTY_CLAIM',
            reference_id: claim.id,
            customer_id: originalSerial.customer_id,
            notes: `Issued as warranty replacement for ${originalSerial.serial_number} (${claim.claim_number})`,
            metadata: {
              claimNumber: claim.claim_number,
              replacedSerialNumber: originalSerial.serial_number,
            } as Prisma.InputJsonValue,
            created_by: userId,
          },
        });

        replacementSerialId = replacement.id;
        replacementSerialNumber = replacement.serial_number;
      }

      const nextStatus =
        dto.resolutionType === 'REPLACED'
          ? WarrantyClaimStatus.REPLACED
          : WarrantyClaimStatus.REPAIRED;
      const historyEvent =
        dto.resolutionType === 'REPLACED'
          ? SerialHistoryEventType.CLAIM_REPLACED
          : SerialHistoryEventType.CLAIM_REPAIRED;

      await tx.warrantyClaim.update({
        where: { id: claim.id },
        data: {
          status: nextStatus,
          replacement_serial_id: replacementSerialId,
          resolution_notes: dto.resolutionNotes,
          ...(dto.repairCostPaisa !== undefined
            ? { repair_cost_paisa: BigInt(dto.repairCostPaisa) }
            : {}),
          ...(dto.partsCostPaisa !== undefined
            ? { parts_cost_paisa: BigInt(dto.partsCostPaisa) }
            : {}),
          ...(dto.customerChargePaisa !== undefined
            ? { customer_charge_paisa: BigInt(dto.customerChargePaisa) }
            : {}),
          resolved_at: new Date(),
          updated_by: userId,
        },
      });

      await tx.serialHistory.create({
        data: {
          tenant_id: tenantId,
          serial_id: claim.serial_id,
          product_id: claim.product_id,
          branch_id: claim.branch_id,
          event_type: historyEvent,
          reference_type: 'WARRANTY_CLAIM',
          reference_id: claim.id,
          customer_id: claim.customer_id,
          notes: dto.resolutionNotes,
          metadata: {
            claimNumber: claim.claim_number,
            replacementSerialNumber,
            repairCostPaisa: dto.repairCostPaisa ?? Number(claim.repair_cost_paisa),
            partsCostPaisa: dto.partsCostPaisa ?? Number(claim.parts_cost_paisa),
            customerChargePaisa: dto.customerChargePaisa ?? Number(claim.customer_charge_paisa),
          } as Prisma.InputJsonValue,
          created_by: userId,
        },
      });

      return await tx.warrantyClaim.findUnique({
        where: { id: claim.id },
        include: CLAIM_DETAIL_INCLUDE,
      });
    });
  }

  async deliverClaim(
    tenantId: string,
    userId: string,
    claimId: string,
    dto: DeliverWarrantyClaimInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      const claim = await this.lockClaimForUpdate(tx, tenantId, claimId);
      if (
        claim.status !== WarrantyClaimStatus.REPAIRED &&
        claim.status !== WarrantyClaimStatus.REPLACED &&
        claim.status !== WarrantyClaimStatus.REJECTED
      ) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Claim must be REPAIRED, REPLACED, or REJECTED before delivery (current: ${claim.status})`,
        });
      }

      const originalSerial = await tx.productSerial.findUnique({
        where: { id: claim.serial_id },
        select: { id: true, status: true },
      });

      if (originalSerial && originalSerial.status === SerialNumberStatus.IN_CLAIM) {
        await tx.productSerial.update({
          where: { id: originalSerial.id },
          data: { status: SerialNumberStatus.SOLD },
        });
      }

      await tx.warrantyClaim.update({
        where: { id: claim.id },
        data: {
          status: WarrantyClaimStatus.DELIVERED,
          delivered_at: new Date(),
          ...(dto.resolutionNotes ? { resolution_notes: dto.resolutionNotes } : {}),
          ...(dto.customerChargePaisa !== undefined
            ? { customer_charge_paisa: BigInt(dto.customerChargePaisa) }
            : {}),
          updated_by: userId,
        },
      });

      await tx.serialHistory.create({
        data: {
          tenant_id: tenantId,
          serial_id: claim.serial_id,
          product_id: claim.product_id,
          branch_id: claim.branch_id,
          event_type: SerialHistoryEventType.CLAIM_DELIVERED,
          reference_type: 'WARRANTY_CLAIM',
          reference_id: claim.id,
          customer_id: claim.customer_id,
          notes: dto.resolutionNotes ?? `Claim ${claim.claim_number} delivered to customer`,
          metadata: {
            claimNumber: claim.claim_number,
            previousStatus: claim.status,
          } as Prisma.InputJsonValue,
          created_by: userId,
        },
      });

      return await tx.warrantyClaim.findUnique({
        where: { id: claim.id },
        include: CLAIM_DETAIL_INCLUDE,
      });
    });
  }

  async rejectClaim(
    tenantId: string,
    userId: string,
    claimId: string,
    dto: RejectWarrantyClaimInput,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      const claim = await this.lockClaimForUpdate(tx, tenantId, claimId);
      if (
        claim.status !== WarrantyClaimStatus.RECEIVED &&
        claim.status !== WarrantyClaimStatus.DIAGNOSED
      ) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Cannot reject claim in ${claim.status} status`,
        });
      }

      await tx.warrantyClaim.update({
        where: { id: claim.id },
        data: {
          status: WarrantyClaimStatus.REJECTED,
          resolution_notes: dto.resolutionNotes,
          resolved_at: new Date(),
          updated_by: userId,
        },
      });

      await tx.serialHistory.create({
        data: {
          tenant_id: tenantId,
          serial_id: claim.serial_id,
          product_id: claim.product_id,
          branch_id: claim.branch_id,
          event_type: SerialHistoryEventType.CLAIM_REJECTED,
          reference_type: 'WARRANTY_CLAIM',
          reference_id: claim.id,
          customer_id: claim.customer_id,
          notes: dto.resolutionNotes,
          metadata: { claimNumber: claim.claim_number } as Prisma.InputJsonValue,
          created_by: userId,
        },
      });

      return await tx.warrantyClaim.findUnique({
        where: { id: claim.id },
        include: CLAIM_DETAIL_INCLUDE,
      });
    });
  }

  private async lockClaimForUpdate(
    tx: Prisma.TransactionClient,
    tenantId: string,
    claimId: string,
  ) {
    const [row] = await tx.$queryRaw<
      Array<{
        id: string;
        claim_number: string;
        serial_id: string;
        product_id: string;
        branch_id: string;
        customer_id: string | null;
        sale_id: string | null;
        status: WarrantyClaimStatus;
        repair_cost_paisa: bigint;
        parts_cost_paisa: bigint;
        customer_charge_paisa: bigint;
      }>
    >`
      SELECT id, claim_number, serial_id, product_id, branch_id, customer_id, sale_id,
             status, repair_cost_paisa, parts_cost_paisa, customer_charge_paisa
      FROM warranty_claims
      WHERE id = ${claimId}::uuid AND tenant_id = ${tenantId}::uuid
      FOR UPDATE
    `;

    if (!row) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Warranty claim not found',
      });
    }

    return row;
  }
}
