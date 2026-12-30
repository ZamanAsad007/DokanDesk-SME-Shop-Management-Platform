import { describe, it, expect } from 'vitest';
import {
  CodDisputeStatus,
  CodStatus,
  ShipmentStatus,
  calculateCodShipmentMetrics,
  calculateOnlineOrderTotals,
  canTransitionShipmentStatus,
  isHoneypotTriggered,
  submitPublicOrderSchema,
} from './commerce.js';
import { generateQrMatrix, generateQrSvg } from './qr.js';

describe('Commerce domain helpers', () => {
  it('calculates online order totals with VAT, discount, and delivery charge in integer paisa', () => {
    const result = calculateOnlineOrderTotals({
      lines: [
        { quantity: 2, unitPricePaisa: 50_000, vatRatePercent: 5 },
        { quantity: 1, unitPricePaisa: 25_000, discountPaisa: 5_000, vatRatePercent: 0 },
      ],
      orderDiscountPaisa: 10_000,
      deliveryChargePaisa: 6_000,
    });

    // Line 1: 100,000; Line 2 net: 20,000; Net after lines: 120,000
    // Order discount allocated ~8333 to line 1 (taxable 91667, 5% VAT = 4583), 1667 to line 2
    expect(result.subtotalPaisa).toBe(125_000);
    expect(result.lineDiscountPaisa).toBe(5_000);
    expect(result.orderDiscountPaisa).toBe(10_000);
    expect(result.totalDiscountPaisa).toBe(15_000);
    expect(result.deliveryChargePaisa).toBe(6_000);
    expect(result.vatPaisa).toBe(4_583);
    expect(result.totalPaisa).toBe(125_000 - 15_000 + 4_583 + 6_000);
  });

  it('validates shipment lifecycle transitions and prevents invalid post-delivery/RTO moves', () => {
    expect(canTransitionShipmentStatus(ShipmentStatus.PENDING, ShipmentStatus.PICKED)).toBe(true);
    expect(canTransitionShipmentStatus(ShipmentStatus.PICKED, ShipmentStatus.IN_TRANSIT)).toBe(true);
    expect(canTransitionShipmentStatus(ShipmentStatus.IN_TRANSIT, ShipmentStatus.DELIVERED)).toBe(
      true,
    );
    expect(canTransitionShipmentStatus(ShipmentStatus.IN_TRANSIT, ShipmentStatus.RETURNED)).toBe(
      true,
    );
    expect(canTransitionShipmentStatus(ShipmentStatus.DELIVERED, ShipmentStatus.RETURNED)).toBe(
      false,
    );
    expect(canTransitionShipmentStatus(ShipmentStatus.RETURNED, ShipmentStatus.DELIVERED)).toBe(
      false,
    );
    expect(canTransitionShipmentStatus(ShipmentStatus.DELIVERED, ShipmentStatus.DELIVERED)).toBe(
      true,
    );
  });

  it('detects honeypot bot submissions and validates public order schema', () => {
    expect(isHoneypotTriggered('', '')).toBe(false);
    expect(isHoneypotTriggered(undefined, null)).toBe(false);
    expect(isHoneypotTriggered('https://spam.example', '')).toBe(true);
    expect(isHoneypotTriggered('', 'bot-filled')).toBe(true);

    const parsed = submitPublicOrderSchema.safeParse({
      customerName: 'Test Buyer',
      customerPhone: '01700000001',
      deliveryAddress: 'House 10, Road 4, Dhanmondi, Dhaka',
      items: [
        {
          productId: '11111111-1111-4111-8111-111111111111',
          quantity: 2,
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it('computes COD pending collection, pending remittance, and variances accurately', () => {
    const inTransit = calculateCodShipmentMetrics({
      status: ShipmentStatus.IN_TRANSIT,
      codStatus: CodStatus.PENDING_COLLECTION,
      disputeStatus: CodDisputeStatus.NONE,
      codExpectedPaisa: 100_000,
      codCollectedPaisa: 0,
      codRemittedPaisa: 0,
      courierFeePaisa: 6_000,
    });
    expect(inTransit.pendingCollectionPaisa).toBe(100_000);
    expect(inTransit.pendingRemittancePaisa).toBe(0);
    expect(inTransit.hasMismatch).toBe(false);

    const shortCollected = calculateCodShipmentMetrics({
      status: ShipmentStatus.DELIVERED,
      codStatus: CodStatus.COLLECTED,
      disputeStatus: CodDisputeStatus.NONE,
      codExpectedPaisa: 100_000,
      codCollectedPaisa: 90_000,
      codRemittedPaisa: 0,
      courierFeePaisa: 6_000,
    });
    expect(shortCollected.pendingCollectionPaisa).toBe(0);
    expect(shortCollected.pendingRemittancePaisa).toBe(90_000);
    expect(shortCollected.collectionVariancePaisa).toBe(10_000);
    expect(shortCollected.hasMismatch).toBe(true);
  });

  it('generates deterministic QR matrices and valid SVG output', () => {
    const url = 'https://dokandesk.example.com/shop/al-noor-traders';
    const matrix1 = generateQrMatrix(url);
    const matrix2 = generateQrMatrix(url);
    expect(matrix1).toEqual(matrix2);
    expect(matrix1.length).toBeGreaterThanOrEqual(21);
    expect(matrix1.length).toBe(matrix1[0].length);

    const svg = generateQrSvg(url, { size: 180 });
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('width="180"');
    expect(svg).toContain('<rect');
  });
});
