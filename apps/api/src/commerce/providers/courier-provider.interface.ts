import type { ShipmentStatus } from '@dokandesk/shared';
import type { CourierWebhookPayloadInput } from '../dto/commerce.dto.js';

export interface CreateCourierShipmentInput {
  tenantId: string;
  shipmentNumber: string;
  recipientName: string;
  recipientPhone: string;
  deliveryAddress: string;
  deliveryArea?: string | null;
  codExpectedPaisa: number;
  notes?: string | null;
}

export interface CreateCourierShipmentResult {
  providerCode: string;
  providerShipmentId: string;
  trackingCode: string;
  estimatedChargePaisa: number;
  rawResponse: Record<string, unknown>;
}

export interface CourierTrackingResult {
  trackingCode: string;
  status: ShipmentStatus;
  codCollectedPaisa?: number;
  notes?: string | null;
  eventTime: Date;
  rawPayload: Record<string, unknown>;
}

export interface ParsedCourierWebhookEvent {
  trackingCode: string;
  status: ShipmentStatus;
  codCollectedPaisa?: number;
  notes?: string | null;
  eventTime: Date;
  rawPayload: Record<string, unknown>;
}

export interface CourierProvider {
  readonly code: string;
  readonly displayName: string;
  readonly defaultChargePaisa: number;
  readonly supportsWebhook: boolean;

  createShipment(input: CreateCourierShipmentInput): Promise<CreateCourierShipmentResult>;
  getTrackingStatus(trackingCode: string): Promise<CourierTrackingResult>;
  verifyWebhookSignature(rawBody: string, signature?: string, secret?: string | null): boolean;
  parseWebhookPayload(payload: CourierWebhookPayloadInput): ParsedCourierWebhookEvent;
}
