import { describe, it, expect } from 'vitest';
import {
  resolveTieredUnitPrice,
  planDeliveryChallanAllocation,
  calculateChallanInvoiceBilling,
  calculateCreditTermsDueDate,
  type TieredPriceListInput,
} from './b2b.js';

describe('Phase 23 B2B Domain Helpers', () => {
  describe('resolveTieredUnitPrice', () => {
    const now = new Date('2026-12-01T12:00:00Z');
    const priceLists: TieredPriceListInput[] = [
      {
        id: 'pl-wholesale',
        name: 'Wholesale 2026',
        customerGroupId: 'grp-wholesale',
        priority: 10,
        isActive: true,
        items: [
          { productId: 'prod-1', variantId: null, minQty: 1, unitPricePaisa: 9500 },
          { productId: 'prod-1', variantId: null, minQty: 10, unitPricePaisa: 9000 },
          { productId: 'prod-1', variantId: null, minQty: 50, unitPricePaisa: 8200 },
          { productId: 'prod-1', variantId: 'var-1', minQty: 5, unitPricePaisa: 8800 },
        ],
      },
      {
        id: 'pl-general',
        name: 'General Promo Tier',
        customerGroupId: null,
        priority: 5,
        isActive: true,
        items: [{ productId: 'prod-1', variantId: null, minQty: 20, unitPricePaisa: 9200 }],
      },
      {
        id: 'pl-expired',
        name: 'Expired Wholesale',
        customerGroupId: 'grp-wholesale',
        priority: 99,
        isActive: true,
        validTo: '2026-11-01T00:00:00Z',
        items: [{ productId: 'prod-1', variantId: null, minQty: 1, unitPricePaisa: 5000 }],
      },
    ];

    it('picks highest matching minQty tier for customer group and ignores expired lists', () => {
      const qty1 = resolveTieredUnitPrice({
        baseUnitPricePaisa: 10000,
        productId: 'prod-1',
        quantity: 1,
        customerGroupId: 'grp-wholesale',
        priceLists,
        asOf: now,
      });
      expect(qty1.unitPricePaisa).toBe(9500);
      expect(qty1.appliedMinQty).toBe(1);
      expect(qty1.source).toBe('GROUP_PRICE_LIST');

      const qty25 = resolveTieredUnitPrice({
        baseUnitPricePaisa: 10000,
        productId: 'prod-1',
        quantity: 25,
        customerGroupId: 'grp-wholesale',
        priceLists,
        asOf: now,
      });
      expect(qty25.unitPricePaisa).toBe(9000);
      expect(qty25.appliedMinQty).toBe(10);

      const qty50 = resolveTieredUnitPrice({
        baseUnitPricePaisa: 10000,
        productId: 'prod-1',
        quantity: 50,
        customerGroupId: 'grp-wholesale',
        priceLists,
        asOf: now,
      });
      expect(qty50.unitPricePaisa).toBe(8200);
      expect(qty50.appliedMinQty).toBe(50);
    });

    it('prefers variant-specific tier when variantId matches', () => {
      const res = resolveTieredUnitPrice({
        baseUnitPricePaisa: 10000,
        productId: 'prod-1',
        variantId: 'var-1',
        quantity: 5,
        customerGroupId: 'grp-wholesale',
        priceLists,
        asOf: now,
      });
      expect(res.unitPricePaisa).toBe(8800);
      expect(res.appliedMinQty).toBe(5);
    });

    it('falls back to general price list then base price for retail / ungrouped customers', () => {
      const general = resolveTieredUnitPrice({
        baseUnitPricePaisa: 10000,
        productId: 'prod-1',
        quantity: 20,
        customerGroupId: 'grp-retail',
        priceLists,
        asOf: now,
      });
      expect(general.unitPricePaisa).toBe(9200);
      expect(general.source).toBe('GENERAL_PRICE_LIST');

      const base = resolveTieredUnitPrice({
        baseUnitPricePaisa: 10000,
        productId: 'prod-1',
        quantity: 5,
        customerGroupId: 'grp-retail',
        priceLists,
        asOf: now,
      });
      expect(base.unitPricePaisa).toBe(10000);
      expect(base.source).toBe('BASE_PRICE');
    });
  });

  describe('planDeliveryChallanAllocation (partial delivery & Invariant 5)', () => {
    it('supports partial deliveries, releases corresponding reservations, and marks order complete only when all items delivered', () => {
      const orderLines = [
        { salesOrderItemId: 'item-1', orderedQuantity: 10, deliveredQuantity: 0, reservedQuantity: 10 },
        { salesOrderItemId: 'item-2', orderedQuantity: 5, deliveredQuantity: 0, reservedQuantity: 5 },
      ];

      const challan1 = planDeliveryChallanAllocation(orderLines, [
        { salesOrderItemId: 'item-1', quantity: 4 },
      ]);
      expect(challan1.orderCompleted).toBe(false);
      expect(challan1.lines[0].newDeliveredQuantity).toBe(4);
      expect(challan1.lines[0].remainingToDeliverQuantity).toBe(6);
      expect(challan1.lines[0].reservationReleasedQuantity).toBe(4);
      expect(challan1.lines[0].newReservedQuantity).toBe(6);

      const challan2 = planDeliveryChallanAllocation(
        [
          { salesOrderItemId: 'item-1', orderedQuantity: 10, deliveredQuantity: 4, reservedQuantity: 6 },
          { salesOrderItemId: 'item-2', orderedQuantity: 5, deliveredQuantity: 0, reservedQuantity: 5 },
        ],
        [
          { salesOrderItemId: 'item-1', quantity: 6 },
          { salesOrderItemId: 'item-2', quantity: 5 },
        ],
      );
      expect(challan2.orderCompleted).toBe(true);
      expect(challan2.lines[0].newReservedQuantity).toBe(0);
      expect(challan2.lines[1].newReservedQuantity).toBe(0);
    });

    it('rejects delivery exceeding ordered quantity (Invariant 5)', () => {
      expect(() =>
        planDeliveryChallanAllocation(
          [{ salesOrderItemId: 'item-1', orderedQuantity: 10, deliveredQuantity: 6, reservedQuantity: 4 }],
          [{ salesOrderItemId: 'item-1', quantity: 5 }],
        ),
      ).toThrow(/exceeds remaining ordered quantity/i);
    });
  });

  describe('calculateChallanInvoiceBilling', () => {
    it('computes partial and remaining billing in integer paisa and rejects over-billing', () => {
      const part1 = calculateChallanInvoiceBilling([
        {
          deliveryChallanItemId: 'dci-1',
          deliveredQuantity: 10,
          alreadyInvoicedQuantity: 0,
          requestedBillingQuantity: 4,
          unitPricePaisa: 10000,
          orderLineOrderedQuantity: 10,
          orderLineTotalDiscountPaisa: 1000,
          vatRatePercent: 5,
        },
      ]);

      expect(part1.subtotalPaisa).toBe(40000);
      expect(part1.discountPaisa).toBe(400);
      expect(part1.vatPaisa).toBe(1980); // 5% of 39600
      expect(part1.totalPaisa).toBe(41580);
      expect(part1.lines[0].challanItemFullyInvoiced).toBe(false);

      expect(() =>
        calculateChallanInvoiceBilling([
          {
            deliveryChallanItemId: 'dci-1',
            deliveredQuantity: 10,
            alreadyInvoicedQuantity: 4,
            requestedBillingQuantity: 7,
            unitPricePaisa: 10000,
            orderLineOrderedQuantity: 10,
            orderLineTotalDiscountPaisa: 1000,
            vatRatePercent: 5,
          },
        ]),
      ).toThrow(/exceeds unbilled delivered quantity/i);
    });
  });

  describe('calculateCreditTermsDueDate', () => {
    it('computes Net 15 and Net 30 due dates', () => {
      const inv = new Date('2026-12-01T00:00:00Z');
      expect(calculateCreditTermsDueDate(inv, 15).toISOString()).toBe('2026-12-16T00:00:00.000Z');
      expect(calculateCreditTermsDueDate(inv, 30).toISOString()).toBe('2026-12-31T00:00:00.000Z');
    });
  });
});
