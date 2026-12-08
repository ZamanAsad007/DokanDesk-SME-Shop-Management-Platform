import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import {
  ApiErrorCode,
  DEFAULT_PLAN_FEATURES,
  planFeaturesSchema,
  type PlanFeatures,
} from '@dokandesk/shared';
import { PrismaService } from '../prisma/prisma.service.js';

export interface TenantPlanSummary {
  id: string;
  code: string;
  name: string;
  monthlyPricePaisa: number;
  maxBranches: number;
  maxUsers: number;
  maxProducts: number;
  features: PlanFeatures;
}

export interface TenantUsageSummary {
  branches: number;
  users: number;
  products: number;
  sales: number;
}

@Injectable()
export class PlanLimitsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  parseFeatures(raw: unknown): PlanFeatures {
    if (!raw || typeof raw !== 'object') {
      return DEFAULT_PLAN_FEATURES;
    }
    const parsed = planFeaturesSchema.safeParse(raw);
    return parsed.success ? parsed.data : DEFAULT_PLAN_FEATURES;
  }

  async getTenantPlan(tenantId: string): Promise<TenantPlanSummary | null> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: { plan: true },
    });

    if (!tenant?.plan) {
      return null;
    }

    return {
      id: tenant.plan.id,
      code: tenant.plan.code,
      name: tenant.plan.name,
      monthlyPricePaisa: Number(tenant.plan.monthly_price_paisa),
      maxBranches: tenant.plan.max_branches,
      maxUsers: tenant.plan.max_users,
      maxProducts: tenant.plan.max_products,
      features: this.parseFeatures(tenant.plan.features),
    };
  }

  async getTenantPlanAndUsage(tenantId: string): Promise<{
    plan: TenantPlanSummary | null;
    features: PlanFeatures;
    usage: TenantUsageSummary;
  }> {
    const [plan, branches, users, products, sales] = await Promise.all([
      this.getTenantPlan(tenantId),
      this.prisma.branch.count({ where: { tenant_id: tenantId } }),
      this.prisma.user.count({ where: { tenant_id: tenantId } }),
      this.prisma.product.count({ where: { tenant_id: tenantId } }),
      this.prisma.sale.count({ where: { tenant_id: tenantId } }),
    ]);

    return {
      plan,
      features: plan?.features ?? DEFAULT_PLAN_FEATURES,
      usage: {
        branches,
        users,
        products,
        sales,
      },
    };
  }

  async assertCanCreateBranch(tenantId: string): Promise<void> {
    const plan = await this.getTenantPlan(tenantId);
    if (!plan) return;

    const currentCount = await this.prisma.branch.count({ where: { tenant_id: tenantId } });

    if (currentCount >= 1 && !plan.features.multiBranch) {
      throw new ForbiddenException({
        code: ApiErrorCode.FEATURE_NOT_ENABLED,
        message: `Multi-branch support is not enabled on the ${plan.name} plan`,
      });
    }

    if (currentCount >= plan.maxBranches) {
      throw new ForbiddenException({
        code: ApiErrorCode.PLAN_LIMIT_EXCEEDED,
        message: `Branch limit reached (${currentCount}/${plan.maxBranches}) for the ${plan.name} plan`,
      });
    }
  }

  async assertCanCreateUser(tenantId: string): Promise<void> {
    const plan = await this.getTenantPlan(tenantId);
    if (!plan) return;

    const currentCount = await this.prisma.user.count({ where: { tenant_id: tenantId } });
    if (currentCount >= plan.maxUsers) {
      throw new ForbiddenException({
        code: ApiErrorCode.PLAN_LIMIT_EXCEEDED,
        message: `User limit reached (${currentCount}/${plan.maxUsers}) for the ${plan.name} plan`,
      });
    }
  }

  async assertCanCreateProducts(tenantId: string, addingCount = 1): Promise<void> {
    const plan = await this.getTenantPlan(tenantId);
    if (!plan) return;

    const currentCount = await this.prisma.product.count({ where: { tenant_id: tenantId } });
    if (currentCount + addingCount > plan.maxProducts) {
      throw new ForbiddenException({
        code: ApiErrorCode.PLAN_LIMIT_EXCEEDED,
        message: `Product limit exceeded (${currentCount}/${plan.maxProducts}) for the ${plan.name} plan`,
      });
    }
  }

  async getRemainingProductQuota(tenantId: string): Promise<number | null> {
    const plan = await this.getTenantPlan(tenantId);
    if (!plan) return null;

    const currentCount = await this.prisma.product.count({ where: { tenant_id: tenantId } });
    return Math.max(0, plan.maxProducts - currentCount);
  }

  async assertFeatureEnabled(
    tenantId: string,
    feature: keyof PlanFeatures,
    friendlyName?: string,
  ): Promise<void> {
    const plan = await this.getTenantPlan(tenantId);
    if (!plan) return;

    if (!plan.features[feature]) {
      throw new ForbiddenException({
        code: ApiErrorCode.FEATURE_NOT_ENABLED,
        message: `${friendlyName ?? feature} is not enabled on the ${plan.name} plan`,
      });
    }
  }
}
