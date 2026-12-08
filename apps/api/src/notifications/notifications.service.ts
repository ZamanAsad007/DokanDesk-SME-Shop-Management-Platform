import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  maskPhoneNumber,
  NotificationChannel,
  NotificationStatus,
  type NotificationLogsQueryInput,
} from '@dokandesk/shared';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { AppLoggerService } from '../common/logger/logger.service.js';
import { EMAIL_PROVIDER, type EmailProvider } from './providers/email-provider.interface.js';
import { SMS_PROVIDER, type SmsProvider } from './providers/sms-provider.interface.js';

export interface SendTenantEmailInput {
  tenantId: string;
  type: string;
  recipientEmail: string;
  subject: string;
  html: string;
  text: string;
  metadata?: Record<string, unknown>;
}

export interface SendTenantSmsInput {
  tenantId: string;
  type: string;
  recipientPhone: string;
  message: string;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class NotificationsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(EMAIL_PROVIDER) private readonly emailProvider: EmailProvider,
    @Inject(SMS_PROVIDER) private readonly smsProvider: SmsProvider,
    @Inject(AppLoggerService) private readonly logger: AppLoggerService,
  ) {}

  async sendEmail(input: SendTenantEmailInput) {
    try {
      const result = await this.emailProvider.sendEmail({
        to: input.recipientEmail,
        subject: input.subject,
        html: input.html,
        text: input.text,
      });

      return await this.prisma.notificationLog.create({
        data: {
          tenant_id: input.tenantId,
          channel: NotificationChannel.EMAIL,
          type: input.type,
          recipient: input.recipientEmail,
          subject: input.subject,
          body: input.text,
          status: NotificationStatus.SENT,
          provider: result.provider,
          provider_id: result.messageId,
          ...(input.metadata ? { metadata: input.metadata as Prisma.InputJsonValue } : {}),
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`Email notification failed: ${message}`, undefined, 'NotificationsService');

      return await this.prisma.notificationLog.create({
        data: {
          tenant_id: input.tenantId,
          channel: NotificationChannel.EMAIL,
          type: input.type,
          recipient: input.recipientEmail,
          subject: input.subject,
          body: input.text,
          status: NotificationStatus.FAILED,
          provider: 'smtp',
          error: message,
          ...(input.metadata ? { metadata: input.metadata as Prisma.InputJsonValue } : {}),
        },
      });
    }
  }

  async sendSms(input: SendTenantSmsInput) {
    const maskedRecipient = maskPhoneNumber(input.recipientPhone);

    try {
      const result = await this.smsProvider.sendSms({
        to: input.recipientPhone,
        message: input.message,
      });

      return await this.prisma.notificationLog.create({
        data: {
          tenant_id: input.tenantId,
          channel: NotificationChannel.SMS,
          type: input.type,
          recipient: result.maskedRecipient || maskedRecipient,
          body: input.message,
          status: NotificationStatus.SENT,
          provider: result.provider,
          provider_id: result.messageId,
          ...(input.metadata ? { metadata: input.metadata as Prisma.InputJsonValue } : {}),
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(`SMS notification failed: ${message}`, undefined, 'NotificationsService');

      return await this.prisma.notificationLog.create({
        data: {
          tenant_id: input.tenantId,
          channel: NotificationChannel.SMS,
          type: input.type,
          recipient: maskedRecipient,
          body: input.message,
          status: NotificationStatus.FAILED,
          provider: 'mock-sms',
          error: message,
          ...(input.metadata ? { metadata: input.metadata as Prisma.InputJsonValue } : {}),
        },
      });
    }
  }

  async listLogs(tenantId: string, query: NotificationLogsQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.NotificationLogWhereInput = {
      tenant_id: tenantId,
      ...(query.channel ? { channel: query.channel } : {}),
      ...(query.type ? { type: query.type } : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.notificationLog.findMany({
        where,
        orderBy: { created_at: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.notificationLog.count({ where }),
    ]);

    return {
      items: items.map((row) => ({
        id: row.id,
        channel: row.channel,
        type: row.type,
        recipient: row.recipient,
        subject: row.subject,
        body: row.body,
        status: row.status,
        provider: row.provider,
        providerId: row.provider_id,
        error: row.error,
        metadata: row.metadata,
        createdAt: row.created_at,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
