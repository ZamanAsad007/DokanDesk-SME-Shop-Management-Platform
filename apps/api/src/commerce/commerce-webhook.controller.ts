import { Body, Controller, Headers, Inject, Param, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import {
  COURIER_WEBHOOK_THROTTLE_LIMIT,
  COURIER_WEBHOOK_THROTTLE_TTL_MS,
} from '../common/security/security.config.js';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe.js';
import {
  courierWebhookPayloadSchema,
  type CourierWebhookPayloadInput,
} from './dto/commerce.dto.js';
import { ShipmentsService } from './shipments.service.js';

@ApiTags('Courier Webhooks')
@Controller('commerce/webhooks')
export class CommerceWebhookController {
  constructor(@Inject(ShipmentsService) private readonly shipmentsService: ShipmentsService) {}

  @Post('courier/:providerCode')
  @Throttle({
    default: { limit: COURIER_WEBHOOK_THROTTLE_LIMIT, ttl: COURIER_WEBHOOK_THROTTLE_TTL_MS },
  })
  @ApiOperation({ summary: 'Ingest tracking status webhook from a courier provider' })
  async handleCourierWebhook(
    @Param('providerCode') providerCode: string,
    @Body(new ZodValidationPipe(courierWebhookPayloadSchema)) payload: CourierWebhookPayloadInput,
    @Headers('x-webhook-signature') signature: string | undefined,
    @Req() req: Request,
  ) {
    const rawBody =
      typeof (req as Request & { rawBody?: unknown }).rawBody === 'string'
        ? String((req as Request & { rawBody?: unknown }).rawBody)
        : JSON.stringify(req.body ?? payload);
    return this.shipmentsService.ingestProviderWebhook(providerCode, payload, rawBody, signature);
  }
}
