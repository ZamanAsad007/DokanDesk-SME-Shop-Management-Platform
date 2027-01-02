import {
  Injectable,
  Inject,
  Optional,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import argon2 from 'argon2';
import {
  AccountTransactionDirection,
  AccountTransactionType,
  CustomerLedgerEntryType,
  Prisma,
  PromotionRedemptionStatus,
  SalePaymentMethod,
  SaleStatus,
  SerialHistoryEventType,
  ShiftCashMovementType,
  ShiftStatus,
  StockMovementType,
} from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { AccountsService } from '../accounts/accounts.service.js';
import { AccountingService } from '../accounting/accounting.service.js';
import { PromotionsService } from '../promotions/promotions.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { WebhooksService } from '../integrations/webhooks.service.js';
import { ApprovalsCoreService } from '../approvals/approvals-core.service.js';
import type { AuthTokenPayload } from '../auth/services/token.service.js';
import {
  ApiErrorCode,
  ApprovalActionType,
  MessagingPurpose,
  Permission,
  Role,
  WebhookEvent,
  calculateCreditTermsDueDate,
  calculateSaleTotals,
  formatBranchInvoiceNumber,
  formatPaisa,
  generateQrSvg,
  hasPermission,
  maskPhoneNumber,
  resolveTieredUnitPrice,
  validateSalePaymentSum,
  type CreatePublicLinkInput,
  type SendReceiptMessageInput,
  type SubmitReceiptFeedbackInput,
  type TieredPriceListInput,
} from '@dokandesk/shared';
import {
  generatePublicTokenId,
  resolvePublicWebBaseUrl,
  signPublicLinkToken,
  verifyPublicLinkToken,
} from '../common/security/public-link-token.js';
import type {
  CloseShiftDto,
  CreateHeldCartDto,
  CreateSaleDto,
  CreateSaleReturnDto,
  HeldCartQueryInput,
  OpenShiftDto,
  SaleQueryInput,
  ShiftCashMovementDto,
  ShiftQueryInput,
  VoidSaleDto,
} from './dto/sales.dto.js';
import { SaleDocumentData, SaleInvoicePdfService } from './services/sale-invoice-pdf.service.js';

const SALE_DETAIL_INCLUDE = {
  branch: { select: { id: true, name: true, code: true, address: true, phone: true } },
  customer: {
    select: { id: true, name: true, phone: true, address: true, current_due_paisa: true },
  },
  cashier: { select: { id: true, name: true, email: true, role: true } },
  items: { orderBy: { created_at: 'asc' as const } },
  payments: { orderBy: { created_at: 'asc' as const } },
  returns: {
    include: { items: true },
    orderBy: { created_at: 'desc' as const },
  },
} satisfies Prisma.SaleInclude;

@Injectable()
export class SalesService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(InventoryService) private readonly inventoryService: InventoryService,
    @Inject(CustomersService) private readonly customersService: CustomersService,
    @Inject(SaleInvoicePdfService) private readonly saleInvoicePdfService: SaleInvoicePdfService,
    @Optional() @Inject(AccountsService) private readonly accountsService?: AccountsService,
    @Optional() @Inject(PromotionsService) private readonly promotionsService?: PromotionsService,
    @Optional() @Inject(AccountingService) private readonly accountingService?: AccountingService,
    @Optional() @Inject(NotificationsService) private readonly notificationsService?: NotificationsService,
    @Optional() @Inject(WebhooksService) private readonly webhooksService?: WebhooksService,
    @Optional() @Inject(ApprovalsCoreService) private readonly approvalsCore?: ApprovalsCoreService,
  ) {}

  // ================= 1. CHECKOUT (TRANSACTIONAL) =================

  async executeApprovedCheckoutInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    user: AuthTokenPayload,
    dto: CreateSaleDto,
    idempotencyKey: string | null,
    approvedBy: string,
  ) {
    const payloadHash = this.computeCheckoutPayloadHash(dto);
    const lowStockAlerts: Array<{
      branchId: string;
      productId: string;
      productName: string;
      sku: string;
      previousQuantity: number;
      currentQuantity: number;
      reorderPoint: number;
      quantityDelta: number;
    }> = [];

    const result = await this.executeCheckoutInTx(
      tx,
      tenantId,
      user,
      dto,
      idempotencyKey,
      payloadHash,
      lowStockAlerts,
      { skipApprovalCheck: true, discountApprovedByOverride: approvedBy },
    );

    if (result && '__pendingApproval' in result) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Unexpected pending approval state during approved execution',
      });
    }

    return { sale: result.sale, lowStockAlerts };
  }

  async checkout(
    tenantId: string,
    user: AuthTokenPayload,
    dto: CreateSaleDto,
    headerIdempotencyKey?: string,
  ) {
    const idempotencyKey = dto.idempotencyKey?.trim() || headerIdempotencyKey?.trim() || null;
    const payloadHash = this.computeCheckoutPayloadHash(dto);

    await this.assertBranchAccess(tenantId, user, dto.branchId);

    const lowStockAlerts: Array<{
      branchId: string;
      productId: string;
      productName: string;
      sku: string;
      previousQuantity: number;
      currentQuantity: number;
      reorderPoint: number;
      quantityDelta: number;
    }> = [];

    const outcome = await this.prisma.$transaction(
      (tx) =>
        this.executeCheckoutInTx(
          tx,
          tenantId,
          user,
          dto,
          idempotencyKey,
          payloadHash,
          lowStockAlerts,
        ),
      { timeout: 30000, maxWait: 30000 },
    );

    if (outcome && '__pendingApproval' in outcome) {
      return {
        requiresApproval: true,
        status: 'PENDING_APPROVAL',
        approvalRequest: outcome.approvalRequest,
      };
    }

    const saleResult = outcome.sale;
    if (outcome.isFreshSale && saleResult) {
      await this.webhooksService
        ?.emitEvent(tenantId, WebhookEvent.SALE_CREATED, {
          saleId: saleResult.id,
          invoiceNumber: saleResult.invoice_number,
          branchId: saleResult.branch_id,
          branchName: saleResult.branch?.name ?? null,
          customerId: saleResult.customer_id,
          customerName: saleResult.customer?.name ?? null,
          subtotalPaisa: Number(saleResult.subtotal_paisa),
          discountPaisa: Number(saleResult.discount_paisa),
          vatPaisa: Number(saleResult.vat_paisa),
          totalPaisa: Number(saleResult.total_paisa),
          paidPaisa: Number(saleResult.paid_paisa),
          duePaisa: Number(saleResult.due_paisa),
          status: saleResult.status,
          itemCount: saleResult.items?.length ?? 0,
          createdAt: saleResult.created_at,
        })
        .catch(() => undefined);

      for (const alert of lowStockAlerts) {
        await this.inventoryService.emitLowStockIfTriggered({
          tenantId,
          ...alert,
          movementType: StockMovementType.SALE,
        });
      }
    }

    return saleResult;
  }

  private async executeCheckoutInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    user: AuthTokenPayload,
    dto: CreateSaleDto,
    idempotencyKey: string | null,
    payloadHash: string,
    lowStockAlerts: Array<{
      branchId: string;
      productId: string;
      productName: string;
      sku: string;
      previousQuantity: number;
      currentQuantity: number;
      reorderPoint: number;
      quantityDelta: number;
    }>,
    options?: { skipApprovalCheck?: boolean; discountApprovedByOverride?: string },
  ): Promise<
    | { __pendingApproval: true; approvalRequest: unknown }
    | { isFreshSale: boolean; sale: any }
  > {
        // 1. Idempotency check under advisory lock so concurrent identical retries return 1 sale
        if (idempotencyKey) {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${tenantId}:${idempotencyKey}`}))`;
          const existingSale = await tx.sale.findFirst({
            where: { tenant_id: tenantId, idempotency_key: idempotencyKey },
            include: SALE_DETAIL_INCLUDE,
          });
          if (existingSale) {
            if (existingSale.payload_hash !== payloadHash) {
              throw new ConflictException({
                code: ApiErrorCode.IDEMPOTENCY_CONFLICT,
                message: 'Idempotency key already used with a different checkout payload',
              });
            }
            return { isFreshSale: false, sale: existingSale };
          }
        }

        // 2. Load tenant & branch
        const tenant = await tx.tenant.findUnique({
          where: { id: tenantId },
          select: {
            id: true,
            allow_negative_stock: true,
            vat_rate_percent: true,
            require_open_shift: true,
            cashier_max_discount_percent: true,
          },
        });
        if (!tenant) {
          throw new NotFoundException({
            code: ApiErrorCode.TENANT_NOT_FOUND,
            message: 'Tenant not found',
          });
        }

        const branch = await tx.branch.findFirst({
          where: { id: dto.branchId, tenant_id: tenantId },
          select: { id: true, code: true, name: true },
        });
        if (!branch) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: 'Branch not found for this tenant',
          });
        }

        // 3. Validate shift if required or explicitly provided
        const activeShiftId = await this.resolveCheckoutShift(
          tx,
          tenantId,
          branch.id,
          user.sub,
          dto.shiftId ?? null,
          tenant.require_open_shift,
        );

        // 3.5 Load customer (if provided) for group pricing & credit terms
        let resolvedCustomer: {
          id: string;
          customer_group_id: string | null;
          credit_terms_days: number | null;
          customer_group: { default_credit_terms_days: number } | null;
        } | null = null;
        if (dto.customerId) {
          resolvedCustomer = await tx.customer.findFirst({
            where: { id: dto.customerId, tenant_id: tenantId, is_active: true },
            select: {
              id: true,
              customer_group_id: true,
              credit_terms_days: true,
              customer_group: { select: { default_credit_terms_days: true } },
            },
          });
          if (!resolvedCustomer) {
            throw new NotFoundException({
              code: ApiErrorCode.NOT_FOUND,
              message: 'Active customer not found for this tenant',
            });
          }
        }

        // 4. Load & validate products/variants and compute server-side pricing (with customer group tiers + promotions)
        const pricedLines = await this.loadAndPriceItems(
          tx,
          tenantId,
          Number(tenant.vat_rate_percent),
          dto.items,
          resolvedCustomer?.customer_group_id ?? null,
        );

        const saleNow = new Date();
        const promoEval = this.promotionsService
          ? await this.promotionsService.evaluateAndLockCheckoutPromotions(tx, {
              tenantId,
              customerId: dto.customerId ?? null,
              customerGroupId: resolvedCustomer?.customer_group_id ?? null,
              lines: pricedLines.map((l) => ({
                productId: l.productId,
                variantId: l.variantId,
                categoryId: l.categoryId,
                brandId: l.brandId,
                quantity: l.quantity,
                unitPricePaisa: l.unitPricePaisa,
              })),
              asOf: saleNow,
            })
          : null;

        const totals = calculateSaleTotals({
          lines: pricedLines.map((l, idx) => ({
            quantity: l.quantity,
            unitPricePaisa: l.unitPricePaisa,
            vatRatePercent: l.vatRatePercent,
            promoDiscountPaisa: promoEval?.lines[idx]?.promoDiscountPaisa ?? 0,
            discountPaisa: l.inputDiscountPaisa,
            discountPercent: l.inputDiscountPercent,
          })),
          orderDiscountPaisa: dto.orderDiscountPaisa,
          orderDiscountPercent: dto.orderDiscountPercent,
        });

        // 5. Check manual discount limit, maker-checker approval rule, & optional manager PIN override
        let discountApprovedBy: string | null = options?.discountApprovedByOverride ?? null;

        if (!options?.skipApprovalCheck && this.approvalsCore && totals.effectiveManualDiscountPercent > 0) {
          const discountRule = await this.approvalsCore.findMatchingRule(
            tenantId,
            ApprovalActionType.DISCOUNT_OVERRIDE,
            totals.effectiveManualDiscountPercent,
            tx,
          );
          if (discountRule) {
            const paymentCheckPreview = validateSalePaymentSum(totals.totalPaisa, dto.payments);
            if (!paymentCheckPreview.valid) {
              throw new BadRequestException({
                code: ApiErrorCode.INVALID_PAYMENT_SUM,
                message: `Payment sum (${paymentCheckPreview.sumPaisa}) must equal sale total (${totals.totalPaisa})`,
                details: {
                  expectedTotalPaisa: totals.totalPaisa,
                  providedSumPaisa: paymentCheckPreview.sumPaisa,
                },
              });
            }
            const approvalRequest = await this.approvalsCore.createPendingRequest(
              {
                tenantId,
                rule: discountRule,
                branchId: branch.id,
                actionType: ApprovalActionType.DISCOUNT_OVERRIDE,
                entityType: 'Sale',
                title: `Discount override ${totals.effectiveManualDiscountPercent}% on sale (${branch.code})`,
                reason: dto.notes ?? `Manual discount ${totals.effectiveManualDiscountPercent}%`,
                metricValue: totals.effectiveManualDiscountPercent,
                payload: {
                  dto,
                  idempotencyKey,
                  requesterUser: {
                    sub: user.sub,
                    tenantId,
                    role: user.role,
                    email: user.email,
                    name: user.name,
                    branchId: user.branchId,
                  },
                },
                beforeSnapshot: {
                  branchCode: branch.code,
                  subtotalPaisa: totals.subtotalPaisa,
                  totalPaisa: totals.totalPaisa,
                  effectiveManualDiscountPercent: totals.effectiveManualDiscountPercent,
                },
                requestedBy: user.sub,
              },
              tx,
            );
            return { __pendingApproval: true, approvalRequest };
          }
        }

        const canOverrideDiscount = hasPermission(
          user.role as Role,
          Permission.SALES_DISCOUNT_OVERRIDE,
        );
        const maxDiscountPercent = Number(tenant.cashier_max_discount_percent);

        if (
          !options?.discountApprovedByOverride &&
          !canOverrideDiscount &&
          totals.effectiveManualDiscountPercent > maxDiscountPercent
        ) {
          if (!dto.managerPin) {
            throw new ForbiddenException({
              code: ApiErrorCode.FORBIDDEN,
              message: `Discount (${totals.effectiveManualDiscountPercent}%) exceeds cashier limit (${maxDiscountPercent}%); Manager PIN required`,
            });
          }
          const approver = await this.verifyManagerPin(tx, tenantId, dto.managerPin);
          discountApprovedBy = approver.id;
        }

        // 6. Validate payments sum == totalPaisa (Invariant 4)
        const paymentCheck = validateSalePaymentSum(totals.totalPaisa, dto.payments);
        if (!paymentCheck.valid) {
          throw new BadRequestException({
            code: ApiErrorCode.INVALID_PAYMENT_SUM,
            message: `Payment sum (${paymentCheck.sumPaisa}) must equal sale total (${totals.totalPaisa})`,
            details: {
              expectedTotalPaisa: totals.totalPaisa,
              providedSumPaisa: paymentCheck.sumPaisa,
            },
          });
        }

        if (paymentCheck.duePaisa > 0 && !dto.customerId) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: 'Customer ID is required when paying partially or fully on due',
          });
        }

        const effectiveCreditTermsDays =
          dto.creditTermsDays ??
          resolvedCustomer?.credit_terms_days ??
          resolvedCustomer?.customer_group?.default_credit_terms_days ??
          0;
        const dueDate =
          effectiveCreditTermsDays > 0
            ? calculateCreditTermsDueDate(saleNow, effectiveCreditTermsDays)
            : null;

        const cashTotalPaisa = dto.payments
          .filter((p) => p.method === SalePaymentMethod.CASH)
          .reduce((sum, p) => sum + p.amountPaisa, 0);
        let changePaisa = 0;
        if (dto.tenderedCashPaisa !== undefined) {
          if (dto.tenderedCashPaisa < cashTotalPaisa) {
            throw new BadRequestException({
              code: ApiErrorCode.INVALID_PAYMENT_SUM,
              message: 'Tendered cash cannot be less than the cash payment amount',
            });
          }
          changePaisa = dto.tenderedCashPaisa - cashTotalPaisa;
        }

        // 7. Lock stock_levels rows in ascending product_id order and verify stock availability
        //    BEFORE allocating invoice number so failed checkouts create zero invoice gaps
        await this.lockAndValidateStock(
          tx,
          tenantId,
          branch.id,
          pricedLines,
          tenant.allow_negative_stock,
        );

        // 8. Allocate gap-free invoice number per branch (counter row lock)
        const invoiceNumber = await this.allocateInvoiceNumber(
          tx,
          tenantId,
          branch.id,
          branch.code,
        );

        // 9. Insert Sale, SaleItems, SalePayments
        const sale = await tx.sale.create({
          data: {
            tenant_id: tenantId,
            branch_id: branch.id,
            customer_id: dto.customerId ?? null,
            cashier_id: user.sub,
            shift_id: activeShiftId,
            credit_terms_days: effectiveCreditTermsDays > 0 ? effectiveCreditTermsDays : null,
            due_date: dueDate,
            invoice_number: invoiceNumber,
            idempotency_key: idempotencyKey,
            payload_hash: payloadHash,
            status: SaleStatus.COMPLETED,
            subtotal_paisa: BigInt(totals.subtotalPaisa),
            line_discount_paisa: BigInt(totals.lineDiscountPaisa),
            order_discount_paisa: BigInt(totals.orderDiscountPaisa),
            promo_discount_paisa: BigInt(totals.totalPromoDiscountPaisa),
            discount_paisa: BigInt(totals.totalDiscountPaisa),
            vat_paisa: BigInt(totals.vatPaisa),
            total_paisa: BigInt(totals.totalPaisa),
            paid_paisa: BigInt(paymentCheck.paidNonDuePaisa),
            due_paisa: BigInt(paymentCheck.duePaisa),
            change_paisa: BigInt(changePaisa),
            applied_promotions:
              promoEval && promoEval.appliedPromotions.length > 0
                ? (promoEval.appliedPromotions as unknown as Prisma.InputJsonValue)
                : Prisma.JsonNull,
            notes: dto.notes ?? null,
            discount_approved_by: discountApprovedBy,
          },
        });

        for (let i = 0; i < pricedLines.length; i++) {
          const line = pricedLines[i];
          const computed = totals.lines[i];
          const lineDiscount = computed.lineDiscountPaisa + computed.allocatedOrderDiscountPaisa;

          const saleItem = await tx.saleItem.create({
            data: {
              tenant_id: tenantId,
              sale_id: sale.id,
              product_id: line.productId,
              variant_id: line.variantId,
              product_name: line.productName,
              sku: line.sku,
              quantity: new Prisma.Decimal(line.quantity),
              unit_price_paisa: BigInt(line.unitPricePaisa),
              unit_cost_paisa: BigInt(line.unitCostPaisa),
              gross_paisa: BigInt(computed.grossPaisa),
              promo_discount_paisa: BigInt(computed.promoDiscountPaisa),
              discount_paisa: BigInt(lineDiscount),
              vat_rate_percent: new Prisma.Decimal(line.vatRatePercent),
              vat_paisa: BigInt(computed.vatPaisa),
              total_paisa: BigInt(computed.lineTotalPaisa),
              is_bundle: line.isBundle,
              bundle_components:
                line.isBundle && line.bundleComponents.length > 0
                  ? (line.bundleComponents as unknown as Prisma.InputJsonValue)
                  : Prisma.JsonNull,
              serial_numbers:
                line.serialNumbers.length > 0
                  ? (line.serialNumbers as unknown as Prisma.InputJsonValue)
                  : Prisma.JsonNull,
            },
          });

          if (line.isSerialTracked) {
            await this.inventoryService.consumeSerialsForSaleInternal(tx, {
              tenantId,
              branchId: branch.id,
              productId: line.productId,
              serialNumbers: line.serialNumbers,
              saleId: sale.id,
              saleItemId: saleItem.id,
              customerId: dto.customerId ?? null,
              warrantyMonths: line.warrantyMonths,
              soldAt: saleNow,
              invoiceNumber,
              userId: user.sub,
            });
          }

          if (line.isBundle && line.bundleComponents.length > 0) {
            for (const comp of line.bundleComponents) {
              const componentDeduction = Number((line.quantity * comp.componentQty).toFixed(3));
              const move = await this.inventoryService.recordMovementInternal(tx, {
                tenantId,
                branchId: branch.id,
                productId: comp.productId,
                type: StockMovementType.SALE,
                quantity: -componentDeduction,
                unitCostPaisa: comp.unitCostPaisa,
                referenceType: 'SALE',
                referenceId: sale.id,
                notes: `POS Sale ${invoiceNumber} (Bundle: ${line.productName})`,
                userId: user.sub,
              });
              lowStockAlerts.push({
                branchId: branch.id,
                productId: comp.productId,
                productName: move.product.name,
                sku: move.product.sku,
                previousQuantity: move.currentQty,
                currentQuantity: move.newQty,
                reorderPoint: Number(move.stockLevel.reorder_point),
                quantityDelta: -componentDeduction,
              });
            }
          } else {
            const move = await this.inventoryService.recordMovementInternal(tx, {
              tenantId,
              branchId: branch.id,
              productId: line.productId,
              type: StockMovementType.SALE,
              quantity: -line.quantity,
              unitCostPaisa: line.unitCostPaisa,
              referenceType: 'SALE',
              referenceId: sale.id,
              notes: `POS Sale ${invoiceNumber}`,
              userId: user.sub,
            });
            lowStockAlerts.push({
              branchId: branch.id,
              productId: line.productId,
              productName: move.product.name,
              sku: move.product.sku,
              previousQuantity: move.currentQty,
              currentQuantity: move.newQty,
              reorderPoint: Number(move.stockLevel.reorder_point),
              quantityDelta: -line.quantity,
            });
          }
        }

        // Record promotion redemptions & increment counters atomically
        if (promoEval && promoEval.appliedPromotions.length > 0) {
          for (const applied of promoEval.appliedPromotions) {
            await tx.promotionRedemption.create({
              data: {
                tenant_id: tenantId,
                promotion_id: applied.promotionId,
                sale_id: sale.id,
                customer_id: dto.customerId ?? null,
                discount_paisa: BigInt(applied.discountPaisa),
                sale_subtotal_paisa: BigInt(totals.subtotalPaisa),
                sale_total_paisa: BigInt(totals.totalPaisa),
                status: PromotionRedemptionStatus.APPLIED,
              },
            });
            await tx.promotion.update({
              where: { id: applied.promotionId },
              data: { redemption_count: { increment: 1 } },
            });
          }
        }

        for (const p of dto.payments) {
          if (p.amountPaisa === 0 && totals.totalPaisa > 0) continue;
          await tx.salePayment.create({
            data: {
              tenant_id: tenantId,
              sale_id: sale.id,
              method: p.method,
              amount_paisa: BigInt(p.amountPaisa),
              reference_number: p.referenceNumber ?? null,
            },
          });

          if (p.method !== SalePaymentMethod.DUE && p.amountPaisa > 0 && this.accountsService) {
            await this.accountsService.recordByPaymentMethodInternal(tx, {
              tenantId,
              branchId: branch.id,
              paymentMethod: p.method,
              type: AccountTransactionType.SALE_RECEIPT,
              direction: AccountTransactionDirection.INFLOW,
              amountPaisa: p.amountPaisa,
              referenceType: 'SALE',
              referenceId: sale.id,
              notes: `POS Sale ${invoiceNumber}`,
              userId: user.sub,
            });
          }
        }

        // 10. Append customer ledger row if due portion > 0 (enforces credit limit)
        if (paymentCheck.duePaisa > 0 && dto.customerId) {
          await this.customersService.appendLedgerEntryInternal(tx, {
            tenantId,
            customerId: dto.customerId,
            branchId: branch.id,
            type: CustomerLedgerEntryType.SALE_DUE,
            amountPaisa: paymentCheck.duePaisa,
            referenceType: 'SALE',
            referenceId: sale.id,
            dueDate,
            notes: `Credit sale invoice ${invoiceNumber}`,
            userId: user.sub,
          });
        }

        // 10b. Auto-post balanced double-entry journal entry for the sale
        if (this.accountingService) {
          const saleCogsPaisa = pricedLines.reduce(
            (sum, l) => sum + Math.round(l.quantity * l.unitCostPaisa),
            0,
          );
          await this.accountingService.autoPostSaleInternal(tx, {
            tenantId,
            branchId: branch.id,
            saleId: sale.id,
            invoiceNumber,
            saleDate: saleNow,
            totalPaisa: totals.totalPaisa,
            vatPaisa: totals.vatPaisa,
            duePaisa: paymentCheck.duePaisa,
            cogsPaisa: saleCogsPaisa,
            payments: dto.payments.map((p) => ({ method: p.method, amountPaisa: p.amountPaisa })),
            userId: user.sub,
            isB2b: false,
          });
        }

        // 11. Remove held cart if checkout originated from a held cart
        if (dto.heldCartId) {
          await tx.heldCart.deleteMany({
            where: { id: dto.heldCartId, tenant_id: tenantId },
          });
        }

        // 12. Audit log
        await tx.auditLog.create({
          data: {
            tenant_id: tenantId,
            user_id: user.sub,
            action: 'SALE_CREATED',
            entity_type: 'Sale',
            entity_id: sale.id,
            new_values: {
              invoiceNumber,
              branchId: branch.id,
              totalPaisa: totals.totalPaisa,
              paidPaisa: paymentCheck.paidNonDuePaisa,
              duePaisa: paymentCheck.duePaisa,
            },
          },
        });

        const createdSale = await tx.sale.findUnique({
          where: { id: sale.id },
          include: SALE_DETAIL_INCLUDE,
        });

        return { isFreshSale: true, sale: createdSale };
  }

  // ================= 2. SALES QUERIES, RECEIPT HTML & A4 PDF =================

  async listSales(tenantId: string, query: SaleQueryInput) {
    const where: Prisma.SaleWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.customerId ? { customer_id: query.customerId } : {}),
      ...(query.cashierId ? { cashier_id: query.cashierId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { invoice_number: { contains: query.search, mode: 'insensitive' } },
              { notes: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.startDate || query.endDate
        ? {
            created_at: {
              ...(query.startDate ? { gte: query.startDate } : {}),
              ...(query.endDate ? { lte: query.endDate } : {}),
            },
          }
        : {}),
    };

    const [total, sales] = await Promise.all([
      this.prisma.sale.count({ where }),
      this.prisma.sale.findMany({
        where,
        include: {
          branch: { select: { id: true, name: true, code: true } },
          customer: { select: { id: true, name: true, phone: true } },
          cashier: { select: { id: true, name: true } },
          payments: true,
        },
        orderBy: [{ created_at: 'desc' }, { invoice_number: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: sales,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getSaleById(tenantId: string, saleId: string) {
    const sale = await this.prisma.sale.findFirst({
      where: { id: saleId, tenant_id: tenantId },
      include: SALE_DETAIL_INCLUDE,
    });

    if (!sale) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Sale invoice not found',
      });
    }

    return sale;
  }

  async getSaleReceiptHtml(tenantId: string, saleId: string): Promise<string> {
    const data = await this.buildSaleDocumentData(tenantId, saleId);
    const digitalReceipt = await this.getOrCreateActiveDigitalReceiptForSale(tenantId, saleId);
    data.digitalReceipt = {
      url: digitalReceipt.url,
      qrSvg: digitalReceipt.qrSvg,
      expiresAt: digitalReceipt.expiresAt,
    };
    return this.saleInvoicePdfService.generateThermalReceiptHtml(data);
  }

  async getSaleInvoicePdf(
    tenantId: string,
    saleId: string,
  ): Promise<{ filename: string; buffer: Buffer }> {
    const data = await this.buildSaleDocumentData(tenantId, saleId);
    const buffer = await this.saleInvoicePdfService.generateA4InvoicePdf(data);
    return {
      filename: `invoice-${data.sale.invoiceNumber}.pdf`,
      buffer,
    };
  }

  // ================= 3. HELD CARTS =================

  async createHeldCart(tenantId: string, user: AuthTokenPayload, dto: CreateHeldCartDto) {
    await this.assertBranchAccess(tenantId, user, dto.branchId);

    const branch = await this.prisma.branch.findFirst({
      where: { id: dto.branchId, tenant_id: tenantId },
      select: { id: true },
    });
    if (!branch) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Branch not found for this tenant',
      });
    }

    if (dto.customerId) {
      const customer = await this.prisma.customer.findFirst({
        where: { id: dto.customerId, tenant_id: tenantId },
        select: { id: true },
      });
      if (!customer) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Customer not found for this tenant',
        });
      }
    }

    return await this.prisma.heldCart.create({
      data: {
        tenant_id: tenantId,
        branch_id: dto.branchId,
        customer_id: dto.customerId ?? null,
        cashier_id: user.sub,
        reference_note: dto.referenceNote ?? null,
        cart_data: {
          items: dto.items,
          orderDiscountPaisa: dto.orderDiscountPaisa,
          orderDiscountPercent: dto.orderDiscountPercent,
        } as Prisma.InputJsonValue,
        notes: dto.notes ?? null,
      },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        customer: { select: { id: true, name: true, phone: true } },
      },
    });
  }

  async listHeldCarts(tenantId: string, query: HeldCartQueryInput) {
    const where: Prisma.HeldCartWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
    };

    const [total, carts] = await Promise.all([
      this.prisma.heldCart.count({ where }),
      this.prisma.heldCart.findMany({
        where,
        include: {
          branch: { select: { id: true, name: true, code: true } },
          customer: { select: { id: true, name: true, phone: true } },
        },
        orderBy: { created_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: carts,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getHeldCartById(tenantId: string, cartId: string) {
    const cart = await this.prisma.heldCart.findFirst({
      where: { id: cartId, tenant_id: tenantId },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        customer: { select: { id: true, name: true, phone: true } },
      },
    });
    if (!cart) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Held cart not found',
      });
    }
    return cart;
  }

  async resumeHeldCart(tenantId: string, cartId: string) {
    const cart = await this.getHeldCartById(tenantId, cartId);
    await this.prisma.heldCart.delete({ where: { id: cart.id } });
    return cart;
  }

  async deleteHeldCart(tenantId: string, cartId: string) {
    const cart = await this.getHeldCartById(tenantId, cartId);
    await this.prisma.heldCart.delete({ where: { id: cart.id } });
    return { deleted: true, id: cart.id };
  }

  // ================= 4. RETURNS & REFUNDS =================

  async createReturn(
    tenantId: string,
    user: AuthTokenPayload,
    saleId: string,
    dto: CreateSaleReturnDto,
  ) {
    return await this.prisma.$transaction(async (tx) => {
      // Lock sale row
      const [saleLock] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM sales
        WHERE id = ${saleId}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `;
      if (!saleLock) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Sale invoice not found',
        });
      }

      const sale = await tx.sale.findFirst({
        where: { id: saleId, tenant_id: tenantId },
        include: {
          items: true,
          returns: true,
        },
      });
      if (!sale) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Sale invoice not found',
        });
      }

      if (sale.status === SaleStatus.VOIDED) {
        throw new BadRequestException({
          code: ApiErrorCode.INVOICE_ALREADY_VOIDED,
          message: 'Cannot process return on a voided invoice',
        });
      }

      const saleItemMap = new Map(sale.items.map((item) => [item.id, item]));
      const returnItemsToCreate: Array<{
        saleItem: (typeof sale.items)[number];
        returnQty: number;
        unitPricePaisa: number;
        vatPaisa: number;
        totalPaisa: number;
        requestedSerialNumbers?: string[];
      }> = [];

      let totalReturnPaisa = 0;

      for (const reqItem of dto.items) {
        const saleItem = saleItemMap.get(reqItem.saleItemId);
        if (!saleItem) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: `Sale item ${reqItem.saleItemId} not found on this invoice`,
          });
        }

        const soldQty = Number(saleItem.quantity);
        const alreadyReturned = Number(saleItem.returned_quantity);
        const remainingReturnable = soldQty - alreadyReturned;

        if (reqItem.quantity > remainingReturnable + 1e-9) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: `Return quantity (${reqItem.quantity}) exceeds remaining returnable quantity (${remainingReturnable}) for ${saleItem.product_name}`,
          });
        }

        // Proportional refund based on line net total & VAT
        const ratio = reqItem.quantity / soldQty;
        const isFullRemaining = Math.abs(reqItem.quantity - remainingReturnable) < 1e-9;

        let lineTotalRefund: number;
        let lineVatRefund: number;
        if (alreadyReturned === 0 && isFullRemaining) {
          lineTotalRefund = Number(saleItem.total_paisa);
          lineVatRefund = Number(saleItem.vat_paisa);
        } else {
          lineTotalRefund = Math.round(Number(saleItem.total_paisa) * ratio);
          lineVatRefund = Math.round(Number(saleItem.vat_paisa) * ratio);
        }

        totalReturnPaisa += lineTotalRefund;
        returnItemsToCreate.push({
          saleItem,
          returnQty: reqItem.quantity,
          unitPricePaisa: Number(saleItem.unit_price_paisa),
          vatPaisa: lineVatRefund,
          totalPaisa: lineTotalRefund,
          requestedSerialNumbers: reqItem.serialNumbers,
        });
      }

      // Compute due reversal vs cash/payment refund
      const previouslyReversedDue = sale.returns.reduce(
        (sum, r) => sum + Number(r.due_reversed_paisa),
        0,
      );
      const remainingSaleDue = Math.max(0, Number(sale.due_paisa) - previouslyReversedDue);

      let dueReversedPaisa = 0;
      let cashRefundPaisa = 0;

      if (dto.refundMethod === 'DUE_REVERSAL') {
        if (!sale.customer_id || totalReturnPaisa > remainingSaleDue) {
          throw new BadRequestException({
            code: ApiErrorCode.INVALID_PAYMENT_SUM,
            message: 'Return total exceeds remaining customer due on this sale',
          });
        }
        dueReversedPaisa = totalReturnPaisa;
      } else if (dto.refundMethod === 'AUTO') {
        dueReversedPaisa = sale.customer_id ? Math.min(remainingSaleDue, totalReturnPaisa) : 0;
        cashRefundPaisa = totalReturnPaisa - dueReversedPaisa;
      } else {
        cashRefundPaisa = totalReturnPaisa;
      }

      const returnNumber = `SRET-${Date.now().toString(36).toUpperCase()}-${Math.floor(
        1000 + Math.random() * 9000,
      )}`;

      const saleReturn = await tx.saleReturn.create({
        data: {
          tenant_id: tenantId,
          sale_id: sale.id,
          branch_id: sale.branch_id,
          return_number: returnNumber,
          total_paisa: BigInt(totalReturnPaisa),
          due_reversed_paisa: BigInt(dueReversedPaisa),
          cash_refund_paisa: BigInt(cashRefundPaisa),
          refund_method: dto.refundMethod,
          reason: dto.reason,
          created_by: user.sub,
        },
      });

      for (const rItem of returnItemsToCreate) {
        const hasSerialTracking =
          Array.isArray(rItem.saleItem.serial_numbers) && rItem.saleItem.serial_numbers.length > 0;
        let restoredSerials: string[] = [];

        if (hasSerialTracking) {
          restoredSerials = await this.inventoryService.restoreSerialsOnReturnInternal(tx, {
            tenantId,
            branchId: sale.branch_id,
            saleId: sale.id,
            saleItemId: rItem.saleItem.id,
            productId: rItem.saleItem.product_id,
            requestedSerialNumbers: rItem.requestedSerialNumbers,
            returnQty: rItem.returnQty,
            eventType: SerialHistoryEventType.SALE_RETURNED,
            referenceType: 'SALE_RETURN',
            referenceId: saleReturn.id,
            notes: `Returned via ${returnNumber} for ${sale.invoice_number}: ${dto.reason}`,
            userId: user.sub,
          });
        }

        await tx.saleReturnItem.create({
          data: {
            tenant_id: tenantId,
            sale_return_id: saleReturn.id,
            sale_item_id: rItem.saleItem.id,
            product_id: rItem.saleItem.product_id,
            quantity: new Prisma.Decimal(rItem.returnQty),
            unit_price_paisa: BigInt(rItem.unitPricePaisa),
            vat_paisa: BigInt(rItem.vatPaisa),
            total_paisa: BigInt(rItem.totalPaisa),
            serial_numbers:
              restoredSerials.length > 0
                ? (restoredSerials as unknown as Prisma.InputJsonValue)
                : Prisma.JsonNull,
          },
        });

        await tx.saleItem.update({
          where: { id: rItem.saleItem.id },
          data: {
            returned_quantity: new Prisma.Decimal(
              Number(rItem.saleItem.returned_quantity) + rItem.returnQty,
            ),
          },
        });

        // Put returned stock back into inventory (expanding bundle components if bundle)
        const returnBundleComponents =
          rItem.saleItem.is_bundle && Array.isArray(rItem.saleItem.bundle_components)
            ? (rItem.saleItem.bundle_components as Array<{
                productId: string;
                componentQty: number;
                unitCostPaisa: number;
              }>)
            : [];

        if (returnBundleComponents.length > 0) {
          for (const comp of returnBundleComponents) {
            const restoredQty = Number((rItem.returnQty * comp.componentQty).toFixed(3));
            await this.inventoryService.recordMovementInternal(tx, {
              tenantId,
              branchId: sale.branch_id,
              productId: comp.productId,
              type: StockMovementType.SALE_RETURN,
              quantity: restoredQty,
              unitCostPaisa: comp.unitCostPaisa,
              referenceType: 'SALE_RETURN',
              referenceId: saleReturn.id,
              notes: `Sale return ${returnNumber} for ${sale.invoice_number} (Bundle: ${rItem.saleItem.product_name})`,
              userId: user.sub,
            });
          }
        } else {
          await this.inventoryService.recordMovementInternal(tx, {
            tenantId,
            branchId: sale.branch_id,
            productId: rItem.saleItem.product_id,
            type: StockMovementType.SALE_RETURN,
            quantity: rItem.returnQty,
            unitCostPaisa: Number(rItem.saleItem.unit_cost_paisa),
            referenceType: 'SALE_RETURN',
            referenceId: saleReturn.id,
            notes: `Sale return ${returnNumber} for ${sale.invoice_number}`,
            userId: user.sub,
          });
        }
      }

      if (dueReversedPaisa > 0 && sale.customer_id) {
        await this.customersService.appendLedgerEntryInternal(tx, {
          tenantId,
          customerId: sale.customer_id,
          branchId: sale.branch_id,
          type: CustomerLedgerEntryType.RETURN,
          amountPaisa: -dueReversedPaisa,
          referenceType: 'SALE_RETURN',
          referenceId: saleReturn.id,
          notes: `Sale return ${returnNumber} (${sale.invoice_number})`,
          userId: user.sub,
        });
      }

      if (cashRefundPaisa > 0 && this.accountsService) {
        const resolvedRefundMethod =
          !dto.refundMethod || dto.refundMethod === 'AUTO'
            ? SalePaymentMethod.CASH
            : dto.refundMethod;
        await this.accountsService.recordByPaymentMethodInternal(tx, {
          tenantId,
          branchId: sale.branch_id,
          paymentMethod: resolvedRefundMethod,
          type: AccountTransactionType.SALE_REFUND,
          direction: AccountTransactionDirection.OUTFLOW,
          amountPaisa: cashRefundPaisa,
          referenceType: 'SALE_RETURN',
          referenceId: saleReturn.id,
          notes: `Sale return refund ${returnNumber} (${sale.invoice_number})`,
          userId: user.sub,
        });
      }

      if (this.accountingService) {
        const resolvedRefundMethod =
          !dto.refundMethod || dto.refundMethod === 'AUTO'
            ? SalePaymentMethod.CASH
            : dto.refundMethod;
        const vatReturnedPaisa = returnItemsToCreate.reduce((sum, r) => sum + r.vatPaisa, 0);
        const returnedCogsPaisa = returnItemsToCreate.reduce(
          (sum, r) => sum + Math.round(r.returnQty * Number(r.saleItem.unit_cost_paisa)),
          0,
        );
        await this.accountingService.autoPostSaleReturnInternal(tx, {
          tenantId,
          branchId: sale.branch_id,
          saleReturnId: saleReturn.id,
          returnNumber,
          invoiceNumber: sale.invoice_number,
          returnDate: new Date(),
          totalReturnPaisa,
          vatReturnedPaisa,
          dueReversedPaisa,
          cashRefundPaisa,
          refundMethod: resolvedRefundMethod,
          returnedCogsPaisa,
          userId: user.sub,
        });
      }

      // Check whether all items are now fully returned
      const updatedItems = await tx.saleItem.findMany({
        where: { sale_id: sale.id, tenant_id: tenantId },
      });
      const allReturned = updatedItems.every(
        (item) => Number(item.returned_quantity) >= Number(item.quantity) - 1e-9,
      );

      await tx.sale.update({
        where: { id: sale.id },
        data: {
          status: allReturned ? SaleStatus.RETURNED : SaleStatus.PARTIAL_RETURNED,
        },
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: user.sub,
          action: 'SALE_RETURNED',
          entity_type: 'SaleReturn',
          entity_id: saleReturn.id,
          new_values: {
            saleId: sale.id,
            returnNumber,
            totalReturnPaisa,
            dueReversedPaisa,
            cashRefundPaisa,
          },
        },
      });

      return await tx.saleReturn.findUnique({
        where: { id: saleReturn.id },
        include: { items: true },
      });
    });
  }

  // ================= 5. VOID WITH MANAGER PIN =================

  async voidSale(tenantId: string, user: AuthTokenPayload, saleId: string, dto: VoidSaleDto) {
    return await this.prisma.$transaction(async (tx) => {
      const [saleLock] = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM sales
        WHERE id = ${saleId}::uuid AND tenant_id = ${tenantId}::uuid
        FOR UPDATE
      `;
      if (!saleLock) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Sale invoice not found',
        });
      }

      const sale = await tx.sale.findFirst({
        where: { id: saleId, tenant_id: tenantId },
        include: { items: true, payments: true, returns: true },
      });
      if (!sale) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Sale invoice not found',
        });
      }

      if (sale.status === SaleStatus.VOIDED) {
        throw new BadRequestException({
          code: ApiErrorCode.INVOICE_ALREADY_VOIDED,
          message: 'Sale invoice is already voided',
        });
      }

      if (sale.returns.length > 0) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Cannot void a sale that already has return transactions',
        });
      }

      if (sale.is_b2b) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message:
            'Cannot void a B2B invoice billed from delivery challans; process a sales return instead',
        });
      }

      // Verify Manager PIN against active OWNER / MANAGER users in this tenant
      const approver = await this.verifyManagerPin(tx, tenantId, dto.managerPin);

      // Restore sold stock (expanding bundle components if bundle)
      for (const item of sale.items) {
        const voidBundleComponents =
          item.is_bundle && Array.isArray(item.bundle_components)
            ? (item.bundle_components as Array<{
                productId: string;
                componentQty: number;
                unitCostPaisa: number;
              }>)
            : [];

        if (voidBundleComponents.length > 0) {
          for (const comp of voidBundleComponents) {
            const restoredQty = Number((Number(item.quantity) * comp.componentQty).toFixed(3));
            await this.inventoryService.recordMovementInternal(tx, {
              tenantId,
              branchId: sale.branch_id,
              productId: comp.productId,
              type: StockMovementType.SALE_RETURN,
              quantity: restoredQty,
              unitCostPaisa: comp.unitCostPaisa,
              referenceType: 'SALE_VOID',
              referenceId: sale.id,
              notes: `Void reversal for ${sale.invoice_number} (Bundle: ${item.product_name}): ${dto.reason}`,
              userId: user.sub,
            });
          }
        } else {
          await this.inventoryService.recordMovementInternal(tx, {
            tenantId,
            branchId: sale.branch_id,
            productId: item.product_id,
            type: StockMovementType.SALE_RETURN,
            quantity: Number(item.quantity),
            unitCostPaisa: Number(item.unit_cost_paisa),
            referenceType: 'SALE_VOID',
            referenceId: sale.id,
            notes: `Void reversal for ${sale.invoice_number}: ${dto.reason}`,
            userId: user.sub,
          });
        }

        if (Array.isArray(item.serial_numbers) && item.serial_numbers.length > 0) {
          await this.inventoryService.restoreSerialsOnReturnInternal(tx, {
            tenantId,
            branchId: sale.branch_id,
            saleId: sale.id,
            saleItemId: item.id,
            productId: item.product_id,
            returnQty: Number(item.quantity),
            eventType: SerialHistoryEventType.SALE_VOIDED,
            referenceType: 'SALE_VOID',
            referenceId: sale.id,
            notes: `Sale voided (${sale.invoice_number}): ${dto.reason}`,
            userId: user.sub,
          });
        }
      }

      // Void promotion redemptions on this sale so usage/customer limits are released
      const appliedRedemptions = await tx.promotionRedemption.findMany({
        where: {
          tenant_id: tenantId,
          sale_id: sale.id,
          status: PromotionRedemptionStatus.APPLIED,
        },
        select: { id: true, promotion_id: true },
      });
      if (appliedRedemptions.length > 0) {
        await tx.promotionRedemption.updateMany({
          where: {
            tenant_id: tenantId,
            sale_id: sale.id,
            status: PromotionRedemptionStatus.APPLIED,
          },
          data: {
            status: PromotionRedemptionStatus.VOIDED,
            voided_at: new Date(),
          },
        });
        for (const r of appliedRedemptions) {
          await tx.$executeRaw`
            UPDATE promotions
            SET redemption_count = GREATEST(0, redemption_count - 1)
            WHERE id = ${r.promotion_id}::uuid AND tenant_id = ${tenantId}::uuid
          `;
        }
      }

      // Reverse any customer due posted by this sale
      const dueAmount = Number(sale.due_paisa);
      if (dueAmount > 0 && sale.customer_id) {
        await this.customersService.appendLedgerEntryInternal(tx, {
          tenantId,
          customerId: sale.customer_id,
          branchId: sale.branch_id,
          type: CustomerLedgerEntryType.RETURN,
          amountPaisa: -dueAmount,
          referenceType: 'SALE_VOID',
          referenceId: sale.id,
          notes: `Void invoice ${sale.invoice_number}: ${dto.reason}`,
          userId: user.sub,
        });
      }

      // Reverse non-due money account receipts posted by this sale
      if (this.accountsService) {
        for (const p of sale.payments) {
          const amt = Number(p.amount_paisa);
          if (p.method !== SalePaymentMethod.DUE && amt > 0) {
            await this.accountsService.recordByPaymentMethodInternal(tx, {
              tenantId,
              branchId: sale.branch_id,
              paymentMethod: p.method,
              type: AccountTransactionType.SALE_REFUND,
              direction: AccountTransactionDirection.OUTFLOW,
              amountPaisa: amt,
              referenceType: 'SALE_VOID',
              referenceId: sale.id,
              notes: `Void reversal for ${sale.invoice_number}: ${dto.reason}`,
              userId: user.sub,
            });
          }
        }
      }

      if (this.accountingService) {
        const voidCogsPaisa = sale.items.reduce(
          (sum, item) => sum + Math.round(Number(item.quantity) * Number(item.unit_cost_paisa)),
          0,
        );
        await this.accountingService.autoPostSaleVoidInternal(tx, {
          tenantId,
          branchId: sale.branch_id,
          saleId: sale.id,
          invoiceNumber: sale.invoice_number,
          voidDate: new Date(),
          totalPaisa: Number(sale.total_paisa),
          vatPaisa: Number(sale.vat_paisa),
          duePaisa: Number(sale.due_paisa),
          cogsPaisa: voidCogsPaisa,
          payments: sale.payments.map((p) => ({
            method: p.method,
            amountPaisa: Number(p.amount_paisa),
          })),
          userId: user.sub,
        });
      }

      const voidedSale = await tx.sale.update({
        where: { id: sale.id },
        data: {
          status: SaleStatus.VOIDED,
          voided_at: new Date(),
          voided_by: user.sub,
          void_approved_by: approver.id,
          void_reason: dto.reason,
        },
        include: SALE_DETAIL_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          tenant_id: tenantId,
          user_id: user.sub,
          action: 'SALE_VOIDED',
          entity_type: 'Sale',
          entity_id: sale.id,
          new_values: {
            invoiceNumber: sale.invoice_number,
            reason: dto.reason,
            approvedBy: approver.id,
          },
        },
      });

      return voidedSale;
    });
  }

  // ================= 6. SHIFTS (P1) & Z REPORT =================

  async openShift(tenantId: string, user: AuthTokenPayload, dto: OpenShiftDto) {
    await this.assertBranchAccess(tenantId, user, dto.branchId);

    const branch = await this.prisma.branch.findFirst({
      where: { id: dto.branchId, tenant_id: tenantId },
      select: { id: true },
    });
    if (!branch) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Branch not found for this tenant',
      });
    }

    const existingOpen = await this.prisma.shift.findFirst({
      where: {
        tenant_id: tenantId,
        branch_id: dto.branchId,
        cashier_id: user.sub,
        status: ShiftStatus.OPEN,
      },
    });

    if (existingOpen) {
      throw new ConflictException({
        code: ApiErrorCode.SHIFT_ALREADY_OPEN,
        message: 'An open shift already exists for this cashier in this branch',
      });
    }

    return await this.prisma.shift.create({
      data: {
        tenant_id: tenantId,
        branch_id: dto.branchId,
        cashier_id: user.sub,
        status: ShiftStatus.OPEN,
        opening_float_paisa: BigInt(dto.openingFloatPaisa),
        notes: dto.notes ?? null,
      },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        cashier: { select: { id: true, name: true, role: true } },
      },
    });
  }

  async recordShiftCashMovement(
    tenantId: string,
    user: AuthTokenPayload,
    shiftId: string,
    dto: ShiftCashMovementDto,
  ) {
    const shift = await this.prisma.shift.findFirst({
      where: { id: shiftId, tenant_id: tenantId },
    });
    if (!shift) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Shift not found',
      });
    }
    if (shift.status !== ShiftStatus.OPEN) {
      throw new BadRequestException({
        code: ApiErrorCode.SHIFT_NOT_OPEN,
        message: 'Cannot record cash movement on a closed shift',
      });
    }

    return await this.prisma.shiftCashMovement.create({
      data: {
        tenant_id: tenantId,
        shift_id: shift.id,
        type: dto.type,
        amount_paisa: BigInt(dto.amountPaisa),
        reason: dto.reason,
        created_by: user.sub,
      },
    });
  }

  async closeShift(tenantId: string, user: AuthTokenPayload, shiftId: string, dto: CloseShiftDto) {
    const shift = await this.prisma.shift.findFirst({
      where: { id: shiftId, tenant_id: tenantId },
    });
    if (!shift) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Shift not found',
      });
    }
    if (shift.status !== ShiftStatus.OPEN) {
      throw new BadRequestException({
        code: ApiErrorCode.SHIFT_NOT_OPEN,
        message: 'Shift is already closed',
      });
    }

    if (shift.cashier_id !== user.sub && user.role !== Role.OWNER && user.role !== Role.MANAGER) {
      throw new ForbiddenException({
        code: ApiErrorCode.FORBIDDEN,
        message: 'You can only close your own shift',
      });
    }

    const summary = await this.computeShiftFinancials(tenantId, shift);
    const countedCashPaisa = BigInt(dto.countedCashPaisa);
    const expectedCashPaisa = BigInt(summary.expectedCashPaisa);
    const variancePaisa = countedCashPaisa - expectedCashPaisa;

    const closed = await this.prisma.shift.update({
      where: { id: shift.id },
      data: {
        status: ShiftStatus.CLOSED,
        counted_cash_paisa: countedCashPaisa,
        expected_cash_paisa: expectedCashPaisa,
        variance_paisa: variancePaisa,
        closed_at: new Date(),
        ...(dto.notes ? { notes: dto.notes } : {}),
      },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        cashier: { select: { id: true, name: true, role: true } },
      },
    });

    return {
      shift: closed,
      zReport: await this.getShiftZReport(tenantId, shift.id),
    };
  }

  async getCurrentShift(tenantId: string, userId: string, branchId?: string) {
    return await this.prisma.shift.findFirst({
      where: {
        tenant_id: tenantId,
        cashier_id: userId,
        status: ShiftStatus.OPEN,
        ...(branchId ? { branch_id: branchId } : {}),
      },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        cashier: { select: { id: true, name: true, role: true } },
      },
    });
  }

  async listShifts(tenantId: string, query: ShiftQueryInput) {
    const where: Prisma.ShiftWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };

    const [total, shifts] = await Promise.all([
      this.prisma.shift.count({ where }),
      this.prisma.shift.findMany({
        where,
        include: {
          branch: { select: { id: true, name: true, code: true } },
          cashier: { select: { id: true, name: true, role: true } },
        },
        orderBy: { opened_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      data: shifts,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        hasMore: query.page * query.limit < total,
      },
    };
  }

  async getShiftZReport(tenantId: string, shiftId: string) {
    const shift = await this.prisma.shift.findFirst({
      where: { id: shiftId, tenant_id: tenantId },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        cashier: { select: { id: true, name: true, email: true, role: true } },
      },
    });
    if (!shift) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Shift not found',
      });
    }

    const financials = await this.computeShiftFinancials(tenantId, shift);
    return {
      shift,
      ...financials,
    };
  }

  // ================= PRIVATE HELPERS =================

  private computeCheckoutPayloadHash(dto: CreateSaleDto): string {
    const normalized = {
      branchId: dto.branchId,
      customerId: dto.customerId ?? null,
      shiftId: dto.shiftId ?? null,
      items: dto.items.map((i) => ({
        productId: i.productId,
        variantId: i.variantId ?? null,
        quantity: i.quantity,
        discountPaisa: i.discountPaisa ?? null,
        discountPercent: i.discountPercent ?? null,
        ...(i.serialNumbers?.length ? { serialNumbers: i.serialNumbers } : {}),
      })),
      orderDiscountPaisa: dto.orderDiscountPaisa ?? null,
      orderDiscountPercent: dto.orderDiscountPercent ?? null,
      payments: dto.payments.map((p) => ({
        method: p.method,
        amountPaisa: p.amountPaisa,
        referenceNumber: p.referenceNumber ?? null,
      })),
    };
    return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
  }

  private async assertBranchAccess(tenantId: string, user: AuthTokenPayload, branchId: string) {
    if (user.role === Role.OWNER || user.role === Role.MANAGER) {
      return;
    }
    const assignment = await this.prisma.userBranch.findFirst({
      where: {
        tenant_id: tenantId,
        user_id: user.sub,
        branch_id: branchId,
      },
    });
    if (!assignment) {
      throw new ForbiddenException({
        code: ApiErrorCode.BRANCH_ACCESS_DENIED,
        message: 'You do not have permission to operate on this branch',
      });
    }
  }

  private async resolveCheckoutShift(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    cashierId: string,
    requestedShiftId: string | null,
    requireOpenShift: boolean,
  ): Promise<string | null> {
    if (requestedShiftId) {
      const shift = await tx.shift.findFirst({
        where: {
          id: requestedShiftId,
          tenant_id: tenantId,
          branch_id: branchId,
          status: ShiftStatus.OPEN,
        },
        select: { id: true },
      });
      if (!shift) {
        throw new BadRequestException({
          code: ApiErrorCode.SHIFT_NOT_OPEN,
          message: 'Specified shift is not open in this branch',
        });
      }
      return shift.id;
    }

    const openShift = await tx.shift.findFirst({
      where: {
        tenant_id: tenantId,
        branch_id: branchId,
        cashier_id: cashierId,
        status: ShiftStatus.OPEN,
      },
      select: { id: true },
    });

    if (!openShift && requireOpenShift) {
      throw new BadRequestException({
        code: ApiErrorCode.SHIFT_NOT_OPEN,
        message: 'An open shift is required before completing a sale',
      });
    }

    return openShift?.id ?? null;
  }

  private async loadAndPriceItems(
    tx: Prisma.TransactionClient,
    tenantId: string,
    tenantVatPercent: number,
    items: CreateSaleDto['items'],
    customerGroupId: string | null = null,
  ) {
    const productIds = [...new Set(items.map((i) => i.productId))];
    const products = await tx.product.findMany({
      where: { id: { in: productIds }, tenant_id: tenantId, is_active: true },
      select: {
        id: true,
        name: true,
        sku: true,
        category_id: true,
        brand_id: true,
        cost_price: true,
        selling_price: true,
        vat_rate_percent: true,
        reorder_level: true,
        is_bundle: true,
        is_serial_tracked: true,
        warranty_months: true,
        bundle: {
          include: {
            items: {
              include: {
                component_product: {
                  select: {
                    id: true,
                    name: true,
                    sku: true,
                    cost_price: true,
                    reorder_level: true,
                    is_active: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    const productMap = new Map(products.map((p) => [p.id, p]));
    if (productMap.size !== productIds.length) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'One or more products not found or inactive for this tenant',
      });
    }

    const variantIds = [
      ...new Set(items.map((i) => i.variantId).filter((v): v is string => Boolean(v))),
    ];
    const variantMap = new Map<
      string,
      {
        id: string;
        product_id: string;
        name: string;
        sku: string;
        cost_price: bigint | null;
        selling_price: bigint | null;
      }
    >();

    if (variantIds.length > 0) {
      const variants = await tx.productVariant.findMany({
        where: { id: { in: variantIds }, tenant_id: tenantId, is_active: true },
        select: {
          id: true,
          product_id: true,
          name: true,
          sku: true,
          cost_price: true,
          selling_price: true,
        },
      });
      for (const v of variants) {
        variantMap.set(v.id, v);
      }
    }

    // Load active price lists containing any of the requested products
    const activePriceListsRaw = await tx.priceList.findMany({
      where: {
        tenant_id: tenantId,
        is_active: true,
        ...(customerGroupId
          ? { OR: [{ customer_group_id: customerGroupId }, { customer_group_id: null }] }
          : { customer_group_id: null }),
        items: { some: { product_id: { in: productIds } } },
      },
      include: {
        items: {
          where: { product_id: { in: productIds } },
          select: {
            product_id: true,
            variant_id: true,
            min_qty: true,
            unit_price_paisa: true,
          },
        },
      },
    });

    const priceLists: TieredPriceListInput[] = activePriceListsRaw.map((pl) => ({
      id: pl.id,
      name: pl.name,
      customerGroupId: pl.customer_group_id,
      priority: pl.priority,
      isActive: pl.is_active,
      validFrom: pl.valid_from,
      validTo: pl.valid_to,
      items: pl.items.map((pi) => ({
        productId: pi.product_id,
        variantId: pi.variant_id,
        minQty: Number(pi.min_qty),
        unitPricePaisa: Number(pi.unit_price_paisa),
      })),
    }));

    const now = new Date();
    const seenCartSerials = new Set<string>();

    return items.map((item) => {
      const product = productMap.get(item.productId)!;
      let variant = null;
      if (item.variantId) {
        variant = variantMap.get(item.variantId);
        if (!variant || variant.product_id !== product.id) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: 'Product variant not found or does not belong to product',
          });
        }
      }

      let serialNumbers: string[] = [];
      if (product.is_serial_tracked) {
        serialNumbers = this.inventoryService.validateAndNormalizeSerialList(
          item.serialNumbers ?? [],
          item.quantity,
          product.name,
        );
        for (const sn of serialNumbers) {
          if (seenCartSerials.has(sn)) {
            throw new BadRequestException({
              code: ApiErrorCode.BAD_REQUEST,
              message: `Serial/IMEI '${sn}' cannot appear multiple times in the same checkout`,
            });
          }
          seenCartSerials.add(sn);
        }
      } else if (item.serialNumbers && item.serialNumbers.length > 0) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Serial numbers provided for '${product.name}', which is not serial-tracked`,
        });
      }

      const baseUnitPricePaisa = Number(variant?.selling_price ?? product.selling_price);
      const resolvedPrice = resolveTieredUnitPrice({
        baseUnitPricePaisa,
        productId: product.id,
        variantId: variant?.id ?? null,
        quantity: item.quantity,
        customerGroupId,
        priceLists,
        asOf: now,
      });

      const unitPricePaisa = resolvedPrice.unitPricePaisa;

      const bundleComponents =
        product.is_bundle && product.bundle
          ? product.bundle.items.map((bi) => {
              if (!bi.component_product.is_active) {
                throw new BadRequestException({
                  code: ApiErrorCode.BAD_REQUEST,
                  message: `Bundle '${product.name}' contains inactive component '${bi.component_product.name}'`,
                });
              }
              return {
                productId: bi.component_product.id,
                productName: bi.component_product.name,
                sku: bi.component_product.sku,
                componentQty: Number(bi.quantity),
                unitCostPaisa: Number(bi.component_product.cost_price),
                reorderLevel: bi.component_product.reorder_level,
              };
            })
          : [];

      const unitCostPaisa =
        product.is_bundle && bundleComponents.length > 0
          ? bundleComponents.reduce(
              (sum, comp) => sum + Math.round(comp.unitCostPaisa * comp.componentQty),
              0,
            )
          : Number(variant?.cost_price ?? product.cost_price);

      const productVat = Number(product.vat_rate_percent);
      const vatRatePercent = productVat > 0 ? productVat : tenantVatPercent;

      return {
        productId: product.id,
        variantId: variant?.id ?? null,
        categoryId: product.category_id,
        brandId: product.brand_id,
        productName: variant ? `${product.name} (${variant.name})` : product.name,
        sku: variant?.sku ?? product.sku,
        reorderLevel: product.reorder_level,
        quantity: item.quantity,
        unitPricePaisa,
        unitCostPaisa,
        vatRatePercent,
        inputDiscountPaisa: item.discountPaisa,
        inputDiscountPercent: item.discountPercent,
        isBundle: product.is_bundle && bundleComponents.length > 0,
        bundleComponents,
        isSerialTracked: product.is_serial_tracked,
        warrantyMonths: product.warranty_months,
        serialNumbers,
      };
    });
  }

  private async lockAndValidateStock(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    pricedLines: Array<{
      productId: string;
      quantity: number;
      reorderLevel: Prisma.Decimal;
      isBundle: boolean;
      bundleComponents: Array<{
        productId: string;
        componentQty: number;
        reorderLevel: Prisma.Decimal;
      }>;
    }>,
    allowNegativeStock: boolean,
  ) {
    // Aggregate quantities per physical stock productId (expanding bundles into components)
    // and sort ascending by productId for deadlock-free locking
    const qtyByProduct = new Map<string, { qty: number; reorderLevel: Prisma.Decimal }>();
    for (const line of pricedLines) {
      if (line.isBundle && line.bundleComponents.length > 0) {
        for (const comp of line.bundleComponents) {
          const existing = qtyByProduct.get(comp.productId);
          qtyByProduct.set(comp.productId, {
            qty: Number(((existing?.qty ?? 0) + line.quantity * comp.componentQty).toFixed(3)),
            reorderLevel: comp.reorderLevel,
          });
        }
      } else {
        const existing = qtyByProduct.get(line.productId);
        qtyByProduct.set(line.productId, {
          qty: Number(((existing?.qty ?? 0) + line.quantity).toFixed(3)),
          reorderLevel: line.reorderLevel,
        });
      }
    }

    const sortedProductIds = [...qtyByProduct.keys()].sort();

    for (const productId of sortedProductIds) {
      const info = qtyByProduct.get(productId)!;
      await tx.$executeRaw`
        INSERT INTO stock_levels (id, tenant_id, branch_id, product_id, current_quantity, reserved_quantity, reorder_point, updated_at)
        VALUES (gen_random_uuid(), ${tenantId}::uuid, ${branchId}::uuid, ${productId}::uuid, 0, 0, ${info.reorderLevel}, NOW())
        ON CONFLICT (tenant_id, branch_id, product_id) DO NOTHING
      `;
    }

    const lockedRows = await tx.$queryRaw<
      Array<{ id: string; product_id: string; current_quantity: string; reserved_quantity: string }>
    >`
      SELECT id, product_id, current_quantity, reserved_quantity
      FROM stock_levels
      WHERE tenant_id = ${tenantId}::uuid
        AND branch_id = ${branchId}::uuid
        AND product_id = ANY(${sortedProductIds}::uuid[])
      ORDER BY product_id ASC
      FOR UPDATE
    `;

    const levelByProduct = new Map(
      lockedRows.map((r) => [
        r.product_id,
        {
          current: Number(r.current_quantity),
          reserved: Number(r.reserved_quantity),
          available: Number(r.current_quantity) - Number(r.reserved_quantity),
        },
      ]),
    );

    for (const productId of sortedProductIds) {
      const level = levelByProduct.get(productId) ?? { current: 0, reserved: 0, available: 0 };
      const requested = qtyByProduct.get(productId)!.qty;
      if (!allowNegativeStock && level.available - requested < 0) {
        throw new BadRequestException({
          code: ApiErrorCode.NEGATIVE_STOCK_NOT_ALLOWED,
          message: `Insufficient unreserved stock for product ${productId}. Available: ${level.available} (On hand: ${level.current}, Reserved: ${level.reserved}), Requested: ${requested}`,
          details: {
            productId,
            available: level.available,
            onHand: level.current,
            reserved: level.reserved,
            requested,
          },
        });
      }
    }
  }

  private async allocateInvoiceNumber(
    tx: Prisma.TransactionClient,
    tenantId: string,
    branchId: string,
    branchCode: string,
  ): Promise<string> {
    await tx.$executeRaw`
      INSERT INTO invoice_counters (id, tenant_id, branch_id, last_number, updated_at)
      VALUES (gen_random_uuid(), ${tenantId}::uuid, ${branchId}::uuid, 0, NOW())
      ON CONFLICT (tenant_id, branch_id) DO NOTHING
    `;

    const [counter] = await tx.$queryRaw<Array<{ id: string; last_number: number }>>`
      SELECT id, last_number
      FROM invoice_counters
      WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid
      FOR UPDATE
    `;

    const nextNumber = Number(counter.last_number) + 1;

    await tx.invoiceCounter.update({
      where: { id: counter.id },
      data: { last_number: nextNumber },
    });

    return formatBranchInvoiceNumber(branchCode, nextNumber);
  }

  private async verifyManagerPin(
    tx: Prisma.TransactionClient,
    tenantId: string,
    pin: string,
  ): Promise<{ id: string; name: string }> {
    const managers = await tx.user.findMany({
      where: {
        tenant_id: tenantId,
        status: 'ACTIVE',
        role: { in: [Role.OWNER, Role.MANAGER] },
        manager_pin_hash: { not: null },
      },
      select: { id: true, name: true, manager_pin_hash: true },
    });

    for (const mgr of managers) {
      if (mgr.manager_pin_hash && (await argon2.verify(mgr.manager_pin_hash, pin))) {
        return { id: mgr.id, name: mgr.name };
      }
    }

    throw new ForbiddenException({
      code: ApiErrorCode.FORBIDDEN,
      message: 'Invalid Manager PIN',
    });
  }

  private async buildSaleDocumentData(tenantId: string, saleId: string): Promise<SaleDocumentData> {
    const sale = await this.getSaleById(tenantId, saleId);
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, currency: true },
    });
    if (!tenant) {
      throw new NotFoundException({
        code: ApiErrorCode.TENANT_NOT_FOUND,
        message: 'Tenant not found',
      });
    }

    return {
      tenant: {
        name: tenant.name,
        currency: tenant.currency,
      },
      branch: {
        name: sale.branch.name,
        code: sale.branch.code,
        address: sale.branch.address,
        phone: sale.branch.phone,
      },
      customer: sale.customer
        ? {
            name: sale.customer.name,
            phone: sale.customer.phone,
            address: sale.customer.address,
          }
        : null,
      cashier: {
        name: sale.cashier.name,
      },
      sale: {
        id: sale.id,
        invoiceNumber: sale.invoice_number,
        status: sale.status,
        createdAt: sale.created_at,
        subtotalPaisa: Number(sale.subtotal_paisa),
        discountPaisa: Number(sale.discount_paisa),
        vatPaisa: Number(sale.vat_paisa),
        totalPaisa: Number(sale.total_paisa),
        paidPaisa: Number(sale.paid_paisa),
        duePaisa: Number(sale.due_paisa),
        changePaisa: Number(sale.change_paisa),
        notes: sale.notes,
      },
      items: sale.items.map((item) => ({
        productName: item.product_name,
        sku: item.sku,
        quantity: Number(item.quantity),
        unitPricePaisa: Number(item.unit_price_paisa),
        discountPaisa: Number(item.discount_paisa),
        vatPaisa: Number(item.vat_paisa),
        totalPaisa: Number(item.total_paisa),
        serialNumbers: Array.isArray(item.serial_numbers)
          ? item.serial_numbers.map((s) => String(s))
          : [],
      })),
      payments: sale.payments.map((p) => ({
        method: p.method,
        amountPaisa: Number(p.amount_paisa),
        referenceNumber: p.reference_number,
      })),
    };
  }

  private async computeShiftFinancials(
    tenantId: string,
    shift: { id: string; opening_float_paisa: bigint },
  ) {
    const [sales, cashMovements] = await Promise.all([
      this.prisma.sale.findMany({
        where: { tenant_id: tenantId, shift_id: shift.id },
        include: { payments: true, returns: true },
      }),
      this.prisma.shiftCashMovement.findMany({
        where: { tenant_id: tenantId, shift_id: shift.id },
        orderBy: { created_at: 'asc' },
      }),
    ]);

    const activeSales = sales.filter((s) => s.status !== SaleStatus.VOIDED);
    const voidedSales = sales.filter((s) => s.status === SaleStatus.VOIDED);

    let grossSalesPaisa = 0;
    let totalDiscountsPaisa = 0;
    let totalVatPaisa = 0;
    let netSalesPaisa = 0;

    const paymentBreakdown: Record<string, number> = {
      CASH: 0,
      CARD: 0,
      MOBILE_MONEY: 0,
      BANK_TRANSFER: 0,
      DUE: 0,
    };

    let cashRefundsPaisa = 0;
    let totalReturnsPaisa = 0;

    for (const s of activeSales) {
      grossSalesPaisa += Number(s.subtotal_paisa);
      totalDiscountsPaisa += Number(s.discount_paisa);
      totalVatPaisa += Number(s.vat_paisa);
      netSalesPaisa += Number(s.total_paisa);

      for (const p of s.payments) {
        paymentBreakdown[p.method] = (paymentBreakdown[p.method] ?? 0) + Number(p.amount_paisa);
      }

      for (const r of s.returns) {
        totalReturnsPaisa += Number(r.total_paisa);
        cashRefundsPaisa += Number(r.cash_refund_paisa);
      }
    }

    let cashInPaisa = 0;
    let cashOutPaisa = 0;
    for (const m of cashMovements) {
      if (m.type === ShiftCashMovementType.CASH_IN) {
        cashInPaisa += Number(m.amount_paisa);
      } else {
        cashOutPaisa += Number(m.amount_paisa);
      }
    }

    const openingFloatPaisa = Number(shift.opening_float_paisa);
    const cashSalesPaisa = paymentBreakdown.CASH ?? 0;
    const expectedCashPaisa =
      openingFloatPaisa + cashSalesPaisa - cashRefundsPaisa + cashInPaisa - cashOutPaisa;

    return {
      salesCount: activeSales.length,
      voidedCount: voidedSales.length,
      grossSalesPaisa,
      totalDiscountsPaisa,
      totalVatPaisa,
      netSalesPaisa,
      totalReturnsPaisa,
      cashRefundsPaisa,
      paymentBreakdown,
      openingFloatPaisa,
      cashInPaisa,
      cashOutPaisa,
      expectedCashPaisa,
      cashMovements,
    };
  }

  // ================= 7. DIGITAL RECEIPT LINKS (PHASE 30) =================

  private buildDigitalReceiptResponse(
    record: {
      id: string;
      sale_id: string;
      token_id: string;
      expires_at: Date;
      revoked_at: Date | null;
      last_accessed_at: Date | null;
      created_at: Date;
    },
    includeSecretToken = false,
  ) {
    const now = new Date();
    const isActive = !record.revoked_at && record.expires_at > now;
    const token =
      includeSecretToken && isActive
        ? signPublicLinkToken({
            type: 'RECEIPT',
            tokenId: record.token_id,
            expiresAt: record.expires_at,
          })
        : undefined;
    const url = token ? `${resolvePublicWebBaseUrl()}/r/${token}` : undefined;
    const qrSvg = url ? generateQrSvg(url, { size: 120, margin: 2 }) : undefined;

    return {
      id: record.id,
      saleId: record.sale_id,
      isActive,
      expiresAt: record.expires_at,
      revokedAt: record.revoked_at,
      lastAccessedAt: record.last_accessed_at,
      createdAt: record.created_at,
      ...(token ? { token } : {}),
      ...(url ? { url } : {}),
      ...(qrSvg ? { qrSvg } : {}),
    };
  }

  async createDigitalReceiptLink(
    tenantId: string,
    userId: string,
    saleId: string,
    dto: CreatePublicLinkInput,
  ) {
    await this.getSaleById(tenantId, saleId);

    const expiresAt = new Date(Date.now() + dto.expiresInDays * 24 * 60 * 60 * 1000);
    const tokenId = generatePublicTokenId();

    const record = await this.prisma.digitalReceiptToken.create({
      data: {
        tenant_id: tenantId,
        sale_id: saleId,
        token_id: tokenId,
        expires_at: expiresAt,
        created_by: userId,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'DIGITAL_RECEIPT_LINK_CREATED',
        entity_type: 'DigitalReceiptToken',
        entity_id: record.id,
        new_values: { saleId, expiresAt: expiresAt.toISOString() },
      },
    });

    return this.buildDigitalReceiptResponse(record, true);
  }

  async listDigitalReceiptLinks(tenantId: string, saleId: string) {
    await this.getSaleById(tenantId, saleId);

    const rows = await this.prisma.digitalReceiptToken.findMany({
      where: { tenant_id: tenantId, sale_id: saleId },
      orderBy: { created_at: 'desc' },
      take: 25,
    });

    return rows.map((row) => this.buildDigitalReceiptResponse(row, false));
  }

  async revokeDigitalReceiptLink(
    tenantId: string,
    userId: string,
    saleId: string,
    linkId: string,
  ) {
    const existing = await this.prisma.digitalReceiptToken.findFirst({
      where: { id: linkId, sale_id: saleId, tenant_id: tenantId },
    });

    if (!existing) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Digital receipt link not found',
      });
    }

    if (existing.revoked_at) {
      return { revoked: true, id: existing.id, revokedAt: existing.revoked_at };
    }

    const updated = await this.prisma.digitalReceiptToken.update({
      where: { id: existing.id },
      data: {
        revoked_at: new Date(),
        revoked_by: userId,
      },
    });

    await this.prisma.auditLog.create({
      data: {
        tenant_id: tenantId,
        user_id: userId,
        action: 'DIGITAL_RECEIPT_LINK_REVOKED',
        entity_type: 'DigitalReceiptToken',
        entity_id: updated.id,
        new_values: { saleId },
      },
    });

    return { revoked: true, id: updated.id, revokedAt: updated.revoked_at };
  }

  async getOrCreateActiveDigitalReceiptForSale(
    tenantId: string,
    saleId: string,
    userId?: string,
    expiresInDays = 30,
  ): Promise<{ id: string; token: string; url: string; qrSvg: string; expiresAt: Date }> {
    const minValidUntil = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const existing = await this.prisma.digitalReceiptToken.findFirst({
      where: {
        tenant_id: tenantId,
        sale_id: saleId,
        revoked_at: null,
        expires_at: { gt: minValidUntil },
      },
      orderBy: { created_at: 'desc' },
    });

    const record =
      existing ??
      (await this.prisma.digitalReceiptToken.create({
        data: {
          tenant_id: tenantId,
          sale_id: saleId,
          token_id: generatePublicTokenId(),
          expires_at: new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000),
          created_by: userId ?? null,
        },
      }));

    const token = signPublicLinkToken({
      type: 'RECEIPT',
      tokenId: record.token_id,
      expiresAt: record.expires_at,
    });
    const url = `${resolvePublicWebBaseUrl()}/r/${token}`;
    const qrSvg = generateQrSvg(url, { size: 120, margin: 2 });

    return {
      id: record.id,
      token,
      url,
      qrSvg,
      expiresAt: record.expires_at,
    };
  }

  async resolvePublicDigitalReceiptRecord(token: string) {
    const verified = verifyPublicLinkToken(token, 'RECEIPT');
    if (!verified) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Digital receipt link is invalid or expired',
      });
    }

    const record = await this.prisma.digitalReceiptToken.findUnique({
      where: { token_id: verified.tokenId },
      include: {
        tenant: { select: { id: true, name: true, slug: true, currency: true, status: true } },
        sale: {
          include: {
            branch: { select: { id: true, name: true, code: true, address: true, phone: true } },
            customer: { select: { id: true, name: true, phone: true } },
            cashier: { select: { id: true, name: true } },
            items: {
              select: {
                id: true,
                product_name: true,
                sku: true,
                quantity: true,
                unit_price_paisa: true,
                discount_paisa: true,
                vat_rate_percent: true,
                vat_paisa: true,
                total_paisa: true,
                serial_numbers: true,
              },
              orderBy: { created_at: 'asc' },
            },
            payments: {
              select: {
                method: true,
                amount_paisa: true,
                reference_number: true,
              },
              orderBy: { created_at: 'asc' },
            },
            feedback: {
              select: {
                id: true,
                rating: true,
                comment: true,
                created_at: true,
              },
            },
          },
        },
      },
    });

    if (
      !record ||
      record.revoked_at !== null ||
      record.expires_at <= new Date() ||
      record.tenant.status !== 'ACTIVE'
    ) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Digital receipt link is invalid, expired, or revoked',
      });
    }

    await this.prisma.digitalReceiptToken.update({
      where: { id: record.id },
      data: { last_accessed_at: new Date() },
    });

    return record;
  }

  async getPublicDigitalReceipt(token: string) {
    const record = await this.resolvePublicDigitalReceiptRecord(token);
    const { sale, tenant } = record;

    return {
      shop: {
        name: tenant.name,
        slug: tenant.slug,
        currency: tenant.currency,
      },
      branch: {
        name: sale.branch.name,
        code: sale.branch.code,
        address: sale.branch.address,
        phone: sale.branch.phone,
      },
      invoice: {
        invoiceNumber: sale.invoice_number,
        status: sale.status,
        createdAt: sale.created_at,
        cashierName: sale.cashier.name,
        customerName: sale.customer?.name ?? 'Walk-in Customer',
        maskedCustomerPhone: sale.customer?.phone ? maskPhoneNumber(sale.customer.phone) : null,
        subtotalPaisa: Number(sale.subtotal_paisa),
        discountPaisa: Number(sale.discount_paisa),
        vatPaisa: Number(sale.vat_paisa),
        deliveryChargePaisa: Number(sale.delivery_charge_paisa),
        totalPaisa: Number(sale.total_paisa),
        paidPaisa: Number(sale.paid_paisa),
        duePaisa: Number(sale.due_paisa),
        changePaisa: Number(sale.change_paisa),
        notes: sale.notes,
        items: sale.items.map((item) => ({
          productName: item.product_name,
          sku: item.sku,
          quantity: Number(item.quantity),
          unitPricePaisa: Number(item.unit_price_paisa),
          discountPaisa: Number(item.discount_paisa),
          vatRatePercent: Number(item.vat_rate_percent),
          vatPaisa: Number(item.vat_paisa),
          totalPaisa: Number(item.total_paisa),
          serialNumbers: Array.isArray(item.serial_numbers)
            ? item.serial_numbers.map((s) => String(s))
            : [],
        })),
        payments: sale.payments.map((p) => ({
          method: p.method,
          amountPaisa: Number(p.amount_paisa),
          referenceNumber: p.reference_number,
        })),
      },
      link: {
        expiresAt: record.expires_at,
      },
      feedback: sale.feedback
        ? {
            id: sale.feedback.id,
            rating: sale.feedback.rating,
            comment: sale.feedback.comment,
            createdAt: sale.feedback.created_at,
          }
        : null,
    };
  }

  async submitReceiptFeedback(token: string, dto: SubmitReceiptFeedbackInput) {
    const record = await this.resolvePublicDigitalReceiptRecord(token);
    const { sale, tenant } = record;

    if (sale.status === SaleStatus.VOIDED) {
      throw new BadRequestException({
        code: ApiErrorCode.INVOICE_ALREADY_VOIDED,
        message: 'Cannot submit feedback for a voided invoice',
      });
    }

    if (sale.feedback) {
      throw new ConflictException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Feedback has already been submitted for this invoice',
      });
    }

    const feedback = await this.prisma.customerFeedback.create({
      data: {
        tenant_id: tenant.id,
        branch_id: sale.branch.id,
        sale_id: sale.id,
        customer_id: sale.customer?.id ?? null,
        cashier_id: sale.cashier.id,
        rating: dto.rating,
        comment: dto.comment ?? null,
        channel: 'DIGITAL_RECEIPT',
      },
    });

    return {
      id: feedback.id,
      rating: feedback.rating,
      comment: feedback.comment,
      createdAt: feedback.created_at,
    };
  }

  async sendDigitalReceiptMessage(
    tenantId: string,
    userId: string,
    saleId: string,
    dto: SendReceiptMessageInput,
  ) {
    if (!this.notificationsService) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Notifications service is not available',
      });
    }

    const sale = await this.getSaleById(tenantId, saleId);
    const recipientPhone = dto.recipientPhone?.trim() || sale.customer?.phone?.trim() || '';
    if (!recipientPhone) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Customer phone number is required to send digital receipt',
      });
    }

    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, currency: true },
    });

    const link = await this.getOrCreateActiveDigitalReceiptForSale(
      tenantId,
      saleId,
      userId,
      dto.expiresInDays,
    );

    const curr = tenant?.currency === 'BDT' ? '৳' : `${tenant?.currency ?? 'BDT'} `;
    const totalText = formatPaisa(Number(sale.total_paisa), { currencySymbol: curr });
    const message = `Thank you for shopping at ${tenant?.name ?? 'DokanDesk'}! Invoice ${sale.invoice_number} (${totalText}). View digital receipt: ${link.url}`;

    const dispatch = await this.notificationsService.sendCustomerMessage({
      tenantId,
      channel: dto.channel,
      type: MessagingPurpose.RECEIPT,
      purpose: MessagingPurpose.RECEIPT,
      recipientPhone,
      customerId: sale.customer_id,
      message,
      metadata: {
        saleId: sale.id,
        invoiceNumber: sale.invoice_number,
        receiptLinkId: link.id,
      },
    });

    return {
      ...dispatch,
      receiptUrl: link.url,
    };
  }
}
