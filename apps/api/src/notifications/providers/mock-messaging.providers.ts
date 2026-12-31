import crypto from 'node:crypto';
import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { ApiErrorCode, maskPhoneNumber, MessagingChannel } from '@dokandesk/shared';
import { AppLoggerService } from '../../common/logger/logger.service.js';
import type {
  MessagingProvider,
  MessagingSendInput,
  MessagingSendResult,
} from './messaging-provider.interface.js';

@Injectable()
export class MockSmsMessagingProvider implements MessagingProvider {
  readonly code = 'mock-sms';
  readonly channel = MessagingChannel.SMS;
  readonly displayName = 'Mock SMS Gateway';

  constructor(@Inject(AppLoggerService) private readonly logger: AppLoggerService) {}

  async sendMessage(input: MessagingSendInput): Promise<MessagingSendResult> {
    const maskedRecipient = maskPhoneNumber(input.to);
    const messageId = `mock-sms-${crypto.randomUUID()}`;

    // Never log full phone numbers per security guidelines
    this.logger.log(
      `[MOCK_SMS] Dispatched ${input.purpose ?? 'GENERAL'} ${messageId} to ${maskedRecipient}`,
      'MockSmsMessagingProvider',
    );

    return {
      provider: this.code,
      channel: this.channel,
      messageId,
      maskedRecipient,
    };
  }
}

@Injectable()
export class MockWhatsAppMessagingProvider implements MessagingProvider {
  readonly code = 'mock-whatsapp';
  readonly channel = MessagingChannel.WHATSAPP;
  readonly displayName = 'Mock WhatsApp Business API';

  constructor(@Inject(AppLoggerService) private readonly logger: AppLoggerService) {}

  async sendMessage(input: MessagingSendInput): Promise<MessagingSendResult> {
    const maskedRecipient = maskPhoneNumber(input.to);
    const messageId = `mock-wa-${crypto.randomUUID()}`;

    // Never log full phone numbers per security guidelines
    this.logger.log(
      `[MOCK_WHATSAPP] Dispatched ${input.purpose ?? 'GENERAL'} ${messageId} to ${maskedRecipient}`,
      'MockWhatsAppMessagingProvider',
    );

    return {
      provider: this.code,
      channel: this.channel,
      messageId,
      maskedRecipient,
    };
  }
}

@Injectable()
export class MessagingProviderRegistry {
  private readonly providers = new Map<MessagingChannel, MessagingProvider>();

  constructor(
    @Inject(MockSmsMessagingProvider) smsProvider: MockSmsMessagingProvider,
    @Inject(MockWhatsAppMessagingProvider) whatsappProvider: MockWhatsAppMessagingProvider,
  ) {
    this.providers.set(MessagingChannel.SMS, smsProvider);
    this.providers.set(MessagingChannel.WHATSAPP, whatsappProvider);
  }

  getProvider(channel: MessagingChannel): MessagingProvider {
    const provider = this.providers.get(channel);
    if (!provider) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Unsupported messaging channel '${String(channel)}'`,
      });
    }
    return provider;
  }

  listProviders() {
    return Array.from(this.providers.values()).map((p) => ({
      code: p.code,
      channel: p.channel,
      displayName: p.displayName,
      isMock: true,
    }));
  }
}
