import {
  Injectable,
  Inject,
  Optional,
  NotFoundException,
  BadRequestException,
  ConflictException,
  OnModuleInit,
} from '@nestjs/common';
import {
  AccountTransactionDirection,
  AccountTransactionType,
  CustomerLedgerEntryType,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { AccountsService } from '../accounts/accounts.service.js';
import { AccountingService } from '../accounting/accounting.service.js';
import {
  ApiErrorCode,
  checkCustomerCreditLimit,
  validateCustomerPaymentCollection,
  calculateCustomerDueAging,
} from '@dokandesk/shared';
import type {
  CreateCustomerDto,
  UpdateCustomerDto,
  CustomerQueryInput,
  CollectPaymentBodyDto,
  CustomerPaymentQueryInput,
  CustomerLedgerQueryInput,
  CreateCustomerLedgerAdjustmentDto,
  CustomerStatementQueryInput,
  CustomerAgingQueryInput,
} from './dto/customers.dto.js';
import {
  CustomerStatementPdfService,
  CustomerStatementPdfData,
} from './services/customer-statement-pdf.service.js';

export interface AppendCustomerLedgerParams {
  tenantId: string;
  customerId: string;
  branchId?: string | null;
  type: CustomerLedgerEntryType;
  amountPaisa: number;
  referenceType?: string | null;
  referenceId?: string | null;
  parentEntryId?: string | null;
  dueDate?: Date | null;
  notes?: string | null;
  userId?: string | null;
}

@Injectable()
export class CustomersService implements OnModuleInit {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(CustomerStatementPdfService)
    private readonly statementPdfService: CustomerStatementPdfService,
    @Optional() @Inject(AccountsService) private readonly accountsService?: AccountsService,
    @Optional() @Inject(AccountingService) private readonly accountingService?: AccountingService,
  ) {}

  async onModuleInit(): Promise<void> {
    // Ensure append-only DB trigger on customer_ledger (Invariant 7 / ADR 004)
    try {
      await this.prisma.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION prevent_customer_ledger_mutation()
        RETURNS TRIGGER AS $$
        BEGIN
          RAISE EXCEPTION 'customer_ledger is append-only: updates and deletes are forbidden';
        END;
        $$ LANGUAGE plpgsql;
      `);
      await this.prisma.$executeRawUnsafe(`
        DROP TRIGGER IF EXISTS trg_customer_ledger_append_only ON customer_ledger;
      `);
      await this.prisma.$executeRawUnsafe(`
        CREATE TRIGGER trg_customer_ledger_append_only
        BEFORE UPDATE OR DELETE ON customer_ledger
        FOR EACH ROW
        EXECUTE FUNCTION prevent_customer_ledger_mutation();
      `);
    } catch {
      // Non-blocking for environments that manage DB triggers externally
    }
  }

  // ================= 1. CUSTOMERS CRUD =================

  async createCustomer(tenantId: string, userId: string, dto: CreateCustomerDto) {
    const normalizedPhone = dto.phone?.trim() || null;

    if (normalizedPhone) {
      const existing = await this.prisma.customer.findFirst({
        where: { tenant_id: tenantId, phone: normalizedPhone },
      });

      if (existing) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Customer with phone "${normalizedPhone}" already exists`,
        });
      }
    }

    const openingDuePaisa = BigInt(dto.openingDuePaisa ?? 0);
    const creditLimitPaisa =
      dto.creditLimitPaisa !== null && dto.creditLimitPaisa !== undefined
        ? BigInt(dto.creditLimitPaisa)
        : null;

    if (dto.customerGroupId) {
      await this.assertCustomerGroupInTenant(tenantId, dto.customerGroupId);
    }

    return await this.prisma.$transaction(async (tx) => {
      const customer = await tx.customer.create({
        data: {
          tenant_id: tenantId,
          name: dto.name,
          phone: normalizedPhone,
          email: dto.email?.trim() || null,
          address: dto.address?.trim() || null,
          notes: dto.notes?.trim() || null,
          customer_group_id: dto.customerGroupId ?? null,
          credit_terms_days: dto.creditTermsDays ?? null,
          credit_limit_paisa: creditLimitPaisa,
          opening_due_paisa: openingDuePaisa,
          current_due_paisa: openingDuePaisa,
          created_by: userId,
        },
        include: {
          customer_group: {
            select: { id: true, name: true, code: true, default_credit_terms_days: true },
          },
        },
      });

      if (openingDuePaisa !== 0n) {
        await tx.customerLedger.create({
          data: {
            tenant_id: tenantId,
            customer_id: customer.id,
            type: CustomerLedgerEntryType.ADJUSTMENT,
            amount_paisa: openingDuePaisa,
            balance_after_paisa: openingDuePaisa,
            reference_type: 'OPENING_BALANCE',
            reference_id: customer.id,
            notes: 'Initial customer opening due balance',
            created_by: userId,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'CUSTOMER_CREATED',
          entity_type: 'Customer',
          entity_id: customer.id,
          new_values: {
            name: customer.name,
            phone: customer.phone,
            creditLimitPaisa:
              customer.credit_limit_paisa !== null ? Number(customer.credit_limit_paisa) : null,
            openingDuePaisa: Number(customer.opening_due_paisa),
          },
        },
      });

      return customer;
    });
  }

  async listCustomers(tenantId: string, query: CustomerQueryInput) {
    const where: Prisma.CustomerWhereInput = {
      tenant_id: tenantId,
      ...(query.isActive !== undefined ? { is_active: query.isActive } : {}),
      ...(query.customerGroupId ? { customer_group_id: query.customerGroupId } : {}),
      ...(query.hasDue !== undefined
        ? { current_due_paisa: query.hasDue ? { gt: 0n } : { lte: 0n } }
        : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { phone: { contains: query.search, mode: 'insensitive' } },
              { email: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, customers] = await Promise.all([
      this.prisma.customer.count({ where }),
      this.prisma.customer.findMany({
        where,
        include: {
          customer_group: {
            select: { id: true, name: true, code: true, default_credit_terms_days: true },
          },
        },
        orderBy: { name: 'asc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: customers,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getCustomerById(tenantId: string, customerId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, tenant_id: tenantId },
      include: {
        customer_group: {
          select: { id: true, name: true, code: true, default_credit_terms_days: true },
        },
      },
    });

    if (!customer) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Customer not found',
      });
    }

    return customer;
  }

  async updateCustomer(
    tenantId: string,
    userId: string,
    customerId: string,
    dto: UpdateCustomerDto,
  ) {
    const existing = await this.getCustomerById(tenantId, customerId);
    const normalizedPhone =
      dto.phone === undefined ? undefined : dto.phone?.trim() ? dto.phone.trim() : null;

    if (normalizedPhone) {
      const conflict = await this.prisma.customer.findFirst({
        where: {
          tenant_id: tenantId,
          phone: normalizedPhone,
          id: { not: customerId },
        },
      });

      if (conflict) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Customer with phone "${normalizedPhone}" already exists`,
        });
      }
    }

    if (dto.customerGroupId) {
      await this.assertCustomerGroupInTenant(tenantId, dto.customerGroupId);
    }

    const updated = await this.prisma.customer.update({
      where: { id: customerId },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(normalizedPhone !== undefined ? { phone: normalizedPhone } : {}),
        ...(dto.email !== undefined ? { email: dto.email?.trim() || null } : {}),
        ...(dto.address !== undefined ? { address: dto.address?.trim() || null } : {}),
        ...(dto.notes !== undefined ? { notes: dto.notes?.trim() || null } : {}),
        ...(dto.customerGroupId !== undefined ? { customer_group_id: dto.customerGroupId } : {}),
        ...(dto.creditTermsDays !== undefined ? { credit_terms_days: dto.creditTermsDays } : {}),
        ...(dto.creditLimitPaisa !== undefined
          ? {
              credit_limit_paisa:
                dto.creditLimitPaisa !== null ? BigInt(dto.creditLimitPaisa) : null,
            }
          : {}),
        ...(dto.isActive !== undefined ? { is_active: dto.isActive } : {}),
      },
      include: {
        customer_group: {
          select: { id: true, name: true, code: true, default_credit_terms_days: true },
        },
      },
    });

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'CUSTOMER_UPDATED',
        entity_type: 'Customer',
        entity_id: customerId,
        old_values: {
          name: existing.name,
          phone: existing.phone,
          creditLimitPaisa:
            existing.credit_limit_paisa !== null ? Number(existing.credit_limit_paisa) : null,
          isActive: existing.is_active,
        },
        new_values: {
          name: updated.name,
          phone: updated.phone,
          creditLimitPaisa:
            updated.credit_limit_paisa !== null ? Number(updated.credit_limit_paisa) : null,
          isActive: updated.is_active,
        },
      },
    });

    return updated;
  }

  async deleteCustomer(tenantId: string, userId: string, customerId: string) {
    const customer = await this.getCustomerById(tenantId, customerId);

    const [ledgerCount, paymentCount] = await Promise.all([
      this.prisma.customerLedger.count({
        where: { tenant_id: tenantId, customer_id: customerId },
      }),
      this.prisma.customerPayment.count({
        where: { tenant_id: tenantId, customer_id: customerId },
      }),
    ]);

    if (ledgerCount > 0 || paymentCount > 0 || customer.current_due_paisa !== 0n) {
      const deactivated = await this.prisma.customer.update({
        where: { id: customerId },
        data: { is_active: false },
      });

      await this.prisma.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'CUSTOMER_DEACTIVATED',
          entity_type: 'Customer',
          entity_id: customerId,
        },
      });

      return deactivated;
    }

    const deleted = await this.prisma.customer.delete({
      where: { id: customerId },
    });

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'CUSTOMER_DELETED',
        entity_type: 'Customer',
        entity_id: customerId,
      },
    });

    return deleted;
  }

  // ================= 2. INTERNAL LEDGER HELPER (CROSS-MODULE SAFE) =================

  /**
   * Appends a ledger entry and updates the customer's cached `current_due_paisa` inside
   * an existing transaction with a `FOR UPDATE` row lock. Enforces credit limits on `SALE_DUE`.
   */
  async appendLedgerEntryInternal(
    tx: Prisma.TransactionClient,
    params: AppendCustomerLedgerParams,
  ) {
    const [customerRow] = await tx.$queryRaw<
      Array<{
        id: string;
        current_due_paisa: string;
        credit_limit_paisa: string | null;
        is_active: boolean;
      }>
    >`
      SELECT id, current_due_paisa, credit_limit_paisa, is_active
      FROM customers
      WHERE id = ${params.customerId}::uuid AND tenant_id = ${params.tenantId}::uuid
      FOR UPDATE
    `;

    if (!customerRow) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Customer not found for this tenant',
      });
    }

    const currentDuePaisa = BigInt(customerRow.current_due_paisa);
    const creditLimitPaisa =
      customerRow.credit_limit_paisa !== null ? Number(customerRow.credit_limit_paisa) : null;

    if (params.type === CustomerLedgerEntryType.SALE_DUE && params.amountPaisa > 0) {
      const limitCheck = checkCustomerCreditLimit({
        currentDuePaisa: Number(currentDuePaisa),
        creditLimitPaisa,
        additionalDuePaisa: params.amountPaisa,
      });

      if (!limitCheck.allowed) {
        throw new BadRequestException({
          code: ApiErrorCode.CREDIT_LIMIT_EXCEEDED,
          message: `Customer credit limit exceeded by ${limitCheck.exceededByPaisa} paisa`,
          details: {
            currentDuePaisa: Number(currentDuePaisa),
            creditLimitPaisa,
            additionalDuePaisa: params.amountPaisa,
            projectedDuePaisa: limitCheck.projectedDuePaisa,
            exceededByPaisa: limitCheck.exceededByPaisa,
          },
        });
      }
    }

    const deltaPaisa = BigInt(params.amountPaisa);
    const balanceAfterPaisa = currentDuePaisa + deltaPaisa;

    const entry = await tx.customerLedger.create({
      data: {
        tenant_id: params.tenantId,
        customer_id: params.customerId,
        branch_id: params.branchId ?? null,
        type: params.type,
        amount_paisa: deltaPaisa,
        balance_after_paisa: balanceAfterPaisa,
        reference_type: params.referenceType ?? null,
        reference_id: params.referenceId ?? null,
        parent_entry_id: params.parentEntryId ?? null,
        due_date: params.dueDate ?? null,
        notes: params.notes ?? null,
        created_by: params.userId ?? null,
      },
    });

    const customer = await tx.customer.update({
      where: { id: params.customerId },
      data: { current_due_paisa: balanceAfterPaisa },
    });

    return { entry, customer };
  }

  // ================= 3. LEDGER QUERIES & ADJUSTMENTS =================

  async getCustomerLedger(tenantId: string, customerId: string, query: CustomerLedgerQueryInput) {
    await this.getCustomerById(tenantId, customerId);

    const where: Prisma.CustomerLedgerWhereInput = {
      tenant_id: tenantId,
      customer_id: customerId,
      ...(query.type ? { type: query.type } : {}),
      ...(query.startDate || query.endDate
        ? {
            created_at: {
              ...(query.startDate ? { gte: query.startDate } : {}),
              ...(query.endDate ? { lte: query.endDate } : {}),
            },
          }
        : {}),
    };

    const [total, entries] = await Promise.all([
      this.prisma.customerLedger.count({ where }),
      this.prisma.customerLedger.findMany({
        where,
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: entries,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async createAdjustment(
    tenantId: string,
    userId: string,
    customerId: string,
    dto: CreateCustomerLedgerAdjustmentDto,
  ) {
    await this.getCustomerById(tenantId, customerId);

    if (dto.branchId) {
      await this.assertBranchInTenant(tenantId, dto.branchId);
    }

    if (dto.parentEntryId) {
      const parentEntry = await this.prisma.customerLedger.findFirst({
        where: {
          id: dto.parentEntryId,
          tenant_id: tenantId,
          customer_id: customerId,
        },
      });
      if (!parentEntry) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Referenced parent ledger entry not found for this customer',
        });
      }
    }

    return await this.prisma.$transaction(async (tx) => {
      const result = await this.appendLedgerEntryInternal(tx, {
        tenantId,
        customerId,
        branchId: dto.branchId ?? null,
        type: CustomerLedgerEntryType.ADJUSTMENT,
        amountPaisa: dto.amountPaisa,
        referenceType: dto.parentEntryId ? 'COMPENSATING_ADJUSTMENT' : 'MANUAL_ADJUSTMENT',
        referenceId: dto.parentEntryId ?? customerId,
        parentEntryId: dto.parentEntryId ?? null,
        notes: dto.notes,
        userId,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'CUSTOMER_LEDGER_ADJUSTED',
          entity_type: 'CustomerLedger',
          entity_id: result.entry.id,
          new_values: {
            customerId,
            amountPaisa: dto.amountPaisa,
            parentEntryId: dto.parentEntryId ?? null,
            balanceAfterPaisa: Number(result.entry.balance_after_paisa),
          },
        },
      });

      return result;
    });
  }

  // ================= 4. PAYMENT COLLECTION =================

  async collectPayment(
    tenantId: string,
    userId: string,
    customerId: string,
    dto: CollectPaymentBodyDto,
  ) {
    await this.getCustomerById(tenantId, customerId);

    if (dto.branchId) {
      await this.assertBranchInTenant(tenantId, dto.branchId);
    }

    const receiptNumber =
      dto.receiptNumber?.trim() ||
      `RCPT-${Date.now().toString(36).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;

    const existingReceipt = await this.prisma.customerPayment.findFirst({
      where: { tenant_id: tenantId, receipt_number: receiptNumber },
    });
    if (existingReceipt) {
      throw new ConflictException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Receipt number "${receiptNumber}" already exists`,
      });
    }

    return await this.prisma.$transaction(async (tx) => {
      // Lock customer row FOR UPDATE to prevent concurrent overpayment races
      const [customerRow] = await tx.$queryRaw<Array<{ id: string; current_due_paisa: string }>>`
        SELECT id, current_due_paisa
        FROM customers
        WHERE id = ${customerId}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `;

      if (!customerRow) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Customer not found for this tenant',
        });
      }

      const currentDuePaisa = Number(customerRow.current_due_paisa);
      const validation = validateCustomerPaymentCollection({
        currentDuePaisa,
        paymentAmountPaisa: dto.amountPaisa,
        isAdvance: dto.isAdvance,
      });

      if (!validation.allowed) {
        throw new BadRequestException({
          code: ApiErrorCode.INVALID_PAYMENT_SUM,
          message: validation.reason ?? 'Invalid payment collection amount',
          details: {
            currentDuePaisa,
            paymentAmountPaisa: dto.amountPaisa,
            isAdvance: dto.isAdvance,
            excessAmountPaisa: validation.excessAmountPaisa,
          },
        });
      }

      const paymentAmountBigInt = BigInt(dto.amountPaisa);
      const balanceAfterBigInt = BigInt(customerRow.current_due_paisa) - paymentAmountBigInt;

      const payment = await tx.customerPayment.create({
        data: {
          tenant_id: tenantId,
          customer_id: customerId,
          branch_id: dto.branchId ?? null,
          receipt_number: receiptNumber,
          amount_paisa: paymentAmountBigInt,
          payment_method: dto.paymentMethod,
          payment_date: dto.paymentDate ?? new Date(),
          is_advance: dto.isAdvance,
          reference_number: dto.referenceNumber ?? null,
          notes: dto.notes ?? null,
          created_by: userId,
        },
      });

      const ledgerEntry = await tx.customerLedger.create({
        data: {
          tenant_id: tenantId,
          customer_id: customerId,
          branch_id: dto.branchId ?? null,
          type: CustomerLedgerEntryType.PAYMENT,
          amount_paisa: -paymentAmountBigInt,
          balance_after_paisa: balanceAfterBigInt,
          reference_type: 'CUSTOMER_PAYMENT',
          reference_id: payment.id,
          notes:
            dto.notes ??
            `${dto.isAdvance ? 'Advance payment' : 'Due collection'}: ${receiptNumber}`,
          created_by: userId,
        },
      });

      const customer = await tx.customer.update({
        where: { id: customerId },
        data: { current_due_paisa: balanceAfterBigInt },
      });

      if (this.accountsService) {
        await this.accountsService.recordByPaymentMethodInternal(tx, {
          tenantId,
          branchId: dto.branchId ?? null,
          paymentMethod: dto.paymentMethod,
          type: AccountTransactionType.CUSTOMER_COLLECTION,
          direction: AccountTransactionDirection.INFLOW,
          amountPaisa: dto.amountPaisa,
          referenceType: 'CUSTOMER_PAYMENT',
          referenceId: payment.id,
          notes: `Customer collection ${receiptNumber}`,
          occurredAt: dto.paymentDate ?? new Date(),
          userId,
        });
      }

      if (this.accountingService) {
        await this.accountingService.autoPostCustomerPaymentInternal(tx, {
          tenantId,
          branchId: dto.branchId ?? null,
          paymentId: payment.id,
          receiptNumber,
          paymentMethod: dto.paymentMethod,
          paymentDate: dto.paymentDate ?? new Date(),
          amountPaisa: dto.amountPaisa,
          userId,
        });
      }

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'CUSTOMER_PAYMENT_COLLECTED',
          entity_type: 'CustomerPayment',
          entity_id: payment.id,
          new_values: {
            customerId,
            receiptNumber,
            amountPaisa: dto.amountPaisa,
            isAdvance: dto.isAdvance,
            balanceAfterPaisa: Number(balanceAfterBigInt),
          },
        },
      });

      return {
        payment,
        ledgerEntry,
        customer,
      };
    });
  }

  async listPayments(tenantId: string, query: CustomerPaymentQueryInput) {
    const where: Prisma.CustomerPaymentWhereInput = {
      tenant_id: tenantId,
      ...(query.customerId ? { customer_id: query.customerId } : {}),
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.startDate || query.endDate
        ? {
            payment_date: {
              ...(query.startDate ? { gte: query.startDate } : {}),
              ...(query.endDate ? { lte: query.endDate } : {}),
            },
          }
        : {}),
    };

    const [total, payments] = await Promise.all([
      this.prisma.customerPayment.count({ where }),
      this.prisma.customerPayment.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true, phone: true } },
        },
        orderBy: { payment_date: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: payments,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  // ================= 5. DUE AGING QUERIES =================

  async getCustomerAging(tenantId: string, customerId: string, query: CustomerAgingQueryInput) {
    const customer = await this.getCustomerById(tenantId, customerId);
    const asOfDate = query.asOfDate ?? new Date();

    const entries = await this.prisma.customerLedger.findMany({
      where: {
        tenant_id: tenantId,
        customer_id: customerId,
        created_at: { lte: asOfDate },
      },
      select: {
        amount_paisa: true,
        created_at: true,
        due_date: true,
      },
      orderBy: { created_at: 'asc' },
    });

    const aging = calculateCustomerDueAging(
      entries.map((e) => ({
        amountPaisa: Number(e.amount_paisa),
        createdAt: e.created_at,
        dueDate: e.due_date,
      })),
      asOfDate,
    );

    return {
      customer: {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        credit_limit_paisa: customer.credit_limit_paisa,
        current_due_paisa: customer.current_due_paisa,
        credit_terms_days:
          customer.credit_terms_days ?? customer.customer_group?.default_credit_terms_days ?? 0,
        customer_group: customer.customer_group ?? null,
      },
      asOfDate: asOfDate.toISOString(),
      aging,
    };
  }

  async getShopAgingReport(tenantId: string, query: CustomerAgingQueryInput) {
    const asOfDate = query.asOfDate ?? new Date();
    const includeZeroBalance = query.includeZeroBalance ?? false;

    const customers = await this.prisma.customer.findMany({
      where: {
        tenant_id: tenantId,
        is_active: true,
        ...(!includeZeroBalance ? { current_due_paisa: { gt: 0n } } : {}),
      },
      select: {
        id: true,
        name: true,
        phone: true,
        credit_limit_paisa: true,
        current_due_paisa: true,
        credit_terms_days: true,
        customer_group: {
          select: { id: true, name: true, code: true, default_credit_terms_days: true },
        },
      },
      orderBy: { current_due_paisa: 'desc' },
    });

    if (customers.length === 0) {
      return {
        asOfDate: asOfDate.toISOString(),
        customerCount: 0,
        totalDuePaisa: 0,
        totalDays0To30Paisa: 0,
        totalDays31To60Paisa: 0,
        totalDays61PlusPaisa: 0,
        totalNotDueYetPaisa: 0,
        totalOverduePaisa: 0,
        totalAdvanceCreditPaisa: 0,
        customers: [],
      };
    }

    const ledgerEntries = await this.prisma.customerLedger.findMany({
      where: {
        tenant_id: tenantId,
        customer_id: { in: customers.map((c) => c.id) },
        created_at: { lte: asOfDate },
      },
      select: {
        customer_id: true,
        amount_paisa: true,
        created_at: true,
        due_date: true,
      },
      orderBy: { created_at: 'asc' },
    });

    const entriesByCustomer = new Map<
      string,
      Array<{ amountPaisa: number; createdAt: Date; dueDate?: Date | null }>
    >();
    for (const row of ledgerEntries) {
      const list = entriesByCustomer.get(row.customer_id) ?? [];
      list.push({
        amountPaisa: Number(row.amount_paisa),
        createdAt: row.created_at,
        dueDate: row.due_date,
      });
      entriesByCustomer.set(row.customer_id, list);
    }

    let totalDuePaisa = 0;
    let totalDays0To30Paisa = 0;
    let totalDays31To60Paisa = 0;
    let totalDays61PlusPaisa = 0;
    let totalNotDueYetPaisa = 0;
    let totalOverduePaisa = 0;
    let totalAdvanceCreditPaisa = 0;

    const customerBreakdown = customers.map((customer) => {
      const aging = calculateCustomerDueAging(entriesByCustomer.get(customer.id) ?? [], asOfDate);
      totalDuePaisa += aging.totalDuePaisa;
      totalDays0To30Paisa += aging.days0To30Paisa;
      totalDays31To60Paisa += aging.days31To60Paisa;
      totalDays61PlusPaisa += aging.days61PlusPaisa;
      totalNotDueYetPaisa += aging.notDueYetPaisa;
      totalOverduePaisa += aging.overduePaisa;
      totalAdvanceCreditPaisa += aging.advanceCreditPaisa;

      return {
        customerId: customer.id,
        name: customer.name,
        phone: customer.phone,
        customerGroup: customer.customer_group ?? null,
        creditTermsDays:
          customer.credit_terms_days ?? customer.customer_group?.default_credit_terms_days ?? 0,
        creditLimitPaisa:
          customer.credit_limit_paisa !== null ? Number(customer.credit_limit_paisa) : null,
        currentDuePaisa: Number(customer.current_due_paisa),
        aging,
      };
    });

    return {
      asOfDate: asOfDate.toISOString(),
      customerCount: customerBreakdown.length,
      totalDuePaisa,
      totalDays0To30Paisa,
      totalDays31To60Paisa,
      totalDays61PlusPaisa,
      totalNotDueYetPaisa,
      totalOverduePaisa,
      totalAdvanceCreditPaisa,
      customers: customerBreakdown,
    };
  }

  // ================= 6. CUSTOMER STATEMENT (JSON & PDF) =================

  async getCustomerStatementData(
    tenantId: string,
    customerId: string,
    query: CustomerStatementQueryInput,
  ): Promise<CustomerStatementPdfData> {
    const customer = await this.getCustomerById(tenantId, customerId);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, currency: true },
    });

    if (!tenant) {
      throw new NotFoundException({
        code: ApiErrorCode.TENANT_NOT_FOUND,
        message: 'Tenant not found',
      });
    }

    const startDate = query.startDate ?? null;
    const endDate = query.endDate ?? null;

    const priorAggregate = startDate
      ? await this.prisma.customerLedger.aggregate({
          where: {
            tenant_id: tenantId,
            customer_id: customerId,
            created_at: { lt: startDate },
          },
          _sum: { amount_paisa: true },
        })
      : null;

    const openingBalancePaisa = Number(priorAggregate?._sum.amount_paisa ?? 0n);

    const periodEntries = await this.prisma.customerLedger.findMany({
      where: {
        tenant_id: tenantId,
        customer_id: customerId,
        ...(startDate || endDate
          ? {
              created_at: {
                ...(startDate ? { gte: startDate } : {}),
                ...(endDate ? { lte: endDate } : {}),
              },
            }
          : {}),
      },
      orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
    });

    let totalChargesPaisa = 0;
    let totalCreditsPaisa = 0;

    const formattedEntries = periodEntries.map((entry) => {
      const amountPaisa = Number(entry.amount_paisa);
      if (amountPaisa > 0) {
        totalChargesPaisa += amountPaisa;
      } else if (amountPaisa < 0) {
        totalCreditsPaisa += Math.abs(amountPaisa);
      }

      return {
        id: entry.id,
        createdAt: entry.created_at,
        type: entry.type,
        referenceType: entry.reference_type,
        referenceId: entry.reference_id,
        notes: entry.notes,
        amountPaisa,
        balanceAfterPaisa: Number(entry.balance_after_paisa),
      };
    });

    const closingBalancePaisa = openingBalancePaisa + totalChargesPaisa - totalCreditsPaisa;

    // Aging as of statement endDate (or now)
    const asOfDate = endDate ?? new Date();
    const allEntriesUpToAsOf = await this.prisma.customerLedger.findMany({
      where: {
        tenant_id: tenantId,
        customer_id: customerId,
        created_at: { lte: asOfDate },
      },
      select: { amount_paisa: true, created_at: true, due_date: true },
      orderBy: { created_at: 'asc' },
    });

    const aging = calculateCustomerDueAging(
      allEntriesUpToAsOf.map((e) => ({
        amountPaisa: Number(e.amount_paisa),
        createdAt: e.created_at,
        dueDate: e.due_date,
      })),
      asOfDate,
    );

    return {
      tenant: {
        name: tenant.name,
        currency: tenant.currency,
      },
      customer: {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        email: customer.email,
        address: customer.address,
        creditLimitPaisa:
          customer.credit_limit_paisa !== null ? Number(customer.credit_limit_paisa) : null,
        currentDuePaisa: Number(customer.current_due_paisa),
      },
      period: {
        startDate,
        endDate,
      },
      summary: {
        openingBalancePaisa,
        totalChargesPaisa,
        totalCreditsPaisa,
        closingBalancePaisa,
      },
      aging,
      entries: formattedEntries,
      generatedAt: new Date(),
    };
  }

  async generateCustomerStatementPdf(
    tenantId: string,
    customerId: string,
    query: CustomerStatementQueryInput,
  ): Promise<{ filename: string; buffer: Buffer }> {
    const data = await this.getCustomerStatementData(tenantId, customerId, query);
    const buffer = await this.statementPdfService.generatePdf(data);
    const safeSlug = data.customer.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const filename = `customer-statement-${safeSlug || customerId}.pdf`;
    return { filename, buffer };
  }

  // ================= HELPERS =================

  private async assertBranchInTenant(tenantId: string, branchId: string) {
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
  }

  private async assertCustomerGroupInTenant(tenantId: string, customerGroupId: string) {
    const group = await this.prisma.customerGroup.findFirst({
      where: { id: customerGroupId, tenant_id: tenantId },
      select: { id: true },
    });

    if (!group) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Customer group not found for this tenant',
      });
    }
  }
}
