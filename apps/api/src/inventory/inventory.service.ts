import {
  Injectable,
  Inject,
  Optional,
  NotFoundException,
  BadRequestException,
  ConflictException,
  OnModuleInit,
} from '@nestjs/common';
import {
  StockMovementType,
  SerialNumberStatus,
  SerialHistoryEventType,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../common/prisma/prisma.service.js';
import { WebhooksService } from '../integrations/webhooks.service.js';
import { ApprovalsCoreService } from '../approvals/approvals-core.service.js';
import {
  ApiErrorCode,
  ApprovalActionType,
  WebhookEvent,
  calculateWeightedAverageCost,
  computeWarrantyEndDate,
  normalizeSerialNumber,
} from '@dokandesk/shared';
import type { MovementQueryInput } from './dto/stock-movement.dto.js';
import type { StockLevelQueryInput } from './dto/stock-level.dto.js';
import type {
  RecordOpeningStockDto,
  RecordAdjustmentDto,
  RecordDamageDto,
  CreateTransferDto,
  TransferQueryInput,
} from './dto/stock-operations.dto.js';
import type {
  AvailableSerialsQueryInput,
  IntakeSerialsDto,
  SerialQueryInput,
} from './dto/serials.dto.js';

export interface RecordMovementParams {
  tenantId: string;
  branchId: string;
  productId: string;
  type: StockMovementType;
  quantity: number;
  unitCostPaisa?: number | bigint;
  referenceType?: string;
  referenceId?: string;
  notes?: string;
  userId?: string;
}

@Injectable()
export class InventoryService implements OnModuleInit {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Optional() @Inject(WebhooksService) private readonly webhooksService?: WebhooksService,
    @Optional() @Inject(ApprovalsCoreService) private readonly approvalsCore?: ApprovalsCoreService,
  ) {}

  async onModuleInit(): Promise<void> {
    // Ensure append-only DB trigger on stock_movements
    try {
      await this.prisma.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION prevent_stock_movement_mutation()
        RETURNS TRIGGER AS $$
        BEGIN
          RAISE EXCEPTION 'stock_movements is append-only: updates and deletes are forbidden';
        END;
        $$ LANGUAGE plpgsql;
      `);
      await this.prisma.$executeRawUnsafe(`
        DROP TRIGGER IF EXISTS trg_stock_movements_append_only ON stock_movements;
      `);
      await this.prisma.$executeRawUnsafe(`
        CREATE TRIGGER trg_stock_movements_append_only
        BEFORE UPDATE OR DELETE ON stock_movements
        FOR EACH ROW
        EXECUTE FUNCTION prevent_stock_movement_mutation();
      `);

      // Ensure append-only DB trigger on serial_history
      await this.prisma.$executeRawUnsafe(`
        CREATE OR REPLACE FUNCTION prevent_serial_history_mutation()
        RETURNS TRIGGER AS $$
        BEGIN
          RAISE EXCEPTION 'serial_history is append-only: updates and deletes are forbidden';
        END;
        $$ LANGUAGE plpgsql;
      `);
      await this.prisma.$executeRawUnsafe(`
        DROP TRIGGER IF EXISTS trg_serial_history_append_only ON serial_history;
      `);
      await this.prisma.$executeRawUnsafe(`
        CREATE TRIGGER trg_serial_history_append_only
        BEFORE UPDATE OR DELETE ON serial_history
        FOR EACH ROW
        EXECUTE FUNCTION prevent_serial_history_mutation();
      `);
    } catch {
      // Non-blocking for environments that manage DB externally
    }
  }

  /**
   * Internal transaction-bound stock movement recorder.
   * Atomically locks stock_level row FOR UPDATE, enforces negative stock invariant,
   * creates append-only movement, and updates stock level.
   */
  async recordMovementInternal(tx: Prisma.TransactionClient, params: RecordMovementParams) {
    const {
      tenantId,
      branchId,
      productId,
      type,
      quantity,
      unitCostPaisa = 0,
      referenceType,
      referenceId,
      notes,
      userId,
    } = params;

    // 1. Verify tenant & settings
    const tenant = await tx.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true, allow_negative_stock: true },
    });

    if (!tenant) {
      throw new NotFoundException({
        code: ApiErrorCode.TENANT_NOT_FOUND,
        message: 'Tenant not found',
      });
    }

    // 2. Verify product & branch belong to tenant
    const product = await tx.product.findFirst({
      where: { id: productId, tenant_id: tenantId },
      select: {
        id: true,
        name: true,
        sku: true,
        reorder_level: true,
        cost_price: true,
        selling_price: true,
        is_serial_tracked: true,
      },
    });

    if (!product) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Product not found for this tenant',
      });
    }

    const branch = await tx.branch.findFirst({
      where: { id: branchId, tenant_id: tenantId },
      select: { id: true },
    });

    if (!branch) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Branch not found for this tenant',
      });
    }

    // 3. Atomically ensure stock_level row exists and lock it for update
    await tx.$executeRaw`
      INSERT INTO stock_levels (id, tenant_id, branch_id, product_id, current_quantity, reserved_quantity, reorder_point, updated_at)
      VALUES (gen_random_uuid(), ${tenantId}::uuid, ${branchId}::uuid, ${productId}::uuid, 0, 0, ${product.reorder_level}, NOW())
      ON CONFLICT (tenant_id, branch_id, product_id) DO NOTHING
    `;

    const [stockLevelRow] = await tx.$queryRaw<
      Array<{
        id: string;
        current_quantity: string;
        reserved_quantity: string;
        reorder_point: string;
      }>
    >`
      SELECT id, current_quantity, reserved_quantity, reorder_point
      FROM stock_levels
      WHERE tenant_id = ${tenantId}::uuid AND branch_id = ${branchId}::uuid AND product_id = ${productId}::uuid
      FOR UPDATE
    `;

    const currentQty = Number(stockLevelRow.current_quantity);
    const newQty = currentQty + quantity;

    // 4. Invariant check: negative stock rule
    if (!tenant.allow_negative_stock && newQty < 0) {
      throw new BadRequestException({
        code: ApiErrorCode.NEGATIVE_STOCK_NOT_ALLOWED,
        message: `Operation rejected: negative stock is not allowed. Available: ${currentQty}, Requested change: ${quantity}, Resulting: ${newQty}`,
      });
    }

    // 5. Append stock movement
    const movement = await tx.stockMovement.create({
      data: {
        tenant_id: tenantId,
        branch_id: branchId,
        product_id: productId,
        type,
        quantity: new Prisma.Decimal(quantity),
        unit_cost_paisa: BigInt(unitCostPaisa),
        reference_type: referenceType,
        reference_id: referenceId,
        notes,
        created_by: userId,
      },
    });

    // 6. Update cached stock level
    const updatedStockLevel = await tx.stockLevel.update({
      where: { id: stockLevelRow.id },
      data: {
        current_quantity: new Prisma.Decimal(newQty),
      },
    });

    return {
      movement,
      stockLevel: updatedStockLevel,
      currentQty,
      newQty,
      product,
    };
  }

  async emitLowStockIfTriggered(input: {
    tenantId: string;
    branchId: string;
    productId: string;
    productName: string;
    sku: string;
    previousQuantity: number;
    currentQuantity: number;
    reorderPoint: number;
    quantityDelta: number;
    movementType: string;
  }): Promise<void> {
    if (
      !this.webhooksService ||
      input.quantityDelta >= 0 ||
      input.reorderPoint <= 0 ||
      input.currentQuantity > input.reorderPoint
    ) {
      return;
    }

    await this.webhooksService
      .emitEvent(input.tenantId, WebhookEvent.STOCK_LOW, {
        branchId: input.branchId,
        productId: input.productId,
        productName: input.productName,
        sku: input.sku,
        previousQuantity: input.previousQuantity,
        currentQuantity: input.currentQuantity,
        reorderPoint: input.reorderPoint,
        movementType: input.movementType,
      })
      .catch(() => undefined);
  }

  /**
   * Atomically records an append-only stock movement and updates the cached stock level.
   */
  async recordMovement(params: RecordMovementParams) {
    const out = await this.prisma.$transaction(async (tx) => {
      const result = await this.recordMovementInternal(tx, params);
      return result;
    });

    await this.emitLowStockIfTriggered({
      tenantId: params.tenantId,
      branchId: params.branchId,
      productId: params.productId,
      productName: out.product.name,
      sku: out.product.sku,
      previousQuantity: out.currentQty,
      currentQuantity: out.newQty,
      reorderPoint: Number(out.stockLevel.reorder_point),
      quantityDelta: params.quantity,
      movementType: params.type,
    });

    return {
      movement: out.movement,
      stockLevel: out.stockLevel,
    };
  }

  /**
   * Records opening stock, initializes stock level, and recalculates weighted average cost.
   */
  async recordOpeningStock(tenantId: string, userId: string, dto: RecordOpeningStockDto) {
    return await this.prisma.$transaction(async (tx) => {
      const result = await this.recordMovementInternal(tx, {
        tenantId,
        branchId: dto.branchId,
        productId: dto.productId,
        type: StockMovementType.OPENING,
        quantity: dto.quantity,
        unitCostPaisa: dto.unitCostPaisa,
        notes: dto.notes ?? 'Initial opening stock',
        userId,
      });

      if (result.product.is_serial_tracked) {
        const normalized = this.validateAndNormalizeSerialList(
          dto.serialNumbers ?? [],
          dto.quantity,
          'opening stock',
        );
        await this.receiveSerialsInternal(tx, {
          tenantId,
          branchId: dto.branchId,
          productId: dto.productId,
          serialNumbers: normalized,
          unitCostPaisa: dto.unitCostPaisa,
          eventType: SerialHistoryEventType.OPENING_STOCK,
          referenceType: 'OPENING_STOCK',
          referenceId: result.movement.id,
          notes: dto.notes ?? 'Initial opening stock',
          userId,
        });
      } else if (dto.serialNumbers && dto.serialNumbers.length > 0) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Serial numbers provided for a product that is not serial-tracked',
        });
      }

      // Recalculate weighted-average cost
      const newCostPaisa = calculateWeightedAverageCost({
        currentQty: result.currentQty,
        currentCostPaisa: Number(result.product.cost_price),
        incomingQty: dto.quantity,
        incomingCostPaisa: dto.unitCostPaisa,
      });

      if (BigInt(newCostPaisa) !== result.product.cost_price) {
        await tx.product.update({
          where: { id: dto.productId },
          data: { cost_price: BigInt(newCostPaisa) },
        });

        await tx.priceHistory.create({
          data: {
            tenant_id: tenantId,
            product_id: dto.productId,
            old_cost_price: result.product.cost_price,
            new_cost_price: BigInt(newCostPaisa),
            old_selling_price: result.product.selling_price,
            new_selling_price: result.product.selling_price,
            change_reason: 'Opening stock weighted average cost update',
            changed_by: userId,
          },
        });
      }

      return {
        movement: result.movement,
        stockLevel: result.stockLevel,
        updatedCostPricePaisa: newCostPaisa,
      };
    });
  }

  /**
   * Executes a stock adjustment inside an existing transaction (used both directly and on approval).
   */
  async executeApprovedAdjustmentInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    requestedBy: string,
    approvedBy: string,
    dto: RecordAdjustmentDto,
  ) {
    const adjustment = await tx.stockAdjustment.create({
      data: {
        tenant_id: tenantId,
        branch_id: dto.branchId,
        product_id: dto.productId,
        reason: dto.reason,
        quantity_delta: new Prisma.Decimal(dto.quantityDelta),
        status: 'APPROVED',
        approved_by: approvedBy,
        created_by: requestedBy,
        notes: dto.notes,
      },
    });

    const result = await this.recordMovementInternal(tx, {
      tenantId,
      branchId: dto.branchId,
      productId: dto.productId,
      type: StockMovementType.ADJUSTMENT,
      quantity: dto.quantityDelta,
      referenceType: 'stock_adjustment',
      referenceId: adjustment.id,
      notes: dto.notes ? `${dto.reason}: ${dto.notes}` : dto.reason,
      userId: approvedBy,
    });

    return {
      adjustment,
      result,
    };
  }

  /**
   * Records a manual stock adjustment with approval and reason tracking.
   */
  async recordAdjustment(tenantId: string, userId: string, dto: RecordAdjustmentDto) {
    if (this.approvalsCore) {
      const rule = await this.approvalsCore.findMatchingRule(
        tenantId,
        ApprovalActionType.STOCK_ADJUSTMENT,
        Math.abs(dto.quantityDelta),
      );

      if (rule) {
        const [branch, product, stockLevel] = await Promise.all([
          this.prisma.branch.findFirst({ where: { id: dto.branchId, tenant_id: tenantId } }),
          this.prisma.product.findFirst({ where: { id: dto.productId, tenant_id: tenantId } }),
          this.prisma.stockLevel.findFirst({
            where: { tenant_id: tenantId, branch_id: dto.branchId, product_id: dto.productId },
          }),
        ]);
        if (!branch) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: 'Branch not found for this tenant',
          });
        }
        if (!product) {
          throw new NotFoundException({
            code: ApiErrorCode.NOT_FOUND,
            message: 'Product not found for this tenant',
          });
        }

        const approvalRequest = await this.approvalsCore.createPendingRequest({
          tenantId,
          rule,
          branchId: dto.branchId,
          actionType: ApprovalActionType.STOCK_ADJUSTMENT,
          entityType: 'Product',
          entityId: dto.productId,
          title: `Stock adjustment ${dto.quantityDelta > 0 ? '+' : ''}${dto.quantityDelta} for ${product.name} (${branch.code})`,
          reason: dto.notes ? `${dto.reason}: ${dto.notes}` : dto.reason,
          metricValue: Math.abs(dto.quantityDelta),
          payload: { dto },
          beforeSnapshot: {
            productName: product.name,
            sku: product.sku,
            branchCode: branch.code,
            currentQuantity: Number(stockLevel?.current_quantity ?? 0),
          },
          requestedBy: userId,
        });

        return {
          requiresApproval: true,
          status: 'PENDING_APPROVAL',
          approvalRequest,
        };
      }
    }

    const out = await this.prisma.$transaction((tx) =>
      this.executeApprovedAdjustmentInTx(tx, tenantId, userId, userId, dto),
    );

    await this.emitLowStockIfTriggered({
      tenantId,
      branchId: dto.branchId,
      productId: dto.productId,
      productName: out.result.product.name,
      sku: out.result.product.sku,
      previousQuantity: out.result.currentQty,
      currentQuantity: out.result.newQty,
      reorderPoint: Number(out.result.stockLevel.reorder_point),
      quantityDelta: dto.quantityDelta,
      movementType: StockMovementType.ADJUSTMENT,
    });

    return {
      adjustment: out.adjustment,
      movement: out.result.movement,
      stockLevel: out.result.stockLevel,
    };
  }

  /**
   * Records damaged or spoiled goods.
   */
  async recordDamage(tenantId: string, userId: string, dto: RecordDamageDto) {
    const result = await this.prisma.$transaction(async (tx) => {
      const move = await this.recordMovementInternal(tx, {
        tenantId,
        branchId: dto.branchId,
        productId: dto.productId,
        type: StockMovementType.DAMAGE,
        quantity: -dto.quantity,
        notes: dto.notes ? `${dto.reason}: ${dto.notes}` : dto.reason,
        userId,
      });

      if (move.product.is_serial_tracked) {
        const normalized = this.validateAndNormalizeSerialList(
          dto.serialNumbers ?? [],
          dto.quantity,
          'damage write-off',
        );
        const lockedSerials = await this.lockAndValidateInStockSerials(tx, {
          tenantId,
          branchId: dto.branchId,
          productId: dto.productId,
          serialNumbers: normalized,
        });
        for (const serial of lockedSerials) {
          await tx.productSerial.update({
            where: { id: serial.id },
            data: { status: SerialNumberStatus.DAMAGED },
          });
          await tx.serialHistory.create({
            data: {
              tenant_id: tenantId,
              serial_id: serial.id,
              product_id: dto.productId,
              branch_id: dto.branchId,
              event_type: SerialHistoryEventType.DAMAGED,
              reference_type: 'STOCK_DAMAGE',
              reference_id: move.movement.id,
              notes: dto.notes ? `${dto.reason}: ${dto.notes}` : dto.reason,
              created_by: userId,
            },
          });
        }
      }

      return move;
    });

    await this.emitLowStockIfTriggered({
      tenantId,
      branchId: dto.branchId,
      productId: dto.productId,
      productName: result.product.name,
      sku: result.product.sku,
      previousQuantity: result.currentQty,
      currentQuantity: result.newQty,
      reorderPoint: Number(result.stockLevel.reorder_point),
      quantityDelta: -dto.quantity,
      movementType: StockMovementType.DAMAGE,
    });

    return {
      movement: result.movement,
      stockLevel: result.stockLevel,
    };
  }

  /**
   * Creates and dispatches a stock transfer from one branch to another.
   */
  async createTransfer(tenantId: string, userId: string, dto: CreateTransferDto) {
    const out = await this.prisma.$transaction(async (tx) => {
      const productIds = [...new Set(dto.items.map((i) => i.productId))];
      const products = await tx.product.findMany({
        where: { id: { in: productIds }, tenant_id: tenantId },
        select: { id: true, name: true, is_serial_tracked: true },
      });
      const productMap = new Map(products.map((p) => [p.id, p]));

      const normalizedItems = new Map<number, string[]>();
      for (let i = 0; i < dto.items.length; i++) {
        const item = dto.items[i];
        const prod = productMap.get(item.productId);
        if (prod?.is_serial_tracked) {
          const normalized = this.validateAndNormalizeSerialList(
            item.serialNumbers ?? [],
            item.quantity,
            `stock transfer for ${prod.name}`,
          );
          await this.lockAndValidateInStockSerials(tx, {
            tenantId,
            branchId: dto.fromBranchId,
            productId: item.productId,
            serialNumbers: normalized,
          });
          normalizedItems.set(i, normalized);
        }
      }

      const transfer = await tx.stockTransfer.create({
        data: {
          tenant_id: tenantId,
          from_branch_id: dto.fromBranchId,
          to_branch_id: dto.toBranchId,
          status: 'DISPATCHED',
          notes: dto.notes,
          created_by: userId,
          items: {
            create: dto.items.map((item, idx) => ({
              tenant_id: tenantId,
              product_id: item.productId,
              quantity: new Prisma.Decimal(item.quantity),
              ...(normalizedItems.has(idx)
                ? { serial_numbers: normalizedItems.get(idx) as Prisma.InputJsonValue }
                : {}),
            })),
          },
        },
        include: {
          items: {
            include: {
              product: { select: { id: true, name: true, sku: true } },
            },
          },
          from_branch: { select: { id: true, name: true, code: true } },
          to_branch: { select: { id: true, name: true, code: true } },
        },
      });

      // Deduct stock at source branch
      const lowStockCandidates: Array<{
        productId: string;
        productName: string;
        sku: string;
        previousQuantity: number;
        currentQuantity: number;
        reorderPoint: number;
        quantityDelta: number;
      }> = [];
      for (const item of dto.items) {
        const move = await this.recordMovementInternal(tx, {
          tenantId,
          branchId: dto.fromBranchId,
          productId: item.productId,
          type: StockMovementType.TRANSFER_OUT,
          quantity: -item.quantity,
          referenceType: 'stock_transfer',
          referenceId: transfer.id,
          notes: `Transfer out to branch ${dto.toBranchId}`,
          userId,
        });
        lowStockCandidates.push({
          productId: item.productId,
          productName: move.product.name,
          sku: move.product.sku,
          previousQuantity: move.currentQty,
          currentQuantity: move.newQty,
          reorderPoint: Number(move.stockLevel.reorder_point),
          quantityDelta: -item.quantity,
        });
      }

      return { transfer, lowStockCandidates };
    });

    for (const candidate of out.lowStockCandidates) {
      await this.emitLowStockIfTriggered({
        tenantId,
        branchId: dto.fromBranchId,
        ...candidate,
        movementType: StockMovementType.TRANSFER_OUT,
      });
    }

    return out.transfer;
  }

  /**
   * Receives a dispatched stock transfer into the destination branch.
   */
  async receiveTransfer(tenantId: string, userId: string, transferId: string) {
    return await this.prisma.$transaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { id: transferId, tenant_id: tenantId },
        include: { items: true },
      });

      if (!transfer) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Transfer not found',
        });
      }

      if (transfer.status !== 'DISPATCHED') {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Transfer cannot be received because it is currently ${transfer.status}`,
        });
      }

      // Add stock at destination branch and move serials if tracked
      for (const item of transfer.items) {
        await this.recordMovementInternal(tx, {
          tenantId,
          branchId: transfer.to_branch_id,
          productId: item.product_id,
          type: StockMovementType.TRANSFER_IN,
          quantity: Number(item.quantity),
          referenceType: 'stock_transfer',
          referenceId: transfer.id,
          notes: `Transfer in from branch ${transfer.from_branch_id}`,
          userId,
        });

        if (Array.isArray(item.serial_numbers) && item.serial_numbers.length > 0) {
          const serialList = item.serial_numbers.map((s) => normalizeSerialNumber(String(s)));
          const lockedSerials = await this.lockAndValidateInStockSerials(tx, {
            tenantId,
            branchId: transfer.from_branch_id,
            productId: item.product_id,
            serialNumbers: serialList,
          });
          for (const serial of lockedSerials) {
            await tx.productSerial.update({
              where: { id: serial.id },
              data: { branch_id: transfer.to_branch_id },
            });
            await tx.serialHistory.create({
              data: {
                tenant_id: tenantId,
                serial_id: serial.id,
                product_id: item.product_id,
                branch_id: transfer.to_branch_id,
                event_type: SerialHistoryEventType.TRANSFERRED,
                reference_type: 'STOCK_TRANSFER',
                reference_id: transfer.id,
                notes: `Transferred from branch ${transfer.from_branch_id} to ${transfer.to_branch_id}`,
                created_by: userId,
              },
            });
          }
        }
      }

      return await tx.stockTransfer.update({
        where: { id: transferId },
        data: {
          status: 'RECEIVED',
        },
        include: {
          items: {
            include: {
              product: { select: { id: true, name: true, sku: true } },
            },
          },
          from_branch: { select: { id: true, name: true, code: true } },
          to_branch: { select: { id: true, name: true, code: true } },
        },
      });
    });
  }

  /**
   * Lists stock transfers with pagination.
   */
  async listTransfers(tenantId: string, query: TransferQueryInput) {
    const { branchId, status, page = 1, limit = 20 } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.StockTransferWhereInput = {
      tenant_id: tenantId,
      ...(status ? { status } : {}),
      ...(branchId
        ? {
            OR: [{ from_branch_id: branchId }, { to_branch_id: branchId }],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.stockTransfer.count({ where }),
      this.prisma.stockTransfer.findMany({
        where,
        skip,
        take: limit,
        orderBy: { created_at: 'desc' },
        include: {
          items: {
            include: {
              product: { select: { id: true, name: true, sku: true } },
            },
          },
          from_branch: { select: { id: true, name: true, code: true } },
          to_branch: { select: { id: true, name: true, code: true } },
        },
      }),
    ]);

    return {
      items,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Lists adjustments with pagination.
   */
  async listAdjustments(
    tenantId: string,
    query: { branchId?: string; productId?: string; page?: number; limit?: number },
  ) {
    const { branchId, productId, page = 1, limit = 20 } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.StockAdjustmentWhereInput = {
      tenant_id: tenantId,
      ...(branchId ? { branch_id: branchId } : {}),
      ...(productId ? { product_id: productId } : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.stockAdjustment.count({ where }),
      this.prisma.stockAdjustment.findMany({
        where,
        skip,
        take: limit,
        orderBy: { created_at: 'desc' },
        include: {
          product: { select: { id: true, name: true, sku: true } },
          branch: { select: { id: true, name: true, code: true } },
        },
      }),
    ]);

    return {
      items,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Returns list of low-stock alerts across branches.
   */
  async getLowStockAlerts(tenantId: string, branchId?: string) {
    return this.getStockLevels(tenantId, {
      branchId,
      lowStockOnly: true,
      page: 1,
      limit: 100,
    });
  }

  /**
   * Lists stock levels by tenant with branch, product, and low-stock filters.
   */
  async getStockLevels(tenantId: string, query: StockLevelQueryInput) {
    const { branchId, productId, lowStockOnly, page = 1, limit = 20 } = query;
    const skip = (page - 1) * limit;

    if (lowStockOnly) {
      // Use raw query for column comparison (current_quantity <= reorder_point)
      const countResult = await this.prisma.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(*)::bigint as count
        FROM stock_levels
        WHERE tenant_id = ${tenantId}::uuid
          ${branchId ? Prisma.sql`AND branch_id = ${branchId}::uuid` : Prisma.empty}
          ${productId ? Prisma.sql`AND product_id = ${productId}::uuid` : Prisma.empty}
          AND current_quantity <= reorder_point
      `;
      const total = Number(countResult[0]?.count ?? 0);

      const items = await this.prisma.$queryRaw<
        Array<{
          id: string;
          tenant_id: string;
          branch_id: string;
          product_id: string;
          current_quantity: string;
          reserved_quantity: string;
          reorder_point: string;
          updated_at: Date;
          product_name: string;
          product_sku: string;
          branch_name: string;
        }>
      >`
        SELECT sl.id, sl.tenant_id, sl.branch_id, sl.product_id,
               sl.current_quantity, sl.reserved_quantity, sl.reorder_point, sl.updated_at,
               p.name as product_name, p.sku as product_sku,
               b.name as branch_name
        FROM stock_levels sl
        JOIN products p ON sl.product_id = p.id
        JOIN branches b ON sl.branch_id = b.id
        WHERE sl.tenant_id = ${tenantId}::uuid
          ${branchId ? Prisma.sql`AND sl.branch_id = ${branchId}::uuid` : Prisma.empty}
          ${productId ? Prisma.sql`AND sl.product_id = ${productId}::uuid` : Prisma.empty}
          AND sl.current_quantity <= sl.reorder_point
        ORDER BY sl.current_quantity ASC
        LIMIT ${limit} OFFSET ${skip}
      `;

      return {
        items: items.map((item) => ({
          ...item,
          current_quantity: Number(item.current_quantity),
          reserved_quantity: Number(item.reserved_quantity),
          reorder_point: Number(item.reorder_point),
          product: { id: item.product_id, name: item.product_name, sku: item.product_sku },
          branch: { id: item.branch_id, name: item.branch_name },
        })),
        meta: {
          total,
          page,
          limit,
          totalPages: Math.ceil(total / limit),
        },
      };
    }

    const where: Prisma.StockLevelWhereInput = {
      tenant_id: tenantId,
      ...(branchId ? { branch_id: branchId } : {}),
      ...(productId ? { product_id: productId } : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.stockLevel.count({ where }),
      this.prisma.stockLevel.findMany({
        where,
        skip,
        take: limit,
        orderBy: { updated_at: 'desc' },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              sku: true,
              barcode: true,
              selling_price: true,
              cost_price: true,
            },
          },
          branch: {
            select: {
              id: true,
              name: true,
              code: true,
            },
          },
        },
      }),
    ]);

    return {
      items,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Retrieves stock level for a single branch and product.
   */
  async getStockLevel(tenantId: string, branchId: string, productId: string) {
    const level = await this.prisma.stockLevel.findUnique({
      where: {
        tenant_id_branch_id_product_id: {
          tenant_id: tenantId,
          branch_id: branchId,
          product_id: productId,
        },
      },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            sku: true,
            reorder_level: true,
            cost_price: true,
            selling_price: true,
          },
        },
        branch: {
          select: {
            id: true,
            name: true,
            code: true,
          },
        },
      },
    });

    if (!level) {
      return {
        tenant_id: tenantId,
        branch_id: branchId,
        product_id: productId,
        current_quantity: 0,
        reserved_quantity: 0,
        reorder_point: 0,
      };
    }

    return level;
  }

  /**
   * Lists stock movements with filters.
   */
  async getMovements(tenantId: string, query: MovementQueryInput) {
    const { branchId, productId, type, fromDate, toDate, page = 1, limit = 20 } = query;
    const skip = (page - 1) * limit;

    const where: Prisma.StockMovementWhereInput = {
      tenant_id: tenantId,
      ...(branchId ? { branch_id: branchId } : {}),
      ...(productId ? { product_id: productId } : {}),
      ...(type ? { type } : {}),
      ...(fromDate || toDate
        ? {
            created_at: {
              ...(fromDate ? { gte: new Date(fromDate) } : {}),
              ...(toDate ? { lte: new Date(toDate) } : {}),
            },
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.stockMovement.count({ where }),
      this.prisma.stockMovement.findMany({
        where,
        skip,
        take: limit,
        orderBy: { created_at: 'desc' },
        include: {
          product: {
            select: { id: true, name: true, sku: true },
          },
          branch: {
            select: { id: true, name: true, code: true },
          },
        },
      }),
    ]);

    return {
      items,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  // ================= SERIAL / IMEI TRACKING (PHASE 25) =================

  validateAndNormalizeSerialList(
    serialNumbers: readonly string[],
    expectedQty: number,
    contextLabel: string,
  ): string[] {
    if (!Number.isInteger(expectedQty) || expectedQty <= 0) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Serial-tracked ${contextLabel} requires a positive whole-number quantity (got ${expectedQty})`,
      });
    }

    const normalized = serialNumbers.map((s) => normalizeSerialNumber(s)).filter(Boolean);
    const unique = new Set(normalized);

    if (unique.size !== normalized.length) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Duplicate serial/IMEI numbers provided for ${contextLabel}`,
      });
    }

    if (normalized.length !== expectedQty) {
      throw new BadRequestException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Expected ${expectedQty} serial/IMEI number(s) for ${contextLabel}, received ${normalized.length}`,
      });
    }

    return normalized;
  }

  async receiveSerialsInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId: string;
      productId: string;
      serialNumbers: readonly string[];
      unitCostPaisa: number | bigint;
      supplierId?: string | null;
      purchaseInvoiceId?: string | null;
      eventType: SerialHistoryEventType;
      referenceType: string;
      referenceId: string;
      notes?: string;
      metadata?: Record<string, unknown>;
      userId?: string;
    },
  ) {
    const normalized = params.serialNumbers.map((s) => normalizeSerialNumber(s));
    if (normalized.length === 0) return [];

    const existing = await tx.productSerial.findMany({
      where: {
        tenant_id: params.tenantId,
        serial_number: { in: normalized },
      },
      select: { serial_number: true },
    });

    if (existing.length > 0) {
      throw new ConflictException({
        code: ApiErrorCode.BAD_REQUEST,
        message: `Serial/IMEI number(s) already registered in this shop: ${existing
          .map((e) => e.serial_number)
          .join(', ')}`,
      });
    }

    const createdSerials = [];
    for (const sn of normalized) {
      const created = await tx.productSerial.create({
        data: {
          tenant_id: params.tenantId,
          product_id: params.productId,
          branch_id: params.branchId,
          serial_number: sn,
          status: SerialNumberStatus.IN_STOCK,
          supplier_id: params.supplierId ?? null,
          purchase_invoice_id: params.purchaseInvoiceId ?? null,
          cost_price_paisa: BigInt(params.unitCostPaisa),
          received_at: new Date(),
          notes: params.notes ?? null,
          created_by: params.userId ?? null,
        },
      });

      await tx.serialHistory.create({
        data: {
          tenant_id: params.tenantId,
          serial_id: created.id,
          product_id: params.productId,
          branch_id: params.branchId,
          event_type: params.eventType,
          reference_type: params.referenceType,
          reference_id: params.referenceId,
          supplier_id: params.supplierId ?? null,
          notes: params.notes ?? null,
          metadata: params.metadata
            ? (params.metadata as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          created_by: params.userId ?? null,
        },
      });

      createdSerials.push(created);
    }

    return createdSerials;
  }

  async lockAndValidateInStockSerials(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId: string;
      productId: string;
      serialNumbers: readonly string[];
    },
  ) {
    const normalized = params.serialNumbers.map((s) => normalizeSerialNumber(s));
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        serial_number: string;
        product_id: string;
        branch_id: string;
        status: SerialNumberStatus;
      }>
    >`
      SELECT id, serial_number, product_id, branch_id, status
      FROM product_serials
      WHERE tenant_id = ${params.tenantId}::uuid
        AND serial_number = ANY(${normalized}::text[])
      ORDER BY id ASC
      FOR UPDATE
    `;

    const rowMap = new Map(rows.map((r) => [r.serial_number, r]));
    for (const sn of normalized) {
      const found = rowMap.get(sn);
      if (!found) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: `Serial/IMEI '${sn}' was not found in inventory`,
        });
      }
      if (found.product_id !== params.productId) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Serial/IMEI '${sn}' belongs to a different product`,
        });
      }
      if (found.branch_id !== params.branchId) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Serial/IMEI '${sn}' is currently in a different branch`,
        });
      }
      if (found.status !== SerialNumberStatus.IN_STOCK) {
        throw new ConflictException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Serial/IMEI '${sn}' is not available in stock (current status: ${found.status})`,
        });
      }
    }

    return normalized.map((sn) => rowMap.get(sn)!);
  }

  async consumeSerialsForSaleInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId: string;
      productId: string;
      serialNumbers: readonly string[];
      saleId: string;
      saleItemId: string;
      customerId: string | null;
      warrantyMonths: number;
      soldAt: Date;
      invoiceNumber: string;
      userId: string;
    },
  ): Promise<string[]> {
    const locked = await this.lockAndValidateInStockSerials(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId,
      productId: params.productId,
      serialNumbers: params.serialNumbers,
    });

    const warrantyMonths = Math.max(0, params.warrantyMonths);
    const warrantyStartAt = warrantyMonths > 0 ? params.soldAt : null;
    const warrantyEndAt =
      warrantyMonths > 0 ? computeWarrantyEndDate(params.soldAt, warrantyMonths) : null;

    for (const row of locked) {
      await tx.productSerial.update({
        where: { id: row.id },
        data: {
          status: SerialNumberStatus.SOLD,
          sale_id: params.saleId,
          sale_item_id: params.saleItemId,
          customer_id: params.customerId,
          sold_at: params.soldAt,
          warranty_months: warrantyMonths,
          warranty_start_at: warrantyStartAt,
          warranty_end_at: warrantyEndAt,
        },
      });

      await tx.serialHistory.create({
        data: {
          tenant_id: params.tenantId,
          serial_id: row.id,
          product_id: params.productId,
          branch_id: params.branchId,
          event_type: SerialHistoryEventType.SOLD,
          reference_type: 'SALE',
          reference_id: params.saleId,
          customer_id: params.customerId,
          notes: `Sold on invoice ${params.invoiceNumber}`,
          metadata: {
            invoiceNumber: params.invoiceNumber,
            warrantyMonths,
            warrantyStartAt: warrantyStartAt?.toISOString() ?? null,
            warrantyEndAt: warrantyEndAt?.toISOString() ?? null,
          } as Prisma.InputJsonValue,
          created_by: params.userId,
        },
      });
    }

    return locked.map((r) => r.serial_number);
  }

  async restoreSerialsOnReturnInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId: string;
      saleId: string;
      saleItemId?: string;
      productId: string;
      requestedSerialNumbers?: readonly string[];
      returnQty: number;
      eventType: SerialHistoryEventType;
      referenceType: string;
      referenceId: string;
      notes: string;
      userId: string;
    },
  ): Promise<string[]> {
    const rows = params.saleItemId
      ? await tx.$queryRaw<
          Array<{
            id: string;
            serial_number: string;
            status: SerialNumberStatus;
            customer_id: string | null;
          }>
        >`
          SELECT id, serial_number, status, customer_id
          FROM product_serials
          WHERE tenant_id = ${params.tenantId}::uuid
            AND sale_item_id = ${params.saleItemId}::uuid
          ORDER BY id ASC
          FOR UPDATE
        `
      : await tx.$queryRaw<
          Array<{
            id: string;
            serial_number: string;
            status: SerialNumberStatus;
            customer_id: string | null;
          }>
        >`
          SELECT id, serial_number, status, customer_id
          FROM product_serials
          WHERE tenant_id = ${params.tenantId}::uuid
            AND sale_id = ${params.saleId}::uuid
            AND product_id = ${params.productId}::uuid
          ORDER BY id ASC
          FOR UPDATE
        `;

    if (params.eventType === SerialHistoryEventType.SALE_VOIDED) {
      const blocked = rows.find(
        (r) => r.status === SerialNumberStatus.IN_CLAIM || r.status === SerialNumberStatus.REPLACED,
      );
      if (blocked) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Cannot void sale because serial '${blocked.serial_number}' has status ${blocked.status}`,
        });
      }
    }

    const soldRows = rows.filter((r) => r.status === SerialNumberStatus.SOLD);
    let targetRows = soldRows;

    if (params.requestedSerialNumbers && params.requestedSerialNumbers.length > 0) {
      const normalizedReq = this.validateAndNormalizeSerialList(
        params.requestedSerialNumbers,
        params.returnQty,
        'sale return',
      );
      const soldBySn = new Map(soldRows.map((r) => [r.serial_number, r]));
      targetRows = normalizedReq.map((sn) => {
        const match = soldBySn.get(sn);
        if (!match) {
          throw new BadRequestException({
            code: ApiErrorCode.BAD_REQUEST,
            message: `Serial/IMEI '${sn}' is not an active sold serial on this sale line`,
          });
        }
        return match;
      });
    } else if (params.saleItemId) {
      if (!Number.isInteger(params.returnQty) || params.returnQty <= 0) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Serial-tracked return quantity must be a positive whole number',
        });
      }
      if (soldRows.length === params.returnQty) {
        targetRows = soldRows;
      } else {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Specify the exact ${params.returnQty} serial/IMEI number(s) being returned`,
        });
      }
    }

    for (const row of targetRows) {
      await tx.productSerial.update({
        where: { id: row.id },
        data: {
          status: SerialNumberStatus.IN_STOCK,
          branch_id: params.branchId,
          sale_id: null,
          sale_item_id: null,
          customer_id: null,
          sold_at: null,
          warranty_months: 0,
          warranty_start_at: null,
          warranty_end_at: null,
        },
      });

      await tx.serialHistory.create({
        data: {
          tenant_id: params.tenantId,
          serial_id: row.id,
          product_id: params.productId,
          branch_id: params.branchId,
          event_type: params.eventType,
          reference_type: params.referenceType,
          reference_id: params.referenceId,
          customer_id: row.customer_id,
          notes: params.notes,
          created_by: params.userId,
        },
      });
    }

    return targetRows.map((r) => r.serial_number);
  }

  async retireSerialsOnPurchaseReturnInternal(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      branchId: string;
      productId: string;
      serialNumbers: readonly string[];
      supplierId: string;
      purchaseReturnId: string;
      returnNumber: string;
      userId: string;
    },
  ) {
    const locked = await this.lockAndValidateInStockSerials(tx, {
      tenantId: params.tenantId,
      branchId: params.branchId,
      productId: params.productId,
      serialNumbers: params.serialNumbers,
    });

    for (const row of locked) {
      await tx.productSerial.update({
        where: { id: row.id },
        data: { status: SerialNumberStatus.RETURNED_TO_SUPPLIER },
      });

      await tx.serialHistory.create({
        data: {
          tenant_id: params.tenantId,
          serial_id: row.id,
          product_id: params.productId,
          branch_id: params.branchId,
          event_type: SerialHistoryEventType.PURCHASE_RETURNED,
          reference_type: 'PURCHASE_RETURN',
          reference_id: params.purchaseReturnId,
          supplier_id: params.supplierId,
          notes: `Returned to supplier via ${params.returnNumber}`,
          created_by: params.userId,
        },
      });
    }
  }

  async intakeSerials(tenantId: string, userId: string, dto: IntakeSerialsDto) {
    return await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: dto.productId, tenant_id: tenantId },
        select: { id: true, name: true, cost_price: true, is_serial_tracked: true },
      });
      if (!product) {
        throw new NotFoundException({
          code: ApiErrorCode.NOT_FOUND,
          message: 'Product not found for this tenant',
        });
      }
      if (!product.is_serial_tracked) {
        throw new BadRequestException({
          code: ApiErrorCode.BAD_REQUEST,
          message: `Product '${product.name}' is not marked as serial-tracked`,
        });
      }

      const normalized = this.validateAndNormalizeSerialList(
        dto.serialNumbers,
        dto.serialNumbers.length,
        'serial intake',
      );
      const unitCostPaisa = dto.unitCostPaisa ?? Number(product.cost_price);

      const movementRes = await this.recordMovementInternal(tx, {
        tenantId,
        branchId: dto.branchId,
        productId: dto.productId,
        type: StockMovementType.ADJUSTMENT,
        quantity: normalized.length,
        unitCostPaisa,
        referenceType: 'SERIAL_INTAKE',
        notes: dto.notes ?? `Manual intake of ${normalized.length} serial(s)`,
        userId,
      });

      const createdSerials = await this.receiveSerialsInternal(tx, {
        tenantId,
        branchId: dto.branchId,
        productId: dto.productId,
        serialNumbers: normalized,
        unitCostPaisa,
        eventType: SerialHistoryEventType.MANUAL_INTAKE,
        referenceType: 'SERIAL_INTAKE',
        referenceId: movementRes.movement.id,
        notes: dto.notes ?? 'Manual serial intake',
        userId,
      });

      return {
        intakeCount: createdSerials.length,
        serials: createdSerials,
        stockLevel: movementRes.stockLevel,
      };
    });
  }

  async listSerials(tenantId: string, query: SerialQueryInput) {
    const where: Prisma.ProductSerialWhereInput = {
      tenant_id: tenantId,
      ...(query.branchId ? { branch_id: query.branchId } : {}),
      ...(query.productId ? { product_id: query.productId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { serial_number: { contains: query.search, mode: 'insensitive' } },
              { product: { name: { contains: query.search, mode: 'insensitive' } } },
              { product: { sku: { contains: query.search, mode: 'insensitive' } } },
              { customer: { phone: { contains: query.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      this.prisma.productSerial.count({ where }),
      this.prisma.productSerial.findMany({
        where,
        include: {
          product: {
            select: { id: true, name: true, sku: true, warranty_months: true },
          },
          branch: { select: { id: true, name: true, code: true } },
          customer: { select: { id: true, name: true, phone: true } },
          supplier: { select: { id: true, name: true } },
          sale: { select: { id: true, invoice_number: true } },
        },
        orderBy: { created_at: 'desc' },
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    return {
      items,
      meta: {
        total,
        page: query.page,
        limit: query.limit,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async listAvailableSerials(tenantId: string, query: AvailableSerialsQueryInput) {
    const where: Prisma.ProductSerialWhereInput = {
      tenant_id: tenantId,
      branch_id: query.branchId,
      product_id: query.productId,
      status: SerialNumberStatus.IN_STOCK,
      ...(query.search
        ? {
            serial_number: {
              contains: normalizeSerialNumber(query.search),
              mode: 'insensitive',
            },
          }
        : {}),
    };

    const items = await this.prisma.productSerial.findMany({
      where,
      select: {
        id: true,
        serial_number: true,
        branch_id: true,
        product_id: true,
        received_at: true,
      },
      orderBy: { received_at: 'asc' },
      take: query.limit,
    });

    return { items };
  }

  async getSerialById(tenantId: string, id: string) {
    const serial = await this.prisma.productSerial.findFirst({
      where: { id, tenant_id: tenantId },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            sku: true,
            warranty_months: true,
            warranty_terms: true,
          },
        },
        branch: { select: { id: true, name: true, code: true } },
        customer: { select: { id: true, name: true, phone: true } },
        supplier: { select: { id: true, name: true } },
        purchase_invoice: { select: { id: true, invoice_number: true, invoice_date: true } },
        sale: { select: { id: true, invoice_number: true, created_at: true } },
        warranty_claims: { orderBy: { created_at: 'desc' } },
        history: {
          include: {
            branch: { select: { id: true, name: true, code: true } },
          },
          orderBy: { created_at: 'asc' },
        },
      },
    });

    if (!serial) {
      throw new NotFoundException({
        code: ApiErrorCode.NOT_FOUND,
        message: 'Serial record not found',
      });
    }

    return serial;
  }
}
