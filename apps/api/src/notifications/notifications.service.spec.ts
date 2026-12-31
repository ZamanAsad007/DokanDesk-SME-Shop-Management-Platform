import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MessagingChannel, MessagingPurpose, NotificationStatus } from '@dokandesk/shared';
import { NotificationsService } from './notifications.service.js';
import {
  MessagingProviderRegistry,
  MockSmsMessagingProvider,
  MockWhatsAppMessagingProvider,
} from './providers/mock-messaging.providers.js';

describe('NotificationsService (Messaging & Opt-out)', () => {
  let prismaMock: any;
  let loggerMock: any;
  let registry: MessagingProviderRegistry;
  let service: NotificationsService;

  beforeEach(() => {
    loggerMock = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
    const sms = new MockSmsMessagingProvider(loggerMock);
    const wa = new MockWhatsAppMessagingProvider(loggerMock);
    registry = new MessagingProviderRegistry(sms, wa);

    prismaMock = {
      customer: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
      messagingOptOut: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
      notificationLog: {
        create: vi.fn().mockImplementation(async ({ data }) => ({ id: 'log-1', ...data })),
      },
    };

    service = new NotificationsService(
      prismaMock,
      { sendEmail: vi.fn() },
      { sendSms: vi.fn() },
      loggerMock,
      registry,
    );
  });

  it('dispatches WhatsApp message via mock provider and masks phone number', async () => {
    const res = await service.sendCustomerMessage({
      tenantId: 't1',
      channel: MessagingChannel.WHATSAPP,
      type: MessagingPurpose.RECEIPT,
      purpose: MessagingPurpose.RECEIPT,
      recipientPhone: '+8801712345678',
      message: 'Your receipt is ready',
    });

    expect(res.skipped).toBe(false);
    expect(res.log.status).toBe(NotificationStatus.SENT);
    expect(res.log.provider).toBe('mock-whatsapp');
    expect(res.log.recipient).toBe('+880****78');
  });

  it('skips dispatch and logs SKIPPED when recipient has opted out', async () => {
    prismaMock.messagingOptOut.findFirst.mockResolvedValue({ id: 'opt-1' });

    const res = await service.sendCustomerMessage({
      tenantId: 't1',
      channel: MessagingChannel.SMS,
      type: MessagingPurpose.DUE_REMINDER,
      purpose: MessagingPurpose.DUE_REMINDER,
      recipientPhone: '+8801712345678',
      message: 'Due reminder',
    });

    expect(res.skipped).toBe(true);
    expect(res.reason).toBe('OPTED_OUT');
    expect(res.log.status).toBe(NotificationStatus.SKIPPED);
    expect(res.log.provider).toBe('opt-out-guard');
  });
});
