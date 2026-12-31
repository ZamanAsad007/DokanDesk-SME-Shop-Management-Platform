import { Body, Controller, Get, Inject, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  submitReceiptFeedbackSchema,
  type SubmitReceiptFeedbackInput,
} from '@dokandesk/shared';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  PUBLIC_CATALOG_THROTTLE_LIMIT,
  PUBLIC_CATALOG_THROTTLE_TTL_MS,
  PUBLIC_ORDER_THROTTLE_LIMIT,
  PUBLIC_ORDER_THROTTLE_TTL_MS,
} from '../common/security/security.config.js';
import { SalesService } from './sales.service.js';

@ApiTags('Public Receipts')
@Controller('public/receipts')
export class SalesPublicController {
  constructor(@Inject(SalesService) private readonly salesService: SalesService) {}

  @Get(':token')
  @Throttle({
    default: { limit: PUBLIC_CATALOG_THROTTLE_LIMIT, ttl: PUBLIC_CATALOG_THROTTLE_TTL_MS },
  })
  @ApiOperation({ summary: 'View a single digital receipt via signed, expiring, revocable token' })
  async getPublicReceipt(@Param('token') token: string) {
    return this.salesService.getPublicDigitalReceipt(token);
  }

  @Post(':token/feedback')
  @Throttle({
    default: { limit: PUBLIC_ORDER_THROTTLE_LIMIT, ttl: PUBLIC_ORDER_THROTTLE_TTL_MS },
  })
  @ApiOperation({ summary: 'Submit post-purchase rating and comment for a digital receipt' })
  async submitFeedback(
    @Param('token') token: string,
    @Body(new ZodValidationPipe(submitReceiptFeedbackSchema)) dto: SubmitReceiptFeedbackInput,
  ) {
    return this.salesService.submitReceiptFeedback(token, dto);
  }
}
