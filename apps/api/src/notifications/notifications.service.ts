import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma, NotificationChannel as PrismaNotificationChannel } from '@prisma/client';
import {
  ApiErrorCode,
  maskPhoneNumber,
  MessagingChannel,
  MessagingPurpose,
  normalizePhoneForOptOut,
  NotificationChannel,
  NotificationStatus,
  type CreateMessagingOptOutInput,
  type MessagingOptOutQueryInput,
  type NotificationLogsQueryInput,
} from '@dokandesk/shared';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { AppLoggerService } from '../common/logger/logger.service.js';
import { EMAIL_PROVIDER, type EmailProvider } from './providers/email-provider.interface.js';
import { SMS_PROVIDER, type SmsProvider } from './providers/sms-provider.interface.js';
import { MessagingProviderRegistry } from './providers/mock-messaging.providers.js';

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
  customerId?: string;
  metadata?: Record<string, unknown>;
}

export interface SendCustomerMessageInput {
  tenantId: string;
  channel: MessagingChannel;
  type: string;
  purpose?: MessagingPurpose;
  recipientPhone: string;
  message: string;
  customerId?: string | null;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class NotificationsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(EMAIL_PROVIDER) private readonly emailProvider: EmailProvider,
    @Inject(SMS_PROVIDER) private readonly smsProvider: SmsProvider,
    @Inject(AppLoggerService) private readonly logger: AppLoggerService,
    @Optional()
    @Inject(MessagingProviderRegistry)
    private readonly messagingRegistry?: MessagingProviderRegistry,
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

  async isRecipientOptedOut(
    tenantId: string,
    channel: MessagingChannel,
    recipientPhone: string,
    customerId?: string | null,
  ): Promise<boolean> {
    const normalized = normalizePhoneForOptOut(recipientPhone);

    if (customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: customerId, tenant_id: tenantId },
        select: { sms_opt_out: true, whatsapp_opt_out: true },
      });
      if (customer) {
        if (channel === MessagingChannel.SMS && customer.sms_opt_out) return true;
        if (channel === MessagingChannel.WHATSAPP && customer.whatsapp_opt_out) return true;
      }
    }

    if (normalized) {
      const prismaChannel =
        channel === MessagingChannel.WHATSAPP
          ? PrismaNotificationChannel.WHATSAPP
          : PrismaNotificationChannel.SMS;

      const optOutRow = await this.prisma.messagingOptOut.findFirst({
        where: {
          tenant_id: tenantId,
          channel: prismaChannel,
          phone_normalized: normalized,
          opted_in_at: null,
        },
        select: { id: true },
      });
      if (optOutRow) return true;

      if (!customerId) {
        const matchedCustomer = await this.prisma.customer.findFirst({
          where: {
            tenant_id: tenantId,
            phone: { in: [recipientPhone.trim(), normalized] },
            ...(channel === MessagingChannel.SMS
              ? { sms_opt_out: true }
              : { whatsapp_opt_out: true }),
          },
          select: { id: true },
        });
        if (matchedCustomer) return true;
      }
    }

    return false;
  }

  async sendCustomerMessage(input: SendCustomerMessageInput) {
    const maskedRecipient = maskPhoneNumber(input.recipientPhone);
    const prismaChannel =
      input.channel === MessagingChannel.WHATSAPP
        ? PrismaNotificationChannel.WHATSAPP
        : PrismaNotificationChannel.SMS;

    const optedOut = await this.isRecipientOptedOut(
      input.tenantId,
      input.channel,
      input.recipientPhone,
      input.customerId,
    );

    if (optedOut) {
      const log = await this.prisma.notificationLog.create({
        data: {
          tenant_id: input.tenantId,
          channel: prismaChannel,
          type: input.type,
          recipient: maskedRecipient,
          body: input.message,
          status: NotificationStatus.SKIPPED,
          provider: 'opt-out-guard',
          error: `Recipient opted out of ${input.channel} notifications`,
          ...(input.metadata ? { metadata: input.metadata as Prisma.InputJsonValue } : {}),
        },
      });
      return { skipped: true, reason: 'OPTED_OUT', log };
    }

    try {
      const result = this.messagingRegistry
        ? await this.messagingRegistry.getProvider(input.channel).sendMessage({
            to: input.recipientPhone,
            channel: input.channel,
            message: input.message,
            purpose: input.purpose,
            metadata: input.metadata,
          })
        : await this.smsProvider.sendSms({
            to: input.recipientPhone,
            message: input.message,
          });

      const log = await this.prisma.notificationLog.create({
        data: {
          tenant_id: input.tenantId,
          channel: prismaChannel,
          type: input.type,
          recipient: result.maskedRecipient || maskedRecipient,
          body: input.message,
          status: NotificationStatus.SENT,
          provider: result.provider,
          provider_id: result.messageId,
          ...(input.metadata ? { metadata: input.metadata as Prisma.InputJsonValue } : {}),
        },
      });
      return { skipped: false, reason: null, log };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `${input.channel} notification failed: ${message}`,
        undefined,
        'NotificationsService',
      );

      const log = await this.prisma.notificationLog.create({
        data: {
          tenant_id: input.tenantId,
          channel: prismaChannel,
          type: input.type,
          recipient: maskedRecipient,
          body: input.message,
          status: NotificationStatus.FAILED,
          provider: input.channel === MessagingChannel.WHATSAPP ? 'mock-whatsapp' : 'mock-sms',
          error: message,
          ...(input.metadata ? { metadata: input.metadata as Prisma.InputJsonValue } : {}),
        },
      });
      return { skipped: false, reason: 'FAILED', log };
    }
  }

  async sendSms(input: SendTenantSmsInput) {
    const result = await this.sendCustomerMessage({
      tenantId: input.tenantId,
      channel: MessagingChannel.SMS,
      type: input.type,
      recipientPhone: input.recipientPhone,
      message: input.message,
      customerId: input.customerId,
      metadata: input.metadata,
    });
    return result.log;
  }

  listProviders() {
    return this.messagingRegistry ? this.messagingRegistry.listProviders() : [];
  }

  async recordOptOut(
    tenantId: string,
    userId: string | null,
    dto: CreateMessagingOptOutInput,
    source = 'STAFF',
  ) {
    let rawPhone = dto.phone?.trim() ?? '';
    let customerId: string | null = dto.customerId ?? null;

    if (customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: customerId, tenant_id: tenantId },
        select: { id: true, phone: true },
      });
      if (!customer) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Customer not found for this tenant',
        });
      }
      if (!rawPhone) {
        rawPhone = customer.phone?.trim() ?? '';
      }
    }

    const normalized = normalizePhoneForOptOut(rawPhone);
    if (!normalized) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'A valid phone number is required to record opt-out',
      });
    }

    const masked = maskPhoneNumber(rawPhone);
    const prismaChannel =
      dto.channel === MessagingChannel.WHATSAPP
        ? PrismaNotificationChannel.WHATSAPP
        : PrismaNotificationChannel.SMS;
    const now = new Date();

    const optOut = await this.prisma.$transaction(async (tx) => {
      const record = await tx.messagingOptOut.upsert({
        where: {
          tenant_id_channel_phone_normalized: {
            tenant_id: tenantId,
            channel: prismaChannel,
            phone_normalized: normalized,
          },
        },
        create: {
          tenant_id: tenantId,
          customer_id: customerId,
          channel: prismaChannel,
          phone_normalized: normalized,
          phone_masked: masked,
          reason: dto.reason ?? null,
          source,
          opted_out_at: now,
          opted_in_at: null,
          created_by: userId,
        },
        update: {
          customer_id: customerId ?? undefined,
          phone_masked: masked,
          reason: dto.reason ?? null,
          source,
          opted_out_at: now,
          opted_in_at: null,
        },
      });

      if (customerId) {
        await tx.customer.update({
          where: { id: customerId },
          data: {
            ...(dto.channel === MessagingChannel.SMS
              ? { sms_opt_out: true }
              : { whatsapp_opt_out: true }),
            opt_out_updated_at: now,
          },
        });
      }

      return record;
    });

    return {
      id: optOut.id,
      channel: optOut.channel,
      customerId: optOut.customer_id,
      phoneMasked: optOut.phone_masked,
      reason: optOut.reason,
      source: optOut.source,
      isActive: optOut.opted_in_at === null,
      optedOutAt: optOut.opted_out_at,
      optedInAt: optOut.opted_in_at,
    };
  }

  async optInById(tenantId: string, optOutId: string) {
    const existing = await this.prisma.messagingOptOut.findFirst({
      where: { id: optOutId, tenant_id: tenantId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Opt-out record not found',
      });
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const record = await tx.messagingOptOut.update({
        where: { id: existing.id },
        data: { opted_in_at: now },
      });

      if (existing.customer_id) {
        await tx.customer.update({
          where: { id: existing.customer_id },
          data: {
            ...(existing.channel === PrismaNotificationChannel.SMS
              ? { sms_opt_out: false }
              : { whatsapp_opt_out: false }),
            opt_out_updated_at: now,
          },
        });
      }

      return record;
    });

    return {
      id: updated.id,
      channel: updated.channel,
      customerId: updated.customer_id,
      phoneMasked: updated.phone_masked,
      isActive: false,
      optedOutAt: updated.opted_out_at,
      optedInAt: updated.opted_in_at,
    };
  }

  async setCustomerChannelOptOut(
    tenantId: string,
    userId: string | null,
    customerId: string,
    channel: MessagingChannel,
    optedOut: boolean,
    reason?: string | null,
    source = 'CUSTOMER_PORTAL',
  ) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, tenant_id: tenantId },
      select: { id: true, phone: true },
    });
    if (!customer) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Customer not found',
      });
    }

    const now = new Date();
    const prismaChannel =
      channel === MessagingChannel.WHATSAPP
        ? PrismaNotificationChannel.WHATSAPP
        : PrismaNotificationChannel.SMS;

    if (optedOut) {
      if (customer.phone && normalizePhoneForOptOut(customer.phone)) {
        return this.recordOptOut(
          tenantId,
          userId,
          {
            channel,
            customerId: customer.id,
            phone: customer.phone,
            reason: reason ?? null,
          },
          source,
        );
      }

      await this.prisma.customer.update({
        where: { id: customer.id },
        data: {
          ...(channel === MessagingChannel.SMS
            ? { sms_opt_out: true }
            : { whatsapp_opt_out: true }),
          opt_out_updated_at: now,
        },
      });
      return { channel, customerId: customer.id, isActive: true, optedOutAt: now };
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.customer.update({
        where: { id: customer.id },
        data: {
          ...(channel === MessagingChannel.SMS
            ? { sms_opt_out: false }
            : { whatsapp_opt_out: false }),
          opt_out_updated_at: now,
        },
      });

      const normalized = customer.phone ? normalizePhoneForOptOut(customer.phone) : '';
      await tx.messagingOptOut.updateMany({
        where: {
          tenant_id: tenantId,
          channel: prismaChannel,
          opted_in_at: null,
          OR: [
            { customer_id: customer.id },
            ...(normalized ? [{ phone_normalized: normalized }] : []),
          ],
        },
        data: { opted_in_at: now },
      });
    });

    return { channel, customerId: customer.id, isActive: false, optedInAt: now };
  }

  async listOptOuts(tenantId: string, query: MessagingOptOutQueryInput) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.MessagingOptOutWhereInput = {
      tenant_id: tenantId,
      ...(query.channel
        ? {
            channel:
              query.channel === MessagingChannel.WHATSAPP
                ? PrismaNotificationChannel.WHATSAPP
                : PrismaNotificationChannel.SMS,
          }
        : {}),
      ...(query.activeOnly ? { opted_in_at: null } : {}),
      ...(query.search
        ? {
            OR: [
              { phone_masked: { contains: query.search, mode: 'insensitive' } },
              { reason: { contains: query.search, mode: 'insensitive' } },
              { customer: { name: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      this.prisma.messagingOptOut.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true } },
        },
        orderBy: { opted_out_at: 'desc' },
        skip,
        take: limit,
      }),
      this.prisma.messagingOptOut.count({ where }),
    ]);

    return {
      items: items.map((row) => ({
        id: row.id,
        channel: row.channel,
        customerId: row.customer_id,
        customerName: row.customer?.name ?? null,
        phoneMasked: row.phone_masked,
        reason: row.reason,
        source: row.source,
        isActive: row.opted_in_at === null,
        optedOutAt: row.opted_out_at,
        optedInAt: row.opted_in_at,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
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
