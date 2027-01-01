import crypto from 'node:crypto';
import {
  Inject,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { Prisma, WebhookDeliveryStatus } from '@prisma/client';
import {
  ApiErrorCode,
  computeWebhookBackoffMs,
  WebhookEvent,
  type CreateWebhookEndpointInput,
  type UpdateWebhookEndpointInput,
  type WebhookDeliveryQueryInput,
} from '@dokandesk/shared';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { AppLoggerService } from '../common/logger/logger.service.js';
import {
  buildSignedWebhookHeaders,
  decryptWebhookSecret,
  generateWebhookSecret,
} from './integrations.crypto.js';

export interface WebhookDeliveryJobPayload {
  deliveryId: string;
  tenantId: string;
}

const WEBHOOK_ENDPOINT_PUBLIC_SELECT = {
  id: true,
  tenant_id: true,
  name: true,
  url: true,
  events: true,
  secret_prefix: true,
  is_active: true,
  max_retries: true,
  timeout_ms: true,
  last_triggered_at: true,
  last_success_at: true,
  last_failure_at: true,
  consecutive_failures: true,
  created_by: true,
  created_at: true,
  updated_at: true,
} satisfies Prisma.WebhookEndpointSelect;

export type SafeWebhookEndpointRecord = Prisma.WebhookEndpointGetPayload<{
  select: typeof WEBHOOK_ENDPOINT_PUBLIC_SELECT;
}>;

function createRedisConnection(redisUrl: string): Redis {
  return new Redis(redisUrl, {
    maxRetriesPerRequest: null,
  });
}

@Injectable()
export class WebhooksService implements OnModuleInit, OnModuleDestroy {
  private queueConnection: Redis | null = null;
  private workerConnection: Redis | null = null;
  private queue: Queue<WebhookDeliveryJobPayload> | null = null;
  private worker: Worker<WebhookDeliveryJobPayload> | null = null;
  private readonly queueName: string;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AppLoggerService) private readonly logger: AppLoggerService,
  ) {
    this.queueName =
      process.env.NODE_ENV === 'test'
        ? `webhook-deliveries-${crypto.randomUUID().slice(0, 8)}`
        : 'webhook-deliveries';
  }

  async onModuleInit(): Promise<void> {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    try {
      this.queueConnection = createRedisConnection(redisUrl);
      this.workerConnection = createRedisConnection(redisUrl);

      this.queue = new Queue<WebhookDeliveryJobPayload>(this.queueName, {
        connection: this.queueConnection as any,
      });

      this.worker = new Worker<WebhookDeliveryJobPayload>(
        this.queueName,
        async (job: Job<WebhookDeliveryJobPayload>) => {
          await this.deliverById(job.data.deliveryId);
        },
        { connection: this.workerConnection as any, concurrency: 5 },
      );

      this.worker.on('error', (err) => {
        this.logger.error(`Webhook worker error: ${err.message}`, err.stack, 'WebhooksService');
      });
    } catch (err) {
      this.logger.warn(
        `Webhook BullMQ initialization skipped: ${err instanceof Error ? err.message : String(err)}`,
        'WebhooksService',
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await this.worker.close().catch(() => undefined);
      this.worker = null;
    }
    if (this.queue) {
      await this.queue.close().catch(() => undefined);
      this.queue = null;
    }
    if (this.workerConnection) {
      await this.workerConnection.quit().catch(() => undefined);
      this.workerConnection = null;
    }
    if (this.queueConnection) {
      await this.queueConnection.quit().catch(() => undefined);
      this.queueConnection = null;
    }
  }

  // ================= ENDPOINT MANAGEMENT =================

  async listEndpoints(tenantId: string): Promise<SafeWebhookEndpointRecord[]> {
    return this.prisma.webhookEndpoint.findMany({
      where: { tenant_id: tenantId },
      select: WEBHOOK_ENDPOINT_PUBLIC_SELECT,
      orderBy: { created_at: 'desc' },
    });
  }

  async getEndpoint(tenantId: string, id: string): Promise<SafeWebhookEndpointRecord> {
    const endpoint = await this.prisma.webhookEndpoint.findFirst({
      where: { id, tenant_id: tenantId },
      select: WEBHOOK_ENDPOINT_PUBLIC_SELECT,
    });
    if (!endpoint) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Webhook endpoint not found',
      });
    }
    return endpoint;
  }

  async createEndpoint(tenantId: string, userId: string, dto: CreateWebhookEndpointInput) {
    const { rawSecret, secretPrefix, encryptedSecret } = generateWebhookSecret();

    const endpoint = await this.prisma.$transaction(async (tx) => {
      const created = await tx.webhookEndpoint.create({
        data: {
          tenant_id: tenantId,
          name: dto.name,
          url: dto.url,
          events: dto.events,
          secret_prefix: secretPrefix,
          secret_encrypted: encryptedSecret,
          is_active: dto.isActive,
          max_retries: dto.maxRetries,
          timeout_ms: dto.timeoutMs,
          created_by: userId,
        },
        select: WEBHOOK_ENDPOINT_PUBLIC_SELECT,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'WEBHOOK_ENDPOINT_CREATED',
          entity_type: 'WebhookEndpoint',
          entity_id: created.id,
          new_values: {
            name: created.name,
            url: created.url,
            events: created.events,
            secretPrefix: created.secret_prefix,
          },
        },
      });

      return created;
    });

    return {
      endpoint,
      signingSecret: rawSecret,
    };
  }

  async updateEndpoint(
    tenantId: string,
    userId: string,
    id: string,
    dto: UpdateWebhookEndpointInput,
  ): Promise<SafeWebhookEndpointRecord> {
    const existing = await this.prisma.webhookEndpoint.findFirst({
      where: { id, tenant_id: tenantId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Webhook endpoint not found',
      });
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.webhookEndpoint.update({
        where: { id: existing.id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.url !== undefined ? { url: dto.url } : {}),
          ...(dto.events !== undefined ? { events: dto.events } : {}),
          ...(dto.isActive !== undefined ? { is_active: dto.isActive } : {}),
          ...(dto.maxRetries !== undefined ? { max_retries: dto.maxRetries } : {}),
          ...(dto.timeoutMs !== undefined ? { timeout_ms: dto.timeoutMs } : {}),
        },
        select: WEBHOOK_ENDPOINT_PUBLIC_SELECT,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'WEBHOOK_ENDPOINT_UPDATED',
          entity_type: 'WebhookEndpoint',
          entity_id: updated.id,
          new_values: {
            name: updated.name,
            url: updated.url,
            events: updated.events,
            isActive: updated.is_active,
          },
        },
      });

      return updated;
    });
  }

  async rotateEndpointSecret(tenantId: string, userId: string, id: string) {
    const existing = await this.prisma.webhookEndpoint.findFirst({
      where: { id, tenant_id: tenantId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Webhook endpoint not found',
      });
    }

    const { rawSecret, secretPrefix, encryptedSecret } = generateWebhookSecret();

    const endpoint = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.webhookEndpoint.update({
        where: { id: existing.id },
        data: {
          secret_prefix: secretPrefix,
          secret_encrypted: encryptedSecret,
        },
        select: WEBHOOK_ENDPOINT_PUBLIC_SELECT,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'WEBHOOK_SECRET_ROTATED',
          entity_type: 'WebhookEndpoint',
          entity_id: updated.id,
          old_values: { secretPrefix: existing.secret_prefix },
          new_values: { secretPrefix: updated.secret_prefix },
        },
      });

      return updated;
    });

    return {
      endpoint,
      signingSecret: rawSecret,
    };
  }

  async deleteEndpoint(tenantId: string, userId: string, id: string) {
    const existing = await this.prisma.webhookEndpoint.findFirst({
      where: { id, tenant_id: tenantId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Webhook endpoint not found',
      });
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.webhookEndpoint.delete({
        where: { id: existing.id },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'WEBHOOK_ENDPOINT_DELETED',
          entity_type: 'WebhookEndpoint',
          entity_id: existing.id,
          old_values: {
            name: existing.name,
            url: existing.url,
          },
        },
      });
    });

    return { deleted: true, id: existing.id };
  }

  // ================= EVENT EMISSION & DELIVERY =================

  async emitEvent(
    tenantId: string,
    eventType: WebhookEvent,
    data: Record<string, unknown>,
  ): Promise<string[]> {
    const endpoints = await this.prisma.webhookEndpoint.findMany({
      where: {
        tenant_id: tenantId,
        is_active: true,
        events: { has: eventType },
      },
      select: {
        id: true,
        max_retries: true,
      },
    });

    if (endpoints.length === 0) {
      return [];
    }

    const eventId = `evt_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const payload: Prisma.InputJsonObject = {
      id: eventId,
      event: eventType,
      tenantId,
      createdAt: nowIso,
      data: data as Prisma.InputJsonValue,
    };

    const deliveryIds: string[] = [];

    for (const endpoint of endpoints) {
      const delivery = await this.prisma.webhookDelivery.create({
        data: {
          tenant_id: tenantId,
          webhook_endpoint_id: endpoint.id,
          event_id: eventId,
          event_type: eventType,
          payload,
          status: WebhookDeliveryStatus.PENDING,
          attempt_count: 0,
          max_attempts: endpoint.max_retries,
        },
        select: { id: true },
      });
      deliveryIds.push(delivery.id);
      await this.enqueueDelivery(delivery.id, tenantId, 0);
    }

    return deliveryIds;
  }

  async sendTestEvent(tenantId: string, userId: string, endpointId: string) {
    const endpoint = await this.prisma.webhookEndpoint.findFirst({
      where: { id: endpointId, tenant_id: tenantId },
    });
    if (!endpoint) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Webhook endpoint not found',
      });
    }

    const eventType = endpoint.events[0] ?? WebhookEvent.SALE_CREATED;
    const eventId = `evt_test_${crypto.randomUUID()}`;
    const delivery = await this.prisma.webhookDelivery.create({
      data: {
        tenant_id: tenantId,
        webhook_endpoint_id: endpoint.id,
        event_id: eventId,
        event_type: eventType,
        payload: {
          id: eventId,
          event: eventType,
          tenantId,
          createdAt: new Date().toISOString(),
          data: {
            test: true,
            triggeredByUserId: userId,
            message: 'DokanDesk test webhook delivery',
          },
        },
        status: WebhookDeliveryStatus.PENDING,
        attempt_count: 0,
        max_attempts: 1,
      },
    });

    return this.deliverById(delivery.id, { isManualRedelivery: true });
  }

  private async enqueueDelivery(
    deliveryId: string,
    tenantId: string,
    delayMs: number,
  ): Promise<void> {
    if (!this.queue) return;
    try {
      await this.queue.add(
        'deliver-webhook',
        { deliveryId, tenantId },
        {
          delay: delayMs > 0 ? delayMs : undefined,
          removeOnComplete: 500,
          removeOnFail: 500,
        },
      );
    } catch (err) {
      this.logger.warn(
        `Failed to enqueue webhook delivery ${deliveryId}: ${err instanceof Error ? err.message : String(err)}`,
        'WebhooksService',
      );
    }
  }

  async deliverById(
    deliveryId: string,
    options?: { isManualRedelivery?: boolean },
  ) {
    const delivery = await this.prisma.webhookDelivery.findUnique({
      where: { id: deliveryId },
      include: { webhook_endpoint: true },
    });

    if (!delivery || !delivery.webhook_endpoint) {
      return null;
    }

    const endpoint = delivery.webhook_endpoint;
    if (!endpoint.is_active && !options?.isManualRedelivery) {
      return this.prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: WebhookDeliveryStatus.FAILED,
          next_retry_at: null,
          error_message: 'Endpoint is inactive',
        },
      });
    }

    const rawBody = JSON.stringify(delivery.payload);
    let rawSecret: string;
    try {
      rawSecret = decryptWebhookSecret(endpoint.secret_encrypted);
    } catch (err) {
      return this.prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: WebhookDeliveryStatus.FAILED,
          next_retry_at: null,
          error_message:
            err instanceof Error ? err.message : 'Unable to decrypt webhook signing secret',
        },
      });
    }

    const headers = buildSignedWebhookHeaders({
      secret: rawSecret,
      eventType: delivery.event_type,
      eventId: delivery.event_id,
      deliveryId: delivery.id,
      rawBody,
    });

    const startedAt = Date.now();
    const nextAttempt = delivery.attempt_count + 1;
    let responseStatus: number | null = null;
    let responseBody: string | null = null;
    let errorMessage: string | null = null;
    let succeeded = false;

    try {
      const res = await fetch(endpoint.url, {
        method: 'POST',
        headers,
        body: rawBody,
        signal: AbortSignal.timeout(endpoint.timeout_ms),
      });
      responseStatus = res.status;
      const bodyText = await res.text().catch(() => '');
      responseBody = bodyText.slice(0, 2000);
      succeeded = res.ok;
      if (!res.ok) {
        errorMessage = `HTTP ${res.status} ${res.statusText || ''}`.trim();
      }
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : 'Network error during webhook delivery';
    }

    const durationMs = Math.max(0, Date.now() - startedAt);
    const now = new Date();

    if (succeeded) {
      const [updatedDelivery] = await this.prisma.$transaction([
        this.prisma.webhookDelivery.update({
          where: { id: delivery.id },
          data: {
            status: WebhookDeliveryStatus.DELIVERED,
            attempt_count: nextAttempt,
            last_attempt_at: now,
            delivered_at: now,
            next_retry_at: null,
            response_status: responseStatus,
            response_body: responseBody,
            error_message: null,
            duration_ms: durationMs,
          },
        }),
        this.prisma.webhookEndpoint.update({
          where: { id: endpoint.id },
          data: {
            last_triggered_at: now,
            last_success_at: now,
            consecutive_failures: 0,
          },
        }),
      ]);
      return updatedDelivery;
    }

    const shouldRetry = nextAttempt < delivery.max_attempts;
    const backoffMs = computeWebhookBackoffMs(nextAttempt);
    const nextRetryAt = shouldRetry ? new Date(now.getTime() + backoffMs) : null;
    const nextStatus = shouldRetry
      ? WebhookDeliveryStatus.RETRYING
      : WebhookDeliveryStatus.FAILED;

    const [updatedDelivery] = await this.prisma.$transaction([
      this.prisma.webhookDelivery.update({
        where: { id: delivery.id },
        data: {
          status: nextStatus,
          attempt_count: nextAttempt,
          last_attempt_at: now,
          next_retry_at: nextRetryAt,
          response_status: responseStatus,
          response_body: responseBody,
          error_message: errorMessage,
          duration_ms: durationMs,
        },
      }),
      this.prisma.webhookEndpoint.update({
        where: { id: endpoint.id },
        data: {
          last_triggered_at: now,
          last_failure_at: now,
          consecutive_failures: { increment: 1 },
        },
      }),
    ]);

    if (shouldRetry) {
      await this.enqueueDelivery(delivery.id, delivery.tenant_id, backoffMs);
    }

    return updatedDelivery;
  }

  async listDeliveries(tenantId: string, query: WebhookDeliveryQueryInput) {
    const where: Prisma.WebhookDeliveryWhereInput = {
      tenant_id: tenantId,
      ...(query.endpointId ? { webhook_endpoint_id: query.endpointId } : {}),
      ...(query.eventType ? { event_type: query.eventType } : {}),
      ...(query.status ? { status: query.status } : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.webhookDelivery.count({ where }),
      this.prisma.webhookDelivery.findMany({
        where,
        include: {
          webhook_endpoint: {
            select: { id: true, name: true, url: true, is_active: true },
          },
        },
        orderBy: { created_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getDelivery(tenantId: string, deliveryId: string) {
    const delivery = await this.prisma.webhookDelivery.findFirst({
      where: { id: deliveryId, tenant_id: tenantId },
      include: {
        webhook_endpoint: {
          select: { id: true, name: true, url: true, is_active: true },
        },
      },
    });
    if (!delivery) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Webhook delivery not found',
      });
    }
    return delivery;
  }

  async redeliver(tenantId: string, userId: string, deliveryId: string) {
    const existing = await this.prisma.webhookDelivery.findFirst({
      where: { id: deliveryId, tenant_id: tenantId },
    });
    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Webhook delivery not found',
      });
    }

    const bumpedMaxAttempts =
      existing.attempt_count >= existing.max_attempts
        ? existing.attempt_count + 1
        : existing.max_attempts;

    await this.prisma.$transaction(async (tx) => {
      await tx.webhookDelivery.update({
        where: { id: existing.id },
        data: {
          status: WebhookDeliveryStatus.PENDING,
          max_attempts: bumpedMaxAttempts,
          next_retry_at: null,
          manual_redelivery_count: { increment: 1 },
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: userId,
          action: 'WEBHOOK_MANUAL_REDELIVERY',
          entity_type: 'WebhookDelivery',
          entity_id: existing.id,
          new_values: {
            eventType: existing.event_type,
            endpointId: existing.webhook_endpoint_id,
          },
        },
      });
    });

    return this.deliverById(existing.id, { isManualRedelivery: true });
  }

  async processDueRetries(tenantId?: string): Promise<number> {
    const due = await this.prisma.webhookDelivery.findMany({
      where: {
        ...(tenantId ? { tenant_id: tenantId } : {}),
        status: WebhookDeliveryStatus.RETRYING,
        next_retry_at: { lte: new Date() },
      },
      select: { id: true },
      take: 50,
    });

    for (const item of due) {
      await this.deliverById(item.id);
    }

    return due.length;
  }
}
