import { Controller, Get, Inject, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  PUBLIC_CATALOG_THROTTLE_LIMIT,
  PUBLIC_CATALOG_THROTTLE_TTL_MS,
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
}
