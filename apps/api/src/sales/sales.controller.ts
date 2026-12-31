import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Body,
  Query,
  Headers,
  UseGuards,
  ParseUUIDPipe,
  Inject,
  Res,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiProduces, ApiHeader } from '@nestjs/swagger';
import type { Response } from 'express';
import { SalesService } from './sales.service.js';
import {
  createSaleSchema,
  saleQuerySchema,
  createHeldCartSchema,
  heldCartQuerySchema,
  createSaleReturnSchema,
  voidSaleSchema,
  openShiftSchema,
  closeShiftSchema,
  shiftCashMovementSchema,
  shiftQuerySchema,
} from './dto/sales.dto.js';
import type {
  CreateSaleDto,
  SaleQueryInput,
  CreateHeldCartDto,
  HeldCartQueryInput,
  CreateSaleReturnDto,
  VoidSaleDto,
  OpenShiftDto,
  CloseShiftDto,
  ShiftCashMovementDto,
  ShiftQueryInput,
} from './dto/sales.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import { BranchAccessGuard } from '../auth/guards/branch-access.guard.js';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  Permission,
  createPublicLinkSchema,
  sendReceiptMessageSchema,
  type CreatePublicLinkInput,
  type SendReceiptMessageInput,
} from '@dokandesk/shared';

@ApiTags('Sales')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard, BranchAccessGuard)
@Controller('sales')
export class SalesController {
  constructor(@Inject(SalesService) private readonly salesService: SalesService) {}

  // ================= 1. HELD CARTS (STATIC ROUTES FIRST) =================

  @Post('held-carts')
  @RequirePermissions(Permission.SALES_CREATE)
  @ApiOperation({ summary: 'Hold/park a POS cart for later checkout' })
  async createHeldCart(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createHeldCartSchema)) dto: CreateHeldCartDto,
  ) {
    return this.salesService.createHeldCart(tenantId, user, dto);
  }

  @Get('held-carts')
  @RequirePermissions(Permission.SALES_VIEW)
  @ApiOperation({ summary: 'List held POS carts' })
  async listHeldCarts(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(heldCartQuerySchema)) query: HeldCartQueryInput,
  ) {
    return this.salesService.listHeldCarts(tenantId, query);
  }

  @Get('held-carts/:id')
  @RequirePermissions(Permission.SALES_VIEW)
  @ApiOperation({ summary: 'Get a held cart by ID' })
  async getHeldCart(@CurrentTenant() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.salesService.getHeldCartById(tenantId, id);
  }

  @Post('held-carts/:id/resume')
  @RequirePermissions(Permission.SALES_CREATE)
  @ApiOperation({ summary: 'Resume a held cart and remove it from parked list' })
  async resumeHeldCart(@CurrentTenant() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.salesService.resumeHeldCart(tenantId, id);
  }

  @Delete('held-carts/:id')
  @RequirePermissions(Permission.SALES_CREATE)
  @ApiOperation({ summary: 'Discard a held cart' })
  async deleteHeldCart(@CurrentTenant() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.salesService.deleteHeldCart(tenantId, id);
  }

  // ================= 2. SHIFTS (P1) =================

  @Post('shifts/open')
  @RequirePermissions(Permission.SALES_SHIFT_MANAGE)
  @ApiOperation({ summary: 'Open a cashier shift with starting float' })
  async openShift(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(openShiftSchema)) dto: OpenShiftDto,
  ) {
    return this.salesService.openShift(tenantId, user, dto);
  }

  @Get('shifts/current')
  @RequirePermissions(Permission.SALES_SHIFT_MANAGE)
  @ApiOperation({ summary: 'Get current open shift for authenticated user' })
  async getCurrentShift(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Query('branchId') branchId?: string,
  ) {
    return this.salesService.getCurrentShift(tenantId, user.sub, branchId);
  }

  @Get('shifts')
  @RequirePermissions(Permission.SALES_SHIFT_MANAGE)
  @ApiOperation({ summary: 'List shifts with filters' })
  async listShifts(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(shiftQuerySchema)) query: ShiftQueryInput,
  ) {
    return this.salesService.listShifts(tenantId, query);
  }

  @Post('shifts/:id/cash-movements')
  @RequirePermissions(Permission.SALES_SHIFT_MANAGE)
  @ApiOperation({ summary: 'Record cash-in or cash-out movement during an open shift' })
  async recordShiftCashMovement(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(shiftCashMovementSchema)) dto: ShiftCashMovementDto,
  ) {
    return this.salesService.recordShiftCashMovement(tenantId, user, id, dto);
  }

  @Post('shifts/:id/close')
  @RequirePermissions(Permission.SALES_SHIFT_MANAGE)
  @ApiOperation({ summary: 'Close shift with counted cash and generate variance + Z report' })
  async closeShift(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(closeShiftSchema)) dto: CloseShiftDto,
  ) {
    return this.salesService.closeShift(tenantId, user, id, dto);
  }

  @Get('shifts/:id/z-report')
  @RequirePermissions(Permission.SALES_SHIFT_MANAGE)
  @ApiOperation({ summary: 'Get Z report for a shift' })
  async getShiftZReport(@CurrentTenant() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.salesService.getShiftZReport(tenantId, id);
  }

  // ================= 3. CHECKOUT & SALES INVOICES =================

  @Post()
  @RequirePermissions(Permission.SALES_CREATE)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: false,
    description: 'Optional client-generated idempotency key to prevent duplicate sales on retries',
  })
  @ApiOperation({ summary: 'Execute transactional POS checkout' })
  async checkout(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createSaleSchema)) dto: CreateSaleDto,
    @Headers('idempotency-key') idempotencyKeyHeader?: string,
  ) {
    return this.salesService.checkout(tenantId, user, dto, idempotencyKeyHeader);
  }

  @Get()
  @RequirePermissions(Permission.SALES_VIEW)
  @ApiOperation({ summary: 'List sales invoices with filters and pagination' })
  async listSales(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(saleQuerySchema)) query: SaleQueryInput,
  ) {
    return this.salesService.listSales(tenantId, query);
  }

  @Get(':id')
  @RequirePermissions(Permission.SALES_VIEW)
  @ApiOperation({ summary: 'Get sale invoice details as JSON' })
  async getSale(@CurrentTenant() tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.salesService.getSaleById(tenantId, id);
  }

  @Get(':id/receipt')
  @RequirePermissions(Permission.SALES_VIEW)
  @ApiProduces('text/html')
  @ApiOperation({ summary: 'Get 80mm thermal print receipt HTML for a sale' })
  async getSaleReceiptHtml(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const html = await this.salesService.getSaleReceiptHtml(tenantId, id);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  }

  @Get(':id/pdf')
  @RequirePermissions(Permission.SALES_VIEW)
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'Download A4 tax invoice PDF for a sale' })
  async getSaleInvoicePdf(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const { filename, buffer } = await this.salesService.getSaleInvoicePdf(tenantId, id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', buffer.length.toString());
    res.send(buffer);
  }

  @Post(':id/returns')
  @RequirePermissions(Permission.SALES_RETURN)
  @ApiOperation({ summary: 'Process partial or full sale return with stock & ledger reversal' })
  async createReturn(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(createSaleReturnSchema)) dto: CreateSaleReturnDto,
  ) {
    return this.salesService.createReturn(tenantId, user, id, dto);
  }

  @Post(':id/void')
  @RequirePermissions(Permission.SALES_VOID)
  @ApiOperation({ summary: 'Void a sale invoice with Manager PIN approval' })
  async voidSale(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(voidSaleSchema)) dto: VoidSaleDto,
  ) {
    return this.salesService.voidSale(tenantId, user, id, dto);
  }

  // ================= 4. DIGITAL RECEIPT LINKS =================

  @Post(':id/receipt-link')
  @RequirePermissions(Permission.SALES_CREATE)
  @ApiOperation({ summary: 'Generate a signed, expiring, revocable digital receipt link' })
  async createDigitalReceiptLink(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(createPublicLinkSchema)) dto: CreatePublicLinkInput,
  ) {
    return this.salesService.createDigitalReceiptLink(tenantId, user.sub, id, dto);
  }

  @Get(':id/receipt-links')
  @RequirePermissions(Permission.SALES_VIEW)
  @ApiOperation({ summary: 'List digital receipt links issued for a sale' })
  async listDigitalReceiptLinks(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.salesService.listDigitalReceiptLinks(tenantId, id);
  }

  @Post(':id/receipt-links/:linkId/revoke')
  @RequirePermissions(Permission.SALES_CREATE)
  @ApiOperation({ summary: 'Revoke a digital receipt link' })
  async revokeDigitalReceiptLink(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('linkId', ParseUUIDPipe) linkId: string,
  ) {
    return this.salesService.revokeDigitalReceiptLink(tenantId, user.sub, id, linkId);
  }

  @Post(':id/send-receipt')
  @RequirePermissions(Permission.SALES_CREATE)
  @ApiOperation({ summary: 'Send digital receipt link via SMS or WhatsApp (respects opt-out)' })
  async sendDigitalReceiptMessage(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(sendReceiptMessageSchema)) dto: SendReceiptMessageInput,
  ) {
    return this.salesService.sendDigitalReceiptMessage(tenantId, user.sub, id, dto);
  }
}
