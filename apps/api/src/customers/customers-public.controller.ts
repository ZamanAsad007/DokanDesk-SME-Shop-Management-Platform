import { Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  publicOptOutToggleSchema,
  publicStatementQuerySchema,
  submitPublicDuePaymentSchema,
  type PublicOptOutToggleInput,
  type PublicStatementQueryInput,
  type SubmitPublicDuePaymentInput,
} from '@dokandesk/shared';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  PUBLIC_CATALOG_THROTTLE_LIMIT,
  PUBLIC_CATALOG_THROTTLE_TTL_MS,
  PUBLIC_ORDER_THROTTLE_LIMIT,
  PUBLIC_ORDER_THROTTLE_TTL_MS,
} from '../common/security/security.config.js';
import { CustomersService } from './customers.service.js';

@ApiTags('Public Customer E-Statements & Pay My Due')
@Controller('public/statements')
export class CustomersPublicController {
  constructor(@Inject(CustomersService) private readonly customersService: CustomersService) {}

  @Get(':token')
  @Throttle({
    default: { limit: PUBLIC_CATALOG_THROTTLE_LIMIT, ttl: PUBLIC_CATALOG_THROTTLE_TTL_MS },
  })
  @ApiOperation({ summary: 'View a customer e-statement via signed, expiring, revocable token' })
  async getPublicStatement(
    @Param('token') token: string,
    @Query(new ZodValidationPipe(publicStatementQuerySchema)) query: PublicStatementQueryInput,
  ) {
    return this.customersService.getPublicCustomerStatement(token, query);
  }

  @Post(':token/pay-due')
  @Throttle({
    default: { limit: PUBLIC_ORDER_THROTTLE_LIMIT, ttl: PUBLIC_ORDER_THROTTLE_TTL_MS },
  })
  @ApiOperation({
    summary: 'Submit a mock Pay My Due request (creates pending collection for shop approval)',
  })
  async submitPayDue(
    @Param('token') token: string,
    @Body(new ZodValidationPipe(submitPublicDuePaymentSchema)) dto: SubmitPublicDuePaymentInput,
  ) {
    return this.customersService.submitPublicDuePayment(token, dto);
  }

  @Post(':token/opt-out')
  @Throttle({
    default: { limit: PUBLIC_ORDER_THROTTLE_LIMIT, ttl: PUBLIC_ORDER_THROTTLE_TTL_MS },
  })
  @ApiOperation({ summary: 'Toggle SMS or WhatsApp opt-out preference from customer e-statement' })
  async toggleOptOut(
    @Param('token') token: string,
    @Body(new ZodValidationPipe(publicOptOutToggleSchema)) dto: PublicOptOutToggleInput,
  ) {
    return this.customersService.togglePublicCustomerOptOut(token, dto);
  }
}
