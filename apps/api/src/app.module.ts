import { Module, MiddlewareConsumer, NestModule } from '@nestjs/common';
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
import { ReportsModule } from './reports/reports.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { PlatformModule } from './platform/platform.module.js';
import { TenantMiddleware } from './common/tenancy/tenant.middleware.js';

@Module({
  imports: [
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
    ReportsModule,
    NotificationsModule,
    JobsModule,
    PlatformModule,
  ],
  controllers: [],
  providers: [],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(TenantMiddleware).forRoutes('*');
  }
}
