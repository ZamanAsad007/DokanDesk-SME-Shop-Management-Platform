import {
  Controller,
  Get,
  Post,
  Patch,
  Put,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
  ParseUUIDPipe,
  Inject,
  Res,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiProduces } from '@nestjs/swagger';
import type { Response } from 'express';
import { CustomersService } from './customers.service.js';
import {
  createCustomerSchema,
  updateCustomerSchema,
  customerQuerySchema,
  collectPaymentBodySchema,
  createCustomerPaymentSchema,
  customerPaymentQuerySchema,
  customerLedgerQuerySchema,
  createCustomerLedgerAdjustmentSchema,
  customerStatementQuerySchema,
  customerAgingQuerySchema,
} from './dto/customers.dto.js';
import type {
  CreateCustomerDto,
  UpdateCustomerDto,
  CustomerQueryInput,
  CollectPaymentBodyDto,
  CreateCustomerPaymentDto,
  CustomerPaymentQueryInput,
  CustomerLedgerQueryInput,
  CreateCustomerLedgerAdjustmentDto,
  CustomerStatementQueryInput,
  CustomerAgingQueryInput,
} from './dto/customers.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  Permission,
  approvePendingCollectionSchema,
  createPublicLinkSchema,
  customerFeedbackQuerySchema,
  pendingCollectionQuerySchema,
  rejectPendingCollectionSchema,
  satisfactionReportQuerySchema,
  sendCustomerReminderSchema,
  type ApprovePendingCollectionInput,
  type CreatePublicLinkInput,
  type CustomerFeedbackQueryInput,
  type PendingCollectionQueryInput,
  type RejectPendingCollectionInput,
  type SatisfactionReportQueryInput,
  type SendCustomerReminderInput,
} from '@dokandesk/shared';

@ApiTags('Customers')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('customers')
export class CustomersController {
  constructor(@Inject(CustomersService) private readonly customersService: CustomersService) {}

  // ================= STATIC ROUTES (BEFORE :id) =================

  @Get('aging')
  @RequirePermissions(Permission.CUSTOMERS_VIEW)
  @ApiOperation({ summary: 'Get shop-wide customer due aging summary (0-30, 31-60, 60+ days)' })
  async getShopAgingReport(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(customerAgingQuerySchema)) query: CustomerAgingQueryInput,
  ) {
    return this.customersService.getShopAgingReport(tenantId, query);
  }

  @Get('payments')
  @RequirePermissions(Permission.CUSTOMERS_VIEW)
  @ApiOperation({ summary: 'List customer due collection payments' })
  async listPayments(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(customerPaymentQuerySchema)) query: CustomerPaymentQueryInput,
  ) {
    return this.customersService.listPayments(tenantId, query);
  }

  @Post('payments')
  @RequirePermissions(Permission.DUES_COLLECT)
  @ApiOperation({ summary: 'Collect payment from customer and append to customer ledger' })
  async collectPaymentByBody(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createCustomerPaymentSchema)) dto: CreateCustomerPaymentDto,
  ) {
    const { customerId, ...body } = dto;
    return this.customersService.collectPayment(tenantId, user.sub, customerId, body);
  }

  @Get('feedback')
  @RequirePermissions(Permission.CUSTOMERS_VIEW)
  @ApiOperation({ summary: 'List post-purchase customer feedback entries' })
  async listFeedback(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(customerFeedbackQuerySchema)) query: CustomerFeedbackQueryInput,
  ) {
    return this.customersService.listFeedback(tenantId, query);
  }

  @Get('feedback/report')
  @RequirePermissions(Permission.CUSTOMERS_VIEW)
  @ApiOperation({ summary: 'Get customer satisfaction report metrics and trends' })
  async getSatisfactionReport(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(satisfactionReportQuerySchema)) query: SatisfactionReportQueryInput,
  ) {
    return this.customersService.getSatisfactionReport(tenantId, query);
  }

  @Get('pending-collections')
  @RequirePermissions(Permission.CUSTOMERS_VIEW)
  @ApiOperation({ summary: 'List customer-submitted Pay My Due requests awaiting approval' })
  async listPendingCollections(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(pendingCollectionQuerySchema)) query: PendingCollectionQueryInput,
  ) {
    return this.customersService.listPendingCollections(tenantId, query);
  }

  @Post('pending-collections/:requestId/approve')
  @RequirePermissions(Permission.DUES_COLLECT)
  @ApiOperation({ summary: 'Approve a pending due collection and post payment to ledger & accounts' })
  async approvePendingCollection(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body(new ZodValidationPipe(approvePendingCollectionSchema)) dto: ApprovePendingCollectionInput,
  ) {
    return this.customersService.approvePendingCollection(tenantId, user.sub, requestId, dto);
  }

  @Post('pending-collections/:requestId/reject')
  @RequirePermissions(Permission.DUES_COLLECT)
  @ApiOperation({ summary: 'Reject a pending due collection request' })
  async rejectPendingCollection(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body(new ZodValidationPipe(rejectPendingCollectionSchema)) dto: RejectPendingCollectionInput,
  ) {
    return this.customersService.rejectPendingCollection(tenantId, user.sub, requestId, dto);
  }

  // ================= CUSTOMERS CRUD =================

  @Post()
  @RequirePermissions(Permission.CUSTOMERS_MANAGE)
  @ApiOperation({ summary: 'Create a new customer with optional credit limit and opening due' })
  async createCustomer(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createCustomerSchema)) dto: CreateCustomerDto,
  ) {
    return this.customersService.createCustomer(tenantId, user.sub, dto);
  }

  @Get()
  @RequirePermissions(Permission.CUSTOMERS_VIEW)
  @ApiOperation({ summary: 'List customers with search, due filter, and pagination' })
  async listCustomers(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(customerQuerySchema)) query: CustomerQueryInput,
  ) {
    return this.customersService.listCustomers(tenantId, query);
  }

  @Get(':id')
  @RequirePermissions(Permission.CUSTOMERS_VIEW)
  @ApiOperation({ summary: 'Get customer details by ID' })
  async getCustomer(@CurrentTenant() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.customersService.getCustomerById(tenantId, id);
  }

  @Patch(':id')
  @RequirePermissions(Permission.CUSTOMERS_MANAGE)
  @ApiOperation({ summary: 'Update customer details and credit limit' })
  async patchCustomer(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateCustomerSchema)) dto: UpdateCustomerDto,
  ) {
    return this.customersService.updateCustomer(tenantId, user.sub, id, dto);
  }

  @Put(':id')
  @RequirePermissions(Permission.CUSTOMERS_MANAGE)
  @ApiOperation({ summary: 'Update customer details and credit limit' })
  async putCustomer(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateCustomerSchema)) dto: UpdateCustomerDto,
  ) {
    return this.customersService.updateCustomer(tenantId, user.sub, id, dto);
  }

  @Delete(':id')
  @RequirePermissions(Permission.CUSTOMERS_MANAGE)
  @ApiOperation({ summary: 'Delete or soft-deactivate customer' })
  async deleteCustomer(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.customersService.deleteCustomer(tenantId, user.sub, id);
  }

  // ================= LEDGER, COLLECTION, AGING & STATEMENT =================

  @Get(':id/ledger')
  @RequirePermissions(Permission.CUSTOMERS_VIEW)
  @ApiOperation({ summary: 'Get append-only customer due (baki) ledger entries' })
  async getCustomerLedger(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(customerLedgerQuerySchema)) query: CustomerLedgerQueryInput,
  ) {
    return this.customersService.getCustomerLedger(tenantId, id, query);
  }

  @Post(':id/adjustments')
  @RequirePermissions(Permission.CUSTOMERS_MANAGE)
  @ApiOperation({ summary: 'Append a compensating or manual adjustment row to customer ledger' })
  async createAdjustment(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(createCustomerLedgerAdjustmentSchema))
    dto: CreateCustomerLedgerAdjustmentDto,
  ) {
    return this.customersService.createAdjustment(tenantId, user.sub, id, dto);
  }

  @Post(':id/payments')
  @RequirePermissions(Permission.DUES_COLLECT)
  @ApiOperation({ summary: 'Collect payment from customer and append to customer ledger' })
  async collectPayment(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(collectPaymentBodySchema)) dto: CollectPaymentBodyDto,
  ) {
    return this.customersService.collectPayment(tenantId, user.sub, id, dto);
  }

  @Get(':id/aging')
  @RequirePermissions(Permission.CUSTOMERS_VIEW)
  @ApiOperation({ summary: 'Get due aging breakdown (0-30, 31-60, 60+ days) for a customer' })
  async getCustomerAging(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(customerAgingQuerySchema)) query: CustomerAgingQueryInput,
  ) {
    return this.customersService.getCustomerAging(tenantId, id, query);
  }

  @Get(':id/statement')
  @RequirePermissions(Permission.CUSTOMERS_VIEW)
  @ApiOperation({ summary: 'Get structured JSON customer statement for a date range' })
  async getCustomerStatement(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(customerStatementQuerySchema)) query: CustomerStatementQueryInput,
  ) {
    return this.customersService.getCustomerStatementData(tenantId, id, query);
  }

  @Get(':id/statement/pdf')
  @RequirePermissions(Permission.CUSTOMERS_VIEW)
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Download A4 customer account statement as PDF' })
  async getCustomerStatementPdf(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(customerStatementQuerySchema)) query: CustomerStatementQueryInput,
    @Res() res: Response,
  ) {
    const { filename, buffer } = await this.customersService.generateCustomerStatementPdf(
      tenantId,
      id,
      query,
    );

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length.toString());
    res.send(buffer);
  }

  // ================= E-STATEMENT LINKS & REMINDERS =================

  @Post(':id/statement-link')
  @RequirePermissions(Permission.CUSTOMERS_VIEW)
  @ApiOperation({ summary: 'Generate a signed, expiring, revocable customer e-statement link' })
  async createStatementLink(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(createPublicLinkSchema)) dto: CreatePublicLinkInput,
  ) {
    return this.customersService.createStatementLink(tenantId, user.sub, id, dto);
  }

  @Get(':id/statement-links')
  @RequirePermissions(Permission.CUSTOMERS_VIEW)
  @ApiOperation({ summary: 'List e-statement links generated for a customer' })
  async listStatementLinks(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.customersService.listStatementLinks(tenantId, id);
  }

  @Post(':id/statement-links/:linkId/revoke')
  @RequirePermissions(Permission.CUSTOMERS_MANAGE)
  @ApiOperation({ summary: 'Revoke a customer e-statement link' })
  async revokeStatementLink(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
  ) {
    return this.customersService.revokeStatementLink(tenantId, user.sub, id, linkId);
  }

  @Post(':id/send-reminder')
  @RequirePermissions(Permission.DUES_COLLECT)
  @ApiOperation({
    summary: 'Send due reminder with optional e-statement link via SMS or WhatsApp',
  })
  async sendDueReminder(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(sendCustomerReminderSchema)) dto: SendCustomerReminderInput,
  ) {
    return this.customersService.sendCustomerDueReminder(tenantId, user.sub, id, dto);
  }
}
