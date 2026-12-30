import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { ApiErrorCode, CourierProviderCode, ShipmentStatus } from '@dokandesk/shared';
import type { CourierWebhookPayloadInput } from '../dto/commerce.dto.js';
import type {
  CourierProvider,
  CourierTrackingResult,
  CreateCourierShipmentInput,
  CreateCourierShipmentResult,
  ParsedCourierWebhookEvent,
} from './courier-provider.interface.js';

const STATUS_ALIASES: Record<string, ShipmentStatus> = {
  PENDING: ShipmentStatus.PENDING,
  CREATED: ShipmentStatus.PENDING,
  PICKED: ShipmentStatus.PICKED,
  PICKED_UP: ShipmentStatus.PICKED,
  IN_TRANSIT: ShipmentStatus.IN_TRANSIT,
  TRANSIT: ShipmentStatus.IN_TRANSIT,
  OUT_FOR_DELIVERY: ShipmentStatus.IN_TRANSIT,
  DELIVERED: ShipmentStatus.DELIVERED,
  COMPLETED: ShipmentStatus.DELIVERED,
  RETURNED: ShipmentStatus.RETURNED,
  RTO: ShipmentStatus.RETURNED,
  RETURN_TO_ORIGIN: ShipmentStatus.RETURNED,
  CANCELLED: ShipmentStatus.RETURNED,
};

export function normalizeCourierStatus(rawStatus: string): ShipmentStatus {
  const key = rawStatus.trim().toUpperCase().replace(/[\s-]+/g, '_');
  const mapped = STATUS_ALIASES[key];
  if (!mapped) {
    throw new BadRequestException({
      code: ApiErrorCode.BAD_REQUEST,
      message: `Unsupported courier webhook status '${rawStatus}'`,
    });
  }
  return mapped;
}

class BaseMockCourierProvider implements CourierProvider {
  readonly supportsWebhook = true;

  constructor(
    readonly code: string,
    readonly displayName: string,
    private readonly trackingPrefix: string,
    readonly defaultChargePaisa: number,
  ) {}

  async createShipment(input: CreateCourierShipmentInput): Promise<CreateCourierShipmentResult> {
    const suffix = randomBytes(4).toString('hex').toUpperCase();
    const trackingCode = `${this.trackingPrefix}-${Date.now().toString(36).toUpperCase()}-${suffix}`;
    const providerShipmentId = `${this.code.toLowerCase()}_${randomBytes(6).toString('hex')}`;

    return {
      providerCode: this.code,
      providerShipmentId,
      trackingCode,
      estimatedChargePaisa: this.defaultChargePaisa,
      rawResponse: {
        mock: true,
        provider: this.code,
        shipmentNumber: input.shipmentNumber,
        trackingCode,
        providerShipmentId,
        codExpectedPaisa: input.codExpectedPaisa,
      },
    };
  }

  async getTrackingStatus(trackingCode: string): Promise<CourierTrackingResult> {
    return {
      trackingCode,
      status: ShipmentStatus.PENDING,
      notes: 'Mock courier tracking status retrieved',
      eventTime: new Date(),
      rawPayload: { mock: true, provider: this.code, trackingCode },
    };
  }

  verifyWebhookSignature(rawBody: string, signature?: string, secret?: string | null): boolean {
    if (!secret) {
      return true;
    }
    if (!signature) {
      return false;
    }
    const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
    const normalizedSig = signature.replace(/^sha256=/i, '').trim();
    const expectedBuf = Buffer.from(expected, 'utf8');
    const actualBuf = Buffer.from(normalizedSig, 'utf8');
    if (expectedBuf.length !== actualBuf.length) {
      return false;
    }
    return timingSafeEqual(expectedBuf, actualBuf);
  }

  parseWebhookPayload(payload: CourierWebhookPayloadInput): ParsedCourierWebhookEvent {
    const status = normalizeCourierStatus(payload.status);
    const parsedTime = payload.eventTime ? new Date(payload.eventTime) : new Date();
    const eventTime = Number.isNaN(parsedTime.getTime()) ? new Date() : parsedTime;

    return {
      trackingCode: payload.trackingCode,
      status,
      codCollectedPaisa: payload.codCollectedPaisa,
      notes: payload.notes ?? null,
      eventTime,
      rawPayload: {
        provider: this.code,
        ...payload,
      },
    };
  }
}

@Injectable()
export class CourierProviderRegistry {
  private readonly providers = new Map<string, CourierProvider>();

  constructor() {
    const builtins: CourierProvider[] = [
      new BaseMockCourierProvider(
        CourierProviderCode.STEADFAST_MOCK,
        'Steadfast Courier (Mock)',
        'SF',
        6_000,
      ),
      new BaseMockCourierProvider(
        CourierProviderCode.PATHAO_MOCK,
        'Pathao Courier (Mock)',
        'PT',
        7_000,
      ),
      new BaseMockCourierProvider(
        CourierProviderCode.SELF_DELIVERY,
        'Shop Own Rider',
        'SD',
        0,
      ),
    ];

    for (const provider of builtins) {
      this.providers.set(provider.code, provider);
    }
  }

  getProvider(providerCode: string): CourierProvider {
    const normalized = providerCode.trim().toUpperCase();
    const provider = this.providers.get(normalized);
    if (!provider) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: `Courier provider '${providerCode}' is not registered`,
      });
    }
    return provider;
  }

  listProviders(): CourierProvider[] {
    return Array.from(this.providers.values());
  }
}
