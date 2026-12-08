import { Inject, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import JSZip from 'jszip';
import { Prisma } from '@prisma/client';
import {
  ApiErrorCode,
  PlanCode,
  type AuditLogQueryInput,
  type PlanFeatures,
} from '@dokandesk/shared';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { PlanLimitsService } from '../common/platform/plan-limits.service.js';

function jsonReplacer(_key: string, value: unknown): unknown {
  if (typeof value === 'bigint') {
    return Number(value);
  }
  return value;
}

function toJsonString(data: unknown): string {
  return JSON.stringify(data, jsonReplacer, 2);
}

const DEFAULT_PLANS: Array<{
  code: string;
  name: string;
  description: string;
  monthlyPricePaisa: bigint;
  maxBranches: number;
  maxUsers: number;
  maxProducts: number;
  features: PlanFeatures;
}> = [
  {
    code: PlanCode.FREE,
    name: 'Free',
    description: 'Single-branch starter tier with core POS and inventory.',
    monthlyPricePaisa: 0n,
    maxBranches: 1,
    maxUsers: 3,
    maxProducts: 100,
    features: {
      backupExport: false,
      scheduledNotifications: false,
      dueReminders: false,
      multiBranch: false,
      advancedReports: false,
    },
  },
  {
    code: PlanCode.STARTER,
    name: 'Starter',
    description: 'Growing shop tier with multi-user POS, exports, and automated alerts.',
    monthlyPricePaisa: 99900n,
    maxBranches: 10,
    maxUsers: 50,
    maxProducts: 5000,
    features: {
      backupExport: true,
      scheduledNotifications: true,
      dueReminders: true,
      multiBranch: true,
      advancedReports: true,
    },
  },
  {
    code: PlanCode.PRO,
    name: 'Pro',
    description: 'Multi-branch retail tier with high limits and full reporting.',
    monthlyPricePaisa: 249900n,
    maxBranches: 25,
    maxUsers: 150,
    maxProducts: 25000,
    features: {
      backupExport: true,
      scheduledNotifications: true,
      dueReminders: true,
      multiBranch: true,
      advancedReports: true,
    },
  },
  {
    code: PlanCode.ENTERPRISE,
    name: 'Enterprise',
    description: 'Unlimited-scale retail chain plan with dedicated support.',
    monthlyPricePaisa: 599900n,
    maxBranches: 200,
    maxUsers: 1000,
    maxProducts: 100000,
    features: {
      backupExport: true,
      scheduledNotifications: true,
      dueReminders: true,
      multiBranch: true,
      advancedReports: true,
    },
  },
];

@Injectable()
export class PlatformService implements OnModuleInit {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PlanLimitsService) private readonly planLimits: PlanLimitsService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.ensureDefaultPlans();
  }

  async ensureDefaultPlans(): Promise<void> {
    if (!this.prisma?.plan?.upsert) {
      return;
    }

    for (const plan of DEFAULT_PLANS) {
      await this.prisma.plan.upsert({
        where: { code: plan.code },
        update: {},
        create: {
          code: plan.code,
          name: plan.name,
          description: plan.description,
          monthly_price_paisa: plan.monthlyPricePaisa,
          max_branches: plan.maxBranches,
          max_users: plan.maxUsers,
          max_products: plan.maxProducts,
          features: plan.features as Prisma.InputJsonValue,
          is_active: true,
        },
      });
    }
  }

  async getSubscriptionSummary(tenantId: string) {
    return this.planLimits.getTenantPlanAndUsage(tenantId);
  }

  async listAuditLogs(tenantId: string, query: AuditLogQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const createdAtFilter: Prisma.DateTimeFilter = {};
    if (query.startDate) {
      createdAtFilter.gte = new Date(query.startDate);
    }
    if (query.endDate) {
      const end = new Date(query.endDate);
      if (query.endDate.length <= 10) {
        end.setUTCHours(23, 59, 59, 999);
      }
      createdAtFilter.lte = end;
    }

    const where: Prisma.AuditLogWhereInput = {
      tenant_id: tenantId,
      ...(query.userId ? { user_id: query.userId } : {}),
      ...(query.action ? { action: { contains: query.action, mode: 'insensitive' } } : {}),
      ...(query.entityType
        ? { entity_type: { contains: query.entityType, mode: 'insensitive' } }
        : {}),
      ...(query.entityId ? { entity_id: query.entityId } : {}),
      ...(query.startDate || query.endDate ? { created_at: createdAtFilter } : {}),
      ...(query.search
        ? {
            OR: [
              { action: { contains: query.search, mode: 'insensitive' } },
              { entity_type: { contains: query.search, mode: 'insensitive' } },
              { entity_id: { contains: query.search, mode: 'insensitive' } },
              { user: { name: { contains: query.search, mode: 'insensitive' } } },
              { user: { email: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.auditLog.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              role: true,
            },
          },
        },
        orderBy: { created_at: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.auditLog.count({ where }),
    ]);

    return {
      items: items.map((log) => ({
        id: log.id,
        tenantId: log.tenant_id,
        userId: log.user_id,
        user: log.user,
        action: log.action,
        entityType: log.entity_type,
        entityId: log.entity_id,
        oldValues: log.old_values,
        newValues: log.new_values,
        ipAddress: log.ip_address,
        createdAt: log.created_at,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async exportTenantBackupZip(tenantId: string, userId: string) {
    await this.planLimits.assertFeatureEnabled(
      tenantId,
      'backupExport',
      'Tenant data backup export',
    );

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: { plan: true },
    });

    if (!tenant) {
      throw new NotFoundException({
        code: ApiErrorCode.TENANT_NOT_FOUND,
        message: 'Tenant not found',
      });
    }

    const [
      branches,
      users,
      categories,
      brands,
      units,
      unitConversions,
      products,
      stockLevels,
      stockMovements,
      suppliers,
      purchaseInvoices,
      supplierLedger,
      customers,
      customerLedger,
      shifts,
      sales,
      saleItems,
      salePayments,
      saleReturns,
      moneyAccounts,
      accountTransactions,
      expenseCategories,
      expenses,
      auditLogs,
    ] = await Promise.all([
      this.prisma.branch.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.user.findMany({
        where: { tenant_id: tenantId },
        select: {
          id: true,
          tenant_id: true,
          email: true,
          phone: true,
          name: true,
          role: true,
          status: true,
          created_at: true,
          updated_at: true,
        },
      }),
      this.prisma.category.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.brand.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.unit.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.unitConversion.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.product.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.stockLevel.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.stockMovement.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.supplier.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.purchaseInvoice.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.supplierLedger.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.customer.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.customerLedger.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.shift.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.sale.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.saleItem.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.salePayment.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.saleReturn.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.moneyAccount.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.accountTransaction.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.expenseCategory.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.expense.findMany({ where: { tenant_id: tenantId } }),
      this.prisma.auditLog.findMany({
        where: { tenant_id: tenantId },
        orderBy: { created_at: 'desc' },
        take: 5000,
      }),
    ]);

    const manifest = {
      exportedAt: new Date().toISOString(),
      formatVersion: '1.0',
      tenant: {
        id: tenant.id,
        name: tenant.name,
        slug: tenant.slug,
        currency: tenant.currency,
        planCode: tenant.plan?.code ?? null,
      },
      counts: {
        branches: branches.length,
        users: users.length,
        categories: categories.length,
        brands: brands.length,
        units: units.length,
        products: products.length,
        stockLevels: stockLevels.length,
        stockMovements: stockMovements.length,
        suppliers: suppliers.length,
        purchaseInvoices: purchaseInvoices.length,
        customers: customers.length,
        sales: sales.length,
        moneyAccounts: moneyAccounts.length,
        expenses: expenses.length,
        auditLogs: auditLogs.length,
      },
    };

    const zip = new JSZip();
    zip.file('manifest.json', toJsonString(manifest));
    zip.file('tenant.json', toJsonString(tenant));
    zip.file('branches.json', toJsonString(branches));
    zip.file('users.json', toJsonString(users));
    zip.file('categories.json', toJsonString(categories));
    zip.file('brands.json', toJsonString(brands));
    zip.file('units.json', toJsonString(units));
    zip.file('unit_conversions.json', toJsonString(unitConversions));
    zip.file('products.json', toJsonString(products));
    zip.file('stock_levels.json', toJsonString(stockLevels));
    zip.file('stock_movements.json', toJsonString(stockMovements));
    zip.file('suppliers.json', toJsonString(suppliers));
    zip.file('purchase_invoices.json', toJsonString(purchaseInvoices));
    zip.file('supplier_ledger.json', toJsonString(supplierLedger));
    zip.file('customers.json', toJsonString(customers));
    zip.file('customer_ledger.json', toJsonString(customerLedger));
    zip.file('shifts.json', toJsonString(shifts));
    zip.file('sales.json', toJsonString(sales));
    zip.file('sale_items.json', toJsonString(saleItems));
    zip.file('sale_payments.json', toJsonString(salePayments));
    zip.file('sale_returns.json', toJsonString(saleReturns));
    zip.file('money_accounts.json', toJsonString(moneyAccounts));
    zip.file('account_transactions.json', toJsonString(accountTransactions));
    zip.file('expense_categories.json', toJsonString(expenseCategories));
    zip.file('expenses.json', toJsonString(expenses));
    zip.file('audit_logs.json', toJsonString(auditLogs));

    const buffer = await zip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });

    const dateStamp = new Date().toISOString().slice(0, 10);
    const fileName = `dokandesk-backup-${tenant.slug}-${dateStamp}.zip`;

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'EXPORT_TENANT_BACKUP',
        entity_type: 'Tenant',
        entity_id: tenantId,
        new_values: {
          fileName,
          counts: manifest.counts,
        },
      },
    });

    return {
      fileName,
      buffer,
      manifest,
    };
  }
}
