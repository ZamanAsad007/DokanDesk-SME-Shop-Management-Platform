import { Module, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ConfigModule } from './config/config.module.js';
import { LoggerModule } from './common/logger/logger.module.js';
import { PrismaModule } from './common/prisma/prisma.module.js';
import { HealthModule } from './health/health.module.js';
import { AuthModule } from './auth/auth.module.js';
import { TenantsModule } from './tenants/tenants.module.js';
import { BranchesModule } from './branches/branches.module.js';
import { UsersModule } from './users/users.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { PurchasingModule } from './purchasing/purchasing.module.js';
import { CustomersModule } from './customers/customers.module.js';
import { SalesModule } from './sales/sales.module.js';
import { AccountsModule } from './accounts/accounts.module.js';
import { AccountingModule } from './accounting/accounting.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { PlatformModule } from './platform/platform.module.js';
import { B2bModule } from './b2b/b2b.module.js';
import { PromotionsModule } from './promotions/promotions.module.js';
import { WarrantyModule } from './warranty/warranty.module.js';
import { ProductionModule } from './production/production.module.js';
import { HrModule } from './hr/hr.module.js';
import { CommerceModule } from './commerce/commerce.module.js';
import { WebhooksCoreModule } from './integrations/webhooks-core.module.js';
import { IntegrationsModule } from './integrations/integrations.module.js';
import { InsightsModule } from './insights/insights.module.js';
import { ApprovalsCoreModule } from './approvals/approvals-core.module.js';
import { ApprovalsModule } from './approvals/approvals.module.js';
import { TenantMiddleware } from './common/tenancy/tenant.middleware.js';
import {
  GLOBAL_THROTTLE_LIMIT,
  GLOBAL_THROTTLE_TTL_MS,
} from './common/security/security.config.js';

@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: GLOBAL_THROTTLE_TTL_MS,
        limit: GLOBAL_THROTTLE_LIMIT,
      },
    ]),
    ConfigModule,
    LoggerModule,
    PrismaModule,
    HealthModule,
    AuthModule,
    TenantsModule,
    BranchesModule,
    UsersModule,
    CatalogModule,
    InventoryModule,
    PurchasingModule,
    CustomersModule,
    SalesModule,
    AccountsModule,
    AccountingModule,
    ReportsModule,
    NotificationsModule,
    JobsModule,
    PlatformModule,
    B2bModule,
    PromotionsModule,
    WarrantyModule,
    ProductionModule,
    HrModule,
    CommerceModule,
    WebhooksCoreModule,
    IntegrationsModule,
    InsightsModule,
    ApprovalsCoreModule,
    ApprovalsModule,
  ],
  controllers: [],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(TenantMiddleware).forRoutes('*');
  }
}
