import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { EMAIL_PROVIDER } from './providers/email-provider.interface.js';
import { SmtpEmailProvider } from './providers/smtp-email.provider.js';
import { SMS_PROVIDER } from './providers/sms-provider.interface.js';
import { MockSmsProvider } from './providers/mock-sms.provider.js';
import {
  MessagingProviderRegistry,
  MockSmsMessagingProvider,
  MockWhatsAppMessagingProvider,
} from './providers/mock-messaging.providers.js';
import { NotificationsService } from './notifications.service.js';
import { NotificationsController } from './notifications.controller.js';

@Module({
  imports: [AuthModule],
  controllers: [NotificationsController],
  providers: [
    {
      provide: EMAIL_PROVIDER,
      useClass: SmtpEmailProvider,
    },
    {
      provide: SMS_PROVIDER,
      useClass: MockSmsProvider,
    },
    MockSmsMessagingProvider,
    MockWhatsAppMessagingProvider,
    MessagingProviderRegistry,
    NotificationsService,
  ],
  exports: [NotificationsService, EMAIL_PROVIDER, SMS_PROVIDER, MessagingProviderRegistry],
})
export class NotificationsModule {}
