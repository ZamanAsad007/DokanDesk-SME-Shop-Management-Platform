import { describe, expect, it } from 'vitest';
import {
  computeProductionCostRollup,
  computeProductionYieldMetrics,
  scaleRecipeQuantity,
} from './production.js';

describe('Production pure calculations', () => {
  it('scales recipe raw material quantities proportionally to planned output', () => {
    expect(scaleRecipeQuantity(5, 20, 40)).toBe(10);
    expect(scaleRecipeQuantity(1.25, 10, 6)).toBe(0.75);
    expect(scaleRecipeQuantity(2, 3, 1)).toBe(0.667);
    expect(scaleRecipeQuantity(0, 10, 5)).toBe(0);
    expect(scaleRecipeQuantity(5, 0, 5)).toBe(0);
  });

  it('computes integer-paisa cost roll-up accurately', () => {
    const rollup = computeProductionCostRollup({
      materials: [
        { consumedQty: 10, unitCostPaisa: 5000 }, // 50,000
        { consumedQty: 0.5, unitCostPaisa: 20000 }, // 10,000
      ],
      additionalCostPaisa: 5000,
      actualOutputQty: 20,
    });

    expect(rollup.rawMaterialCostPaisa).toBe(60000);
    expect(rollup.additionalCostPaisa).toBe(5000);
    expect(rollup.totalCostPaisa).toBe(65000);
    expect(rollup.unitCostPaisa).toBe(3250);
  });

  it('handles lower actual output yield by concentrating cost into produced units', () => {
    const rollup = computeProductionCostRollup({
      materials: [{ consumedQty: 10, unitCostPaisa: 6000 }], // 60,000
      actualOutputQty: 15, // planned 20, only 15 good units
    });
    expect(rollup.totalCostPaisa).toBe(60000);
    expect(rollup.unitCostPaisa).toBe(4000);
  });

  it('computes yield variance and wastage metrics', () => {
    const shortfall = computeProductionYieldMetrics({
      plannedOutputQty: 20,
      actualOutputQty: 18,
      wastageQty: 2,
    });
    expect(shortfall.yieldVarianceQty).toBe(-2);
    expect(shortfall.yieldRatePercent).toBe(90);
    expect(shortfall.yieldVariancePercent).toBe(-10);
    expect(shortfall.wastageRatePercent).toBe(10);

    const overYield = computeProductionYieldMetrics({
      plannedOutputQty: 20,
      actualOutputQty: 22,
      wastageQty: 0,
    });
    expect(overYield.yieldVarianceQty).toBe(2);
    expect(overYield.yieldRatePercent).toBe(110);
    expect(overYield.yieldVariancePercent).toBe(10);
    expect(overYield.wastageRatePercent).toBe(0);
  });
});
