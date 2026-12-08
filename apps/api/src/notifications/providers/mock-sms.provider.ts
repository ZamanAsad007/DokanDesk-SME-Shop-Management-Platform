import crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { maskPhoneNumber } from '@dokandesk/shared';
import { AppLoggerService } from '../../common/logger/logger.service.js';
import type { SmsProvider, SmsSendInput, SmsSendResult } from './sms-provider.interface.js';

@Injectable()
export class MockSmsProvider implements SmsProvider {
  constructor(@Inject(AppLoggerService) private readonly logger: AppLoggerService) {}

  async sendSms(input: SmsSendInput): Promise<SmsSendResult> {
    const maskedRecipient = maskPhoneNumber(input.to);
    const messageId = `mock-sms-${crypto.randomUUID()}`;

    // Never log full phone numbers per security guidelines
    this.logger.log(
      `[MOCK_SMS] Dispatched SMS ${messageId} to ${maskedRecipient}`,
      'MockSmsProvider',
    );

    return {
      provider: 'mock-sms',
      messageId,
      maskedRecipient,
    };
  }
}
