import {
  createCustomerSchema,
  updateCustomerSchema,
  customerQuerySchema,
  collectPaymentBodySchema,
  createCustomerPaymentSchema,
  customerPaymentQuerySchema,
  customerLedgerQuerySchema,
  createCustomerLedgerAdjustmentSchema,
  customerStatementQuerySchema,
  customerAgingQuerySchema,
} from '@dokandesk/shared';
import type {
  CreateCustomerInput,
  UpdateCustomerInput,
  CustomerQueryInput,
  CollectPaymentBodyInput,
  CreateCustomerPaymentInput,
  CustomerPaymentQueryInput,
  CustomerLedgerQueryInput,
  CreateCustomerLedgerAdjustmentInput,
  CustomerStatementQueryInput,
  CustomerAgingQueryInput,
} from '@dokandesk/shared';

export {
  createCustomerSchema,
  updateCustomerSchema,
  customerQuerySchema,
  collectPaymentBodySchema,
  createCustomerPaymentSchema,
  customerPaymentQuerySchema,
  customerLedgerQuerySchema,
  createCustomerLedgerAdjustmentSchema,
  customerStatementQuerySchema,
  customerAgingQuerySchema,
};

export type {
  CreateCustomerInput,
  UpdateCustomerInput,
  CustomerQueryInput,
  CollectPaymentBodyInput,
  CreateCustomerPaymentInput,
  CustomerPaymentQueryInput,
  CustomerLedgerQueryInput,
  CreateCustomerLedgerAdjustmentInput,
  CustomerStatementQueryInput,
  CustomerAgingQueryInput,
};

export type CreateCustomerDto = CreateCustomerInput;
export type UpdateCustomerDto = UpdateCustomerInput;
export type CollectPaymentBodyDto = CollectPaymentBodyInput;
export type CreateCustomerPaymentDto = CreateCustomerPaymentInput;
export type CreateCustomerLedgerAdjustmentDto = CreateCustomerLedgerAdjustmentInput;
