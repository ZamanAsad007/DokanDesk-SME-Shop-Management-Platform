import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Permission } from '@dokandesk/shared';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import { BranchAccessGuard } from '../auth/guards/branch-access.guard.js';
import {
  RequireAnyPermissions,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { B2bService } from './b2b.service.js';
import {
  cancelSalesOrderSchema,
  convertQuotationSchema,
  createCustomerGroupSchema,
  createDeliveryChallanSchema,
  createInvoiceFromChallansSchema,
  createPriceListSchema,
  createQuotationSchema,
  createSalesOrderSchema,
  customerGroupQuerySchema,
  deliveryChallanQuerySchema,
  priceListQuerySchema,
  quotationQuerySchema,
  resolvePricesSchema,
  salesOrderQuerySchema,
  sendQuotationSchema,
  updateCustomerGroupSchema,
  updatePriceListSchema,
  updateQuotationSchema,
  upsertPriceListItemsSchema,
  type CancelSalesOrderInput,
  type ConvertQuotationInput,
  type CreateCustomerGroupInput,
  type CreateDeliveryChallanInput,
  type CreateInvoiceFromChallansInput,
  type CreatePriceListInput,
  type CreateQuotationInput,
  type CreateSalesOrderInput,
  type CustomerGroupQueryInput,
  type DeliveryChallanQueryInput,
  type PriceListQueryInput,
  type QuotationQueryInput,
  type ResolvePricesInput,
  type SalesOrderQueryInput,
  type SendQuotationInput,
  type UpdateCustomerGroupInput,
  type UpdatePriceListInput,
  type UpdateQuotationInput,
  type UpsertPriceListItemsInput,
} from './dto/b2b.dto.js';

@ApiTags('Wholesale & B2B')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard, BranchAccessGuard)
@Controller('b2b')
export class B2bController {
  constructor(@Inject(B2bService) private readonly b2bService: B2bService) {}

  // ================= 1. CUSTOMER GROUPS =================

  @Post('customer-groups')
  @RequirePermissions(Permission.PRICELISTS_MANAGE)
  @ApiOperation({ summary: 'Create a customer group (Retail, Wholesale, Dealer, etc.)' })
  async createCustomerGroup(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createCustomerGroupSchema)) dto: CreateCustomerGroupInput,
  ) {
    return this.b2bService.createCustomerGroup(tenantId, user.sub, dto);
  }

  @Get('customer-groups')
  @RequireAnyPermissions(
    Permission.PRICELISTS_MANAGE,
    Permission.CUSTOMERS_VIEW,
    Permission.QUOTES_MANAGE,
    Permission.ORDERS_MANAGE,
    Permission.SALES_CREATE,
  )
  @ApiOperation({ summary: 'List customer groups' })
  async listCustomerGroups(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(customerGroupQuerySchema)) query: CustomerGroupQueryInput,
  ) {
    return this.b2bService.listCustomerGroups(tenantId, query);
  }

  @Get('customer-groups/:id')
  @RequireAnyPermissions(Permission.PRICELISTS_MANAGE, Permission.CUSTOMERS_VIEW)
  @ApiOperation({ summary: 'Get customer group by ID' })
  async getCustomerGroup(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.b2bService.getCustomerGroupById(tenantId, id);
  }

  @Patch('customer-groups/:id')
  @RequirePermissions(Permission.PRICELISTS_MANAGE)
  @ApiOperation({ summary: 'Update a customer group' })
  async updateCustomerGroup(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateCustomerGroupSchema)) dto: UpdateCustomerGroupInput,
  ) {
    return this.b2bService.updateCustomerGroup(tenantId, user.sub, id, dto);
  }

  @Delete('customer-groups/:id')
  @RequirePermissions(Permission.PRICELISTS_MANAGE)
  @ApiOperation({ summary: 'Delete or deactivate a customer group' })
  async deleteCustomerGroup(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.b2bService.deleteCustomerGroup(tenantId, user.sub, id);
  }

  // ================= 2. PRICE LISTS & TIERS =================

  @Post('price-lists/resolve')
  @HttpCode(HttpStatus.OK)
  @RequireAnyPermissions(
    Permission.PRICELISTS_MANAGE,
    Permission.SALES_CREATE,
    Permission.QUOTES_MANAGE,
    Permission.ORDERS_MANAGE,
    Permission.CATALOG_PRICING_VIEW,
  )
  @ApiOperation({ summary: 'Resolve tiered unit prices for customer/group and quantities' })
  async resolvePrices(
    @CurrentTenant() tenantId: string,
    @Body(new ZodValidationPipe(resolvePricesSchema)) dto: ResolvePricesInput,
  ) {
    return this.b2bService.resolvePrices(tenantId, dto);
  }

  @Post('price-lists')
  @RequirePermissions(Permission.PRICELISTS_MANAGE)
  @ApiOperation({ summary: 'Create a tiered price list for a customer group' })
  async createPriceList(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createPriceListSchema)) dto: CreatePriceListInput,
  ) {
    return this.b2bService.createPriceList(tenantId, user.sub, dto);
  }

  @Get('price-lists')
  @RequireAnyPermissions(
    Permission.PRICELISTS_MANAGE,
    Permission.CATALOG_PRICING_VIEW,
    Permission.QUOTES_MANAGE,
    Permission.ORDERS_MANAGE,
  )
  @ApiOperation({ summary: 'List price lists' })
  async listPriceLists(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(priceListQuerySchema)) query: PriceListQueryInput,
  ) {
    return this.b2bService.listPriceLists(tenantId, query);
  }

  @Get('price-lists/:id')
  @RequireAnyPermissions(
    Permission.PRICELISTS_MANAGE,
    Permission.CATALOG_PRICING_VIEW,
    Permission.QUOTES_MANAGE,
    Permission.ORDERS_MANAGE,
  )
  @ApiOperation({ summary: 'Get price list with quantity tier items' })
  async getPriceList(@CurrentTenant() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.b2bService.getPriceListById(tenantId, id);
  }

  @Patch('price-lists/:id')
  @RequirePermissions(Permission.PRICELISTS_MANAGE)
  @ApiOperation({ summary: 'Update price list metadata' })
  async updatePriceList(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updatePriceListSchema)) dto: UpdatePriceListInput,
  ) {
    return this.b2bService.updatePriceList(tenantId, user.sub, id, dto);
  }

  @Put('price-lists/:id/items')
  @RequirePermissions(Permission.PRICELISTS_MANAGE)
  @ApiOperation({ summary: 'Upsert or replace quantity tier items in a price list' })
  async upsertPriceListItems(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(upsertPriceListItemsSchema)) dto: UpsertPriceListItemsInput,
  ) {
    return this.b2bService.upsertPriceListItems(tenantId, user.sub, id, dto);
  }

  @Delete('price-lists/:id')
  @RequirePermissions(Permission.PRICELISTS_MANAGE)
  @ApiOperation({ summary: 'Delete a price list' })
  async deletePriceList(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.b2bService.deletePriceList(tenantId, user.sub, id);
  }

  // ================= 3. QUOTATIONS =================

  @Post('quotations')
  @RequirePermissions(Permission.QUOTES_MANAGE)
  @ApiOperation({ summary: 'Create a B2B quotation' })
  async createQuotation(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createQuotationSchema)) dto: CreateQuotationInput,
  ) {
    return this.b2bService.createQuotation(tenantId, user, dto);
  }

  @Get('quotations')
  @RequireAnyPermissions(Permission.QUOTES_MANAGE, Permission.ORDERS_MANAGE, Permission.SALES_VIEW)
  @ApiOperation({ summary: 'List quotations' })
  async listQuotations(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(quotationQuerySchema)) query: QuotationQueryInput,
  ) {
    return this.b2bService.listQuotations(tenantId, query);
  }

  @Get('quotations/:id')
  @RequireAnyPermissions(Permission.QUOTES_MANAGE, Permission.ORDERS_MANAGE, Permission.SALES_VIEW)
  @ApiOperation({ summary: 'Get quotation detail' })
  async getQuotation(@CurrentTenant() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.b2bService.getQuotationById(tenantId, id);
  }

  @Patch('quotations/:id')
  @RequirePermissions(Permission.QUOTES_MANAGE)
  @ApiOperation({ summary: 'Update draft or sent quotation' })
  async updateQuotation(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateQuotationSchema)) dto: UpdateQuotationInput,
  ) {
    return this.b2bService.updateQuotation(tenantId, user, id, dto);
  }

  @Post('quotations/:id/send')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.QUOTES_MANAGE)
  @ApiOperation({ summary: 'Mark quotation as sent and generate/return shareable link token' })
  async sendQuotation(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(sendQuotationSchema)) dto: SendQuotationInput,
  ) {
    return this.b2bService.sendQuotation(tenantId, user.sub, id, dto);
  }

  @Post('quotations/:id/expire')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.QUOTES_MANAGE)
  @ApiOperation({ summary: 'Mark quotation as expired' })
  async expireQuotation(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.b2bService.expireQuotation(tenantId, user.sub, id);
  }

  @Post('quotations/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.QUOTES_MANAGE)
  @ApiOperation({ summary: 'Cancel a quotation' })
  async cancelQuotation(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.b2bService.cancelQuotation(tenantId, user.sub, id);
  }

  @Post('quotations/:id/convert')
  @RequireAnyPermissions(Permission.QUOTES_MANAGE, Permission.ORDERS_MANAGE)
  @ApiOperation({ summary: 'Convert quotation into a confirmed sales order with stock reservation' })
  async convertQuotation(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(convertQuotationSchema)) dto: ConvertQuotationInput,
  ) {
    return this.b2bService.convertQuotationToOrder(tenantId, user, id, dto);
  }

  @Get('quotations/:id/pdf')
  @RequireAnyPermissions(Permission.QUOTES_MANAGE, Permission.ORDERS_MANAGE, Permission.SALES_VIEW)
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Download A4 quotation PDF' })
  async downloadQuotationPdf(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const { filename, buffer } = await this.b2bService.generateQuotationPdf(tenantId, id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': buffer.length,
    });
    res.send(buffer);
  }

  // ================= 4. SALES ORDERS =================

  @Post('orders')
  @RequirePermissions(Permission.ORDERS_MANAGE)
  @ApiOperation({ summary: 'Create a B2B sales order (with soft stock reservation when confirmed)' })
  async createSalesOrder(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createSalesOrderSchema)) dto: CreateSalesOrderInput,
  ) {
    return this.b2bService.createSalesOrder(tenantId, user, dto);
  }

  @Get('orders')
  @RequireAnyPermissions(Permission.ORDERS_MANAGE, Permission.SALES_VIEW)
  @ApiOperation({ summary: 'List sales orders' })
  async listSalesOrders(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(salesOrderQuerySchema)) query: SalesOrderQueryInput,
  ) {
    return this.b2bService.listSalesOrders(tenantId, query);
  }

  @Get('orders/:id')
  @RequireAnyPermissions(Permission.ORDERS_MANAGE, Permission.SALES_VIEW)
  @ApiOperation({ summary: 'Get sales order detail with delivery challans and invoices' })
  async getSalesOrder(@CurrentTenant() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.b2bService.getSalesOrderById(tenantId, id);
  }

  @Post('orders/:id/confirm')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.ORDERS_MANAGE)
  @ApiOperation({ summary: 'Confirm a draft sales order and reserve stock' })
  async confirmSalesOrder(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.b2bService.confirmSalesOrder(tenantId, user, id);
  }

  @Post('orders/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions(Permission.ORDERS_MANAGE)
  @ApiOperation({ summary: 'Cancel a sales order and release remaining stock reservations' })
  async cancelSalesOrder(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(cancelSalesOrderSchema)) dto: CancelSalesOrderInput,
  ) {
    return this.b2bService.cancelSalesOrder(tenantId, user, id, dto);
  }

  @Get('orders/:id/pdf')
  @RequireAnyPermissions(Permission.ORDERS_MANAGE, Permission.SALES_VIEW)
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Download A4 sales order PDF' })
  async downloadSalesOrderPdf(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const { filename, buffer } = await this.b2bService.generateSalesOrderPdf(tenantId, id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': buffer.length,
    });
    res.send(buffer);
  }

  // ================= 5. DELIVERY CHALLANS & INVOICING =================

  @Post('orders/:id/challans')
  @RequirePermissions(Permission.ORDERS_MANAGE)
  @ApiOperation({ summary: 'Dispatch partial or full delivery challan for a sales order' })
  async createDeliveryChallan(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) salesOrderId: string,
    @Body(new ZodValidationPipe(createDeliveryChallanSchema)) dto: CreateDeliveryChallanInput,
  ) {
    return this.b2bService.createDeliveryChallan(tenantId, user, salesOrderId, dto);
  }

  @Get('challans')
  @RequireAnyPermissions(Permission.ORDERS_MANAGE, Permission.SALES_VIEW)
  @ApiOperation({ summary: 'List delivery challans' })
  async listDeliveryChallans(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(deliveryChallanQuerySchema)) query: DeliveryChallanQueryInput,
  ) {
    return this.b2bService.listDeliveryChallans(tenantId, query);
  }

  @Get('challans/:id')
  @RequireAnyPermissions(Permission.ORDERS_MANAGE, Permission.SALES_VIEW)
  @ApiOperation({ summary: 'Get delivery challan detail' })
  async getDeliveryChallan(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.b2bService.getDeliveryChallanById(tenantId, id);
  }

  @Get('challans/:id/pdf')
  @RequireAnyPermissions(Permission.ORDERS_MANAGE, Permission.SALES_VIEW)
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Download A4 delivery challan PDF' })
  async downloadDeliveryChallanPdf(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const { filename, buffer } = await this.b2bService.generateDeliveryChallanPdf(tenantId, id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': buffer.length,
    });
    res.send(buffer);
  }

  @Post('invoices/from-challans')
  @RequirePermissions(Permission.ORDERS_MANAGE)
  @ApiOperation({
    summary: 'Create a B2B invoice (Sale + Credit Terms) from one or more delivery challans',
  })
  async createInvoiceFromChallans(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createInvoiceFromChallansSchema))
    dto: CreateInvoiceFromChallansInput,
  ) {
    return this.b2bService.createInvoiceFromChallans(tenantId, user, dto);
  }
}
