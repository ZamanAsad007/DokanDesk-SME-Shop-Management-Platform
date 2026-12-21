import { Controller, Get, Inject, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { B2bService } from './b2b.service.js';

@ApiTags('Wholesale & B2B Public')
@Controller('b2b/public')
export class B2bPublicController {
  constructor(@Inject(B2bService) private readonly b2bService: B2bService) {}

  @Get('quotations/:token')
  @ApiOperation({ summary: 'View a shared quotation via public link token' })
  async getPublicQuotation(@Param('token') token: string) {
    return this.b2bService.getPublicQuotationByToken(token);
  }
}
