import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  ParseUUIDPipe,
  Inject,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { WarrantyService } from './warranty.service.js';
import {
  warrantyLookupQuerySchema,
  createWarrantyClaimSchema,
  diagnoseWarrantyClaimSchema,
  resolveWarrantyClaimSchema,
  deliverWarrantyClaimSchema,
  rejectWarrantyClaimSchema,
  warrantyClaimQuerySchema,
} from './dto/warranty.dto.js';
import type {
  WarrantyLookupQueryInput,
  CreateWarrantyClaimInput,
  DiagnoseWarrantyClaimInput,
  ResolveWarrantyClaimInput,
  DeliverWarrantyClaimInput,
  RejectWarrantyClaimInput,
  WarrantyClaimQueryInput,
} from './dto/warranty.dto.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RbacGuard } from '../auth/guards/rbac.guard.js';
import {
  RequireAnyPermissions,
  RequirePermissions,
} from '../auth/decorators/require-permissions.decorator.js';
import { CurrentTenant } from '../auth/decorators/current-tenant.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import { Permission } from '@dokandesk/shared';

@ApiTags('Warranty')
@ApiBearerAuth('JWT-auth')
@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('warranty')
export class WarrantyController {
  constructor(@Inject(WarrantyService) private readonly warrantyService: WarrantyService) {}

  @Get('lookup')
  @RequireAnyPermissions(Permission.WARRANTY_VIEW, Permission.WARRANTY_MANAGE)
  @ApiOperation({ summary: 'Lookup warranty status and history by serial/IMEI or customer phone' })
  async lookupWarranty(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(warrantyLookupQuerySchema)) query: WarrantyLookupQueryInput,
  ) {
    return this.warrantyService.lookupWarranty(tenantId, query);
  }

  @Get('serials/:serialNumber/timeline')
  @RequireAnyPermissions(
    Permission.WARRANTY_VIEW,
    Permission.WARRANTY_MANAGE,
    Permission.INVENTORY_VIEW,
  )
  @ApiOperation({ summary: 'Get complete lifecycle history timeline for a serial/IMEI' })
  async getSerialTimeline(
    @CurrentTenant() tenantId: string,
    @Param('serialNumber') serialNumber: string,
  ) {
    return this.warrantyService.getSerialTimeline(tenantId, serialNumber);
  }

  @Get('claims')
  @RequireAnyPermissions(Permission.WARRANTY_VIEW, Permission.WARRANTY_MANAGE)
  @ApiOperation({ summary: 'List warranty claims with filters' })
  async listClaims(
    @CurrentTenant() tenantId: string,
    @Query(new ZodValidationPipe(warrantyClaimQuerySchema)) query: WarrantyClaimQueryInput,
  ) {
    return this.warrantyService.listClaims(tenantId, query);
  }

  @Get('claims/:id')
  @RequireAnyPermissions(Permission.WARRANTY_VIEW, Permission.WARRANTY_MANAGE)
  @ApiOperation({ summary: 'Get warranty claim details' })
  async getClaimById(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.warrantyService.getClaimById(tenantId, id);
  }

  @Post('claims')
  @RequirePermissions(Permission.WARRANTY_MANAGE)
  @ApiOperation({ summary: 'Open/receive a warranty claim for a sold serial/IMEI' })
  async createClaim(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Body(new ZodValidationPipe(createWarrantyClaimSchema)) dto: CreateWarrantyClaimInput,
  ) {
    return this.warrantyService.createClaim(tenantId, user.sub, dto);
  }

  @Post('claims/:id/diagnose')
  @RequirePermissions(Permission.WARRANTY_MANAGE)
  @ApiOperation({ summary: 'Record diagnosis and cost estimates for a warranty claim' })
  async diagnoseClaim(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(diagnoseWarrantyClaimSchema)) dto: DiagnoseWarrantyClaimInput,
  ) {
    return this.warrantyService.diagnoseClaim(tenantId, user.sub, id, dto);
  }

  @Post('claims/:id/resolve')
  @RequirePermissions(Permission.WARRANTY_MANAGE)
  @ApiOperation({ summary: 'Resolve a warranty claim as REPAIRED or REPLACED' })
  async resolveClaim(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(resolveWarrantyClaimSchema)) dto: ResolveWarrantyClaimInput,
  ) {
    return this.warrantyService.resolveClaim(tenantId, user.sub, id, dto);
  }

  @Post('claims/:id/deliver')
  @RequirePermissions(Permission.WARRANTY_MANAGE)
  @ApiOperation({ summary: 'Mark a resolved or rejected warranty claim as DELIVERED to customer' })
  async deliverClaim(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(deliverWarrantyClaimSchema)) dto: DeliverWarrantyClaimInput,
  ) {
    return this.warrantyService.deliverClaim(tenantId, user.sub, id, dto);
  }

  @Post('claims/:id/reject')
  @RequirePermissions(Permission.WARRANTY_MANAGE)
  @ApiOperation({ summary: 'Reject a warranty claim (e.g., physical damage / void warranty)' })
  async rejectClaim(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: AuthTokenPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(rejectWarrantyClaimSchema)) dto: RejectWarrantyClaimInput,
  ) {
    return this.warrantyService.rejectClaim(tenantId, user.sub, id, dto);
  }
}
