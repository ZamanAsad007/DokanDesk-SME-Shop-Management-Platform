import {
  createSaleSchema,
  saleQuerySchema,
  createHeldCartSchema,
  heldCartQuerySchema,
  createSaleReturnSchema,
  voidSaleSchema,
  openShiftSchema,
  closeShiftSchema,
  shiftCashMovementSchema,
  shiftQuerySchema,
} from '@dokandesk/shared';
import type {
  CreateSaleInput,
  SaleQueryInput,
  CreateHeldCartInput,
  HeldCartQueryInput,
  CreateSaleReturnInput,
  VoidSaleInput,
  OpenShiftInput,
  CloseShiftInput,
  ShiftCashMovementInput,
  ShiftQueryInput,
} from '@dokandesk/shared';

export {
  createSaleSchema,
  saleQuerySchema,
  createHeldCartSchema,
  heldCartQuerySchema,
  createSaleReturnSchema,
  voidSaleSchema,
  openShiftSchema,
  closeShiftSchema,
  shiftCashMovementSchema,
  shiftQuerySchema,
};

export type {
  CreateSaleInput,
  SaleQueryInput,
  CreateHeldCartInput,
  HeldCartQueryInput,
  CreateSaleReturnInput,
  VoidSaleInput,
  OpenShiftInput,
  CloseShiftInput,
  ShiftCashMovementInput,
  ShiftQueryInput,
};

export type CreateSaleDto = CreateSaleInput;
export type CreateHeldCartDto = CreateHeldCartInput;
export type CreateSaleReturnDto = CreateSaleReturnInput;
export type VoidSaleDto = VoidSaleInput;
export type OpenShiftDto = OpenShiftInput;
export type CloseShiftDto = CloseShiftInput;
export type ShiftCashMovementDto = ShiftCashMovementInput;
