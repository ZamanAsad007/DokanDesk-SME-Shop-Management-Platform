import path from 'node:path';
import dotenv from 'dotenv';
import argon2 from 'argon2';
import {
  AccountTransactionDirection,
  AccountTransactionType,
  CustomerLedgerEntryType,
  ExpenseStatus,
  MoneyAccountType,
  Prisma,
  PrismaClient,
  PurchaseInvoiceStatus,
  SalePaymentMethod,
  SaleStatus,
  StockMovementType,
  SupplierLedgerEntryType,
  UserRole,
} from '@prisma/client';
import { calculateSaleTotals, formatBranchInvoiceNumber } from '@dokandesk/shared';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const DEMO_SHOP_SLUG = 'demo-shop';
const DEMO_SHOP_NAME = 'DokanDemo Superstore';
const DEMO_PASSWORD = process.env.DEMO_USER_PASSWORD || 'DemoPass123!';
const DEMO_MANAGER_PIN = process.env.DEMO_MANAGER_PIN || '4321';

function daysAgo(days: number, hour = 11, minute = 0): Date {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  d.setUTCHours(hour, minute, 0, 0);
  return d;
}

export async function runDemoSeed(prisma: PrismaClient): Promise<{
  skipped: boolean;
  tenantId: string;
  salesCount: number;
  productsCount: number;
  customersCount: number;
}> {
  const existing = await prisma.tenant.findUnique({
    where: { slug: DEMO_SHOP_SLUG },
    select: { id: true },
  });

  if (existing) {
    console.log(`Demo shop '${DEMO_SHOP_SLUG}' already exists (id=${existing.id}). Skipping seed.`);
    return {
      skipped: true,
      tenantId: existing.id,
      salesCount: 0,
      productsCount: 0,
      customersCount: 0,
    };
  }

  const passwordHash = await argon2.hash(DEMO_PASSWORD);
  const pinHash = await argon2.hash(DEMO_MANAGER_PIN);

  const starterPlan = await prisma.plan.findUnique({ where: { code: 'GROWTH' } });

  // 1. Tenant, Branches, Users, Money Accounts, Invoice Counters
  const tenant = await prisma.tenant.create({
    data: {
      name: DEMO_SHOP_NAME,
      slug: DEMO_SHOP_SLUG,
      currency: 'BDT',
      vat_rate_percent: new Prisma.Decimal(5),
      allow_negative_stock: false,
      require_open_shift: false,
      cashier_max_discount_percent: new Prisma.Decimal(10),
      ...(starterPlan ? { plan_id: starterPlan.id } : {}),
    },
  });

  const mainBranch = await prisma.branch.create({
    data: {
      tenant_id: tenant.id,
      name: 'Main Branch',
      code: 'MAIN',
      is_main: true,
      address: '100 Demo Road, Dhanmondi, Dhaka',
      phone: '+8801700000001',
    },
  });

  const northBranch = await prisma.branch.create({
    data: {
      tenant_id: tenant.id,
      name: 'North Outlet',
      code: 'NORTH',
      is_main: false,
      address: '24 Sector 7, Uttara, Dhaka',
      phone: '+8801700000002',
    },
  });

  const owner = await prisma.user.create({
    data: {
      tenant_id: tenant.id,
      email: 'demo-owner@dokandesk.test',
      name: 'Demo Owner',
      phone: '+8801700000010',
      password_hash: passwordHash,
      manager_pin_hash: pinHash,
      role: UserRole.OWNER,
    },
  });

  const manager = await prisma.user.create({
    data: {
      tenant_id: tenant.id,
      email: 'demo-manager@dokandesk.test',
      name: 'Demo Manager',
      phone: '+8801700000011',
      password_hash: passwordHash,
      manager_pin_hash: pinHash,
      role: UserRole.MANAGER,
    },
  });

  const cashier = await prisma.user.create({
    data: {
      tenant_id: tenant.id,
      email: 'cashier@demo-shop.test',
      name: 'Demo Cashier',
      phone: '+8801700000012',
      password_hash: passwordHash,
      role: UserRole.CASHIER,
    },
  });

  for (const user of [owner, manager, cashier]) {
    for (const branch of [mainBranch, northBranch]) {
      await prisma.userBranch.create({
        data: {
          tenant_id: tenant.id,
          user_id: user.id,
          branch_id: branch.id,
        },
      });
    }
  }

  let cashBalance = 150_000n;
  let bankBalance = 500_000n;
  let mobileBalance = 80_000n;

  const cashAccount = await prisma.moneyAccount.create({
    data: {
      tenant_id: tenant.id,
      branch_id: mainBranch.id,
      name: 'Main Cash Register',
      type: MoneyAccountType.CASH,
      opening_balance_paisa: cashBalance,
      current_balance_paisa: cashBalance,
      is_default: true,
      created_by: owner.id,
    },
  });

  const bankAccount = await prisma.moneyAccount.create({
    data: {
      tenant_id: tenant.id,
      name: 'Demo Commercial Bank',
      type: MoneyAccountType.BANK,
      provider: 'Demo Bank Ltd.',
      account_number: '****4321',
      opening_balance_paisa: bankBalance,
      current_balance_paisa: bankBalance,
      created_by: owner.id,
    },
  });

  const mobileAccount = await prisma.moneyAccount.create({
    data: {
      tenant_id: tenant.id,
      name: 'Demo Mobile Wallet',
      type: MoneyAccountType.MOBILE_MONEY,
      provider: 'bKash Demo',
      account_number: '****0099',
      opening_balance_paisa: mobileBalance,
      current_balance_paisa: mobileBalance,
      created_by: owner.id,
    },
  });

  // 2. Catalog: Units, Categories, Brands, Products
  const pcsUnit = await prisma.unit.create({
    data: { tenant_id: tenant.id, name: 'Piece', code: 'pcs' },
  });
  const kgUnit = await prisma.unit.create({
    data: { tenant_id: tenant.id, name: 'Kilogram', code: 'kg' },
  });
  const ltrUnit = await prisma.unit.create({
    data: { tenant_id: tenant.id, name: 'Litre', code: 'ltr' },
  });

  const catStaples = await prisma.category.create({
    data: { tenant_id: tenant.id, name: 'Staples & Grains' },
  });
  const catBeverages = await prisma.category.create({
    data: { tenant_id: tenant.id, name: 'Beverages' },
  });
  const catSnacks = await prisma.category.create({
    data: { tenant_id: tenant.id, name: 'Snacks & Bakery' },
  });
  const catHousehold = await prisma.category.create({
    data: { tenant_id: tenant.id, name: 'Household Care' },
  });

  const brandHarvest = await prisma.brand.create({
    data: { tenant_id: tenant.id, name: 'GreenHarvest' },
  });
  const brandFresh = await prisma.brand.create({
    data: { tenant_id: tenant.id, name: 'FreshSip' },
  });
  const brandClean = await prisma.brand.create({
    data: { tenant_id: tenant.id, name: 'CleanHome' },
  });

  const productDefs = [
    {
      name: 'Demo Miniket Rice 5kg',
      sku: 'DEMO-RICE-5KG',
      barcode: '890100000001',
      categoryId: catStaples.id,
      brandId: brandHarvest.id,
      unitId: pcsUnit.id,
      cost: 34000,
      sell: 41000,
      vat: 0,
      reorder: 10,
      initMain: 120,
      initNorth: 60,
    },
    {
      name: 'Demo Soybean Oil 2L',
      sku: 'DEMO-OIL-2L',
      barcode: '890100000002',
      categoryId: catStaples.id,
      brandId: brandHarvest.id,
      unitId: ltrUnit.id,
      cost: 29000,
      sell: 35000,
      vat: 5,
      reorder: 15,
      initMain: 140,
      initNorth: 70,
    },
    {
      name: 'Demo Red Lentils (Masoor) 1kg',
      sku: 'DEMO-DAL-1KG',
      barcode: '890100000003',
      categoryId: catStaples.id,
      brandId: brandHarvest.id,
      unitId: kgUnit.id,
      cost: 11500,
      sell: 14500,
      vat: 0,
      reorder: 12,
      initMain: 160,
      initNorth: 80,
    },
    {
      name: 'Demo Mineral Water 500ml',
      sku: 'DEMO-WATER-500',
      barcode: '890100000004',
      categoryId: catBeverages.id,
      brandId: brandFresh.id,
      unitId: pcsUnit.id,
      cost: 1200,
      sell: 2000,
      vat: 5,
      reorder: 30,
      initMain: 400,
      initNorth: 200,
    },
    {
      name: 'Demo Mango Juice 1L',
      sku: 'DEMO-JUICE-1L',
      barcode: '890100000005',
      categoryId: catBeverages.id,
      brandId: brandFresh.id,
      unitId: pcsUnit.id,
      cost: 9500,
      sell: 13000,
      vat: 7.5,
      reorder: 12,
      initMain: 140,
      initNorth: 60,
    },
    {
      name: 'Demo Classic Black Tea 250g',
      sku: 'DEMO-TEA-250G',
      barcode: '890100000006',
      categoryId: catBeverages.id,
      brandId: brandFresh.id,
      unitId: pcsUnit.id,
      cost: 14000,
      sell: 18500,
      vat: 5,
      reorder: 10,
      initMain: 90,
      initNorth: 40,
    },
    {
      name: 'Demo Butter Biscuits Pack',
      sku: 'DEMO-BISC-200',
      barcode: '890100000007',
      categoryId: catSnacks.id,
      brandId: brandFresh.id,
      unitId: pcsUnit.id,
      cost: 4200,
      sell: 6000,
      vat: 5,
      reorder: 20,
      initMain: 220,
      initNorth: 110,
    },
    {
      name: 'Demo Whole Wheat Bread',
      sku: 'DEMO-BREAD-400',
      barcode: '890100000008',
      categoryId: catSnacks.id,
      brandId: brandFresh.id,
      unitId: pcsUnit.id,
      cost: 5500,
      sell: 7500,
      vat: 0,
      reorder: 10,
      initMain: 150,
      initNorth: 75,
    },
    {
      name: 'Demo Dishwash Gel 500ml',
      sku: 'DEMO-DISH-500',
      barcode: '890100000009',
      categoryId: catHousehold.id,
      brandId: brandClean.id,
      unitId: pcsUnit.id,
      cost: 9000,
      sell: 12500,
      vat: 15,
      reorder: 10,
      initMain: 85,
      initNorth: 45,
    },
    {
      name: 'Demo Laundry Powder 1kg',
      sku: 'DEMO-WASH-1KG',
      barcode: '890100000010',
      categoryId: catHousehold.id,
      brandId: brandClean.id,
      unitId: pcsUnit.id,
      cost: 13500,
      sell: 18000,
      vat: 15,
      reorder: 12,
      initMain: 90,
      initNorth: 50,
    },
    {
      name: 'Demo Facial Tissue Box',
      sku: 'DEMO-TISSUE-01',
      barcode: '890100000011',
      categoryId: catHousehold.id,
      brandId: brandClean.id,
      unitId: pcsUnit.id,
      cost: 4800,
      sell: 7000,
      vat: 5,
      reorder: 25,
      initMain: 20, // Low stock intentionally for dashboard low-stock widget
      initNorth: 12,
    },
    {
      name: 'Demo Specialty Ceramic Mug',
      sku: 'DEMO-MUG-DEAD',
      barcode: '890100000012',
      categoryId: catHousehold.id,
      brandId: brandClean.id,
      unitId: pcsUnit.id,
      cost: 16000,
      sell: 24000,
      vat: 5,
      reorder: 5,
      initMain: 24, // Kept unsold for dead-stock report visibility
      initNorth: 10,
    },
  ];

  const products = [];
  const mainStockMap = new Map<string, number>();
  const northStockMap = new Map<string, number>();

  for (const def of productDefs) {
    const prod = await prisma.product.create({
      data: {
        tenant_id: tenant.id,
        category_id: def.categoryId,
        brand_id: def.brandId,
        unit_id: def.unitId,
        name: def.name,
        sku: def.sku,
        barcode: def.barcode,
        cost_price: BigInt(def.cost),
        selling_price: BigInt(def.sell),
        mrp: BigInt(def.sell + 500),
        vat_rate_percent: new Prisma.Decimal(def.vat),
        reorder_level: new Prisma.Decimal(def.reorder),
      },
    });
    products.push({ ...def, record: prod });
    mainStockMap.set(prod.id, def.initMain);
    northStockMap.set(prod.id, def.initNorth);
  }

  // 3. Suppliers & Purchase Invoices (62 days ago so stock is available before 60-day sales)
  const sup1 = await prisma.supplier.create({
    data: {
      tenant_id: tenant.id,
      name: 'Demo Agro Traders Ltd.',
      contact_person: 'Hasan Demo',
      phone: '+8801700000201',
      email: 'orders@demo-agro.test',
      address: 'Motijheel Commercial Area, Dhaka',
    },
  });
  const sup2 = await prisma.supplier.create({
    data: {
      tenant_id: tenant.id,
      name: 'Demo Beverage Distributors',
      contact_person: 'Farhana Sample',
      phone: '+8801700000202',
      email: 'sales@demo-bev.test',
      address: 'Tejgaon Industrial Area, Dhaka',
    },
  });

  const invoice1Items = products.slice(0, 6);
  const inv1Subtotal = invoice1Items.reduce((s, p) => s + p.initMain * p.cost, 0);
  const inv1Paid = Math.round(inv1Subtotal * 0.7);
  const pInv1 = await prisma.purchaseInvoice.create({
    data: {
      tenant_id: tenant.id,
      supplier_id: sup1.id,
      branch_id: mainBranch.id,
      invoice_number: 'DEMO-PINV-001',
      status: PurchaseInvoiceStatus.RECEIVED,
      invoice_date: daysAgo(62, 10, 0),
      received_date: daysAgo(62, 10, 0),
      subtotal_paisa: BigInt(inv1Subtotal),
      total_paisa: BigInt(inv1Subtotal),
      paid_amount_paisa: BigInt(inv1Paid),
      created_by: owner.id,
    },
  });

  for (const p of invoice1Items) {
    await prisma.purchaseInvoiceItem.create({
      data: {
        tenant_id: tenant.id,
        purchase_invoice_id: pInv1.id,
        product_id: p.record.id,
        quantity: new Prisma.Decimal(p.initMain),
        unit_cost_paisa: BigInt(p.cost),
        subtotal_paisa: BigInt(p.initMain * p.cost),
      },
    });
  }

  const sup1Balance = BigInt(inv1Subtotal - inv1Paid);
  await prisma.supplier.update({
    where: { id: sup1.id },
    data: { current_balance_paisa: sup1Balance },
  });
  await prisma.supplierLedger.create({
    data: {
      tenant_id: tenant.id,
      supplier_id: sup1.id,
      type: SupplierLedgerEntryType.INVOICE,
      amount_paisa: BigInt(inv1Subtotal),
      balance_after_paisa: BigInt(inv1Subtotal),
      reference_type: 'PURCHASE_INVOICE',
      reference_id: pInv1.id,
      notes: 'Initial bulk staples intake',
      created_by: owner.id,
      created_at: daysAgo(62, 10, 0),
    },
  });
  await prisma.supplierLedger.create({
    data: {
      tenant_id: tenant.id,
      supplier_id: sup1.id,
      type: SupplierLedgerEntryType.PAYMENT,
      amount_paisa: BigInt(-inv1Paid),
      balance_after_paisa: sup1Balance,
      reference_type: 'PURCHASE_INVOICE',
      reference_id: pInv1.id,
      notes: 'Initial partial supplier settlement',
      created_by: owner.id,
      created_at: daysAgo(62, 10, 5),
    },
  });

  const invoice2Items = products.slice(6);
  const inv2Subtotal = invoice2Items.reduce((s, p) => s + p.initMain * p.cost, 0);
  const pInv2 = await prisma.purchaseInvoice.create({
    data: {
      tenant_id: tenant.id,
      supplier_id: sup2.id,
      branch_id: mainBranch.id,
      invoice_number: 'DEMO-PINV-002',
      status: PurchaseInvoiceStatus.RECEIVED,
      invoice_date: daysAgo(61, 10, 0),
      received_date: daysAgo(61, 10, 0),
      subtotal_paisa: BigInt(inv2Subtotal),
      total_paisa: BigInt(inv2Subtotal),
      paid_amount_paisa: BigInt(inv2Subtotal),
      created_by: owner.id,
    },
  });
  for (const p of invoice2Items) {
    await prisma.purchaseInvoiceItem.create({
      data: {
        tenant_id: tenant.id,
        purchase_invoice_id: pInv2.id,
        product_id: p.record.id,
        quantity: new Prisma.Decimal(p.initMain),
        unit_cost_paisa: BigInt(p.cost),
        subtotal_paisa: BigInt(p.initMain * p.cost),
      },
    });
  }
  await prisma.supplierLedger.create({
    data: {
      tenant_id: tenant.id,
      supplier_id: sup2.id,
      type: SupplierLedgerEntryType.INVOICE,
      amount_paisa: BigInt(inv2Subtotal),
      balance_after_paisa: BigInt(inv2Subtotal),
      reference_type: 'PURCHASE_INVOICE',
      reference_id: pInv2.id,
      notes: 'Beverage & household intake',
      created_by: owner.id,
      created_at: daysAgo(61, 10, 0),
    },
  });
  await prisma.supplierLedger.create({
    data: {
      tenant_id: tenant.id,
      supplier_id: sup2.id,
      type: SupplierLedgerEntryType.PAYMENT,
      amount_paisa: BigInt(-inv2Subtotal),
      balance_after_paisa: 0n,
      reference_type: 'PURCHASE_INVOICE',
      reference_id: pInv2.id,
      notes: 'Paid in full on receipt',
      created_by: owner.id,
      created_at: daysAgo(61, 10, 5),
    },
  });

  // Record opening stock movements for Main & North branches
  for (const p of products) {
    await prisma.stockMovement.create({
      data: {
        tenant_id: tenant.id,
        branch_id: mainBranch.id,
        product_id: p.record.id,
        type: StockMovementType.PURCHASE,
        quantity: new Prisma.Decimal(p.initMain),
        unit_cost_paisa: BigInt(p.cost),
        reference_type: 'PURCHASE_INVOICE',
        reference_id: pInv1.id,
        created_by: owner.id,
        created_at: daysAgo(62, 10, 0),
      },
    });
    await prisma.stockMovement.create({
      data: {
        tenant_id: tenant.id,
        branch_id: northBranch.id,
        product_id: p.record.id,
        type: StockMovementType.OPENING,
        quantity: new Prisma.Decimal(p.initNorth),
        unit_cost_paisa: BigInt(p.cost),
        notes: 'North Outlet opening inventory',
        created_by: owner.id,
        created_at: daysAgo(62, 10, 0),
      },
    });
  }

  // 4. Customer Groups, Price Lists & Fake Customers
  const retailGroup = await prisma.customerGroup.create({
    data: {
      tenant_id: tenant.id,
      name: 'Retail',
      code: 'RETAIL',
      default_credit_terms_days: 0,
      is_default: true,
    },
  });
  const wholesaleGroup = await prisma.customerGroup.create({
    data: {
      tenant_id: tenant.id,
      name: 'Wholesale',
      code: 'WHOLESALE',
      default_credit_terms_days: 15,
    },
  });
  const dealerGroup = await prisma.customerGroup.create({
    data: {
      tenant_id: tenant.id,
      name: 'Dealer',
      code: 'DEALER',
      default_credit_terms_days: 30,
    },
  });

  await prisma.priceList.create({
    data: {
      tenant_id: tenant.id,
      customer_group_id: wholesaleGroup.id,
      name: 'Wholesale Tiered Pricing',
      priority: 10,
      created_by: owner.id,
      items: {
        create: products.slice(0, 4).flatMap((p) => [
          {
            tenant_id: tenant.id,
            product_id: p.record.id,
            min_qty: new Prisma.Decimal(5),
            unit_price_paisa: BigInt(Math.round(p.sell * 0.94)),
          },
          {
            tenant_id: tenant.id,
            product_id: p.record.id,
            min_qty: new Prisma.Decimal(20),
            unit_price_paisa: BigInt(Math.round(p.sell * 0.88)),
          },
        ]),
      },
    },
  });

  const customerSpecs = [
    { name: 'Demo Customer One', phone: '+8801800000101', limit: 500_000, address: 'Dhanmondi 15', groupId: retailGroup.id, terms: 0 },
    { name: 'Demo Customer Two', phone: '+8801800000102', limit: 350_000, address: 'Kalabagan', groupId: wholesaleGroup.id, terms: 15 },
    { name: 'Demo Customer Three', phone: '+8801800000103', limit: 800_000, address: 'Green Road', groupId: dealerGroup.id, terms: 30 },
    { name: 'Demo Customer Four', phone: '+8801800000104', limit: 250_000, address: 'Uttara Sec 7', groupId: retailGroup.id, terms: 0 },
    { name: 'Demo Customer Five', phone: '+8801800000105', limit: null, address: 'Mirpur 10', groupId: wholesaleGroup.id, terms: 15 },
    { name: 'Demo Customer Six', phone: '+8801800000106', limit: 400_000, address: 'Banani', groupId: dealerGroup.id, terms: 30 },
  ];

  const customers = [];
  const customerDueMap = new Map<string, bigint>();
  for (const spec of customerSpecs) {
    const cust = await prisma.customer.create({
      data: {
        tenant_id: tenant.id,
        name: spec.name,
        phone: spec.phone,
        address: spec.address,
        customer_group_id: spec.groupId,
        credit_terms_days: spec.terms,
        credit_limit_paisa: spec.limit !== null ? BigInt(spec.limit) : null,
        created_by: owner.id,
      },
    });
    customers.push(cust);
    customerDueMap.set(cust.id, 0n);
  }

  // 5. Generate 60 Days of Sales (daysAgo(59) .. daysAgo(0))
  const sellableProducts = products.slice(0, 10); // Leave #11 low stock & #12 dead stock
  let mainSeq = 0;
  let northSeq = 0;
  let salesCount = 0;
  let paymentSeq = 0;

  for (let day = 59; day >= 0; day--) {
    const salesToday = day % 5 === 0 ? 4 : day % 2 === 0 ? 3 : 2;
    for (let sIdx = 0; sIdx < salesToday; sIdx++) {
      const useNorth = (day + sIdx) % 4 === 0;
      const branch = useNorth ? northBranch : mainBranch;
      const stockMap = useNorth ? northStockMap : mainStockMap;
      const invSeq = useNorth ? ++northSeq : ++mainSeq;
      const invoiceNumber = formatBranchInvoiceNumber(branch.code, invSeq);
      const saleTime = daysAgo(day, 10 + sIdx * 3, (sIdx * 17) % 60);

      // Pick 2 distinct items
      const p1 = sellableProducts[(day * 3 + sIdx) % sellableProducts.length];
      const p2 = sellableProducts[(day * 3 + sIdx + 3) % sellableProducts.length];
      const picked = p1.record.id === p2.record.id ? [p1] : [p1, p2];

      const lineInputs = picked.map((item, idx) => ({
        item,
        quantity: idx === 0 && day % 3 === 0 ? 2 : 1,
      }));

      // Verify sufficient stock (skip deducting below 0)
      const eligibleLines = lineInputs.filter(
        ({ item, quantity }) => (stockMap.get(item.record.id) ?? 0) >= quantity,
      );
      if (eligibleLines.length === 0) continue;

      const discountPercent = day % 7 === 0 && sIdx === 0 ? 5 : 0;
      const computed = calculateSaleTotals({
        lines: eligibleLines.map(({ item, quantity }) => ({
          quantity,
          unitPricePaisa: item.sell,
          vatRatePercent: item.vat,
        })),
        ...(discountPercent > 0 ? { orderDiscountPercent: discountPercent } : {}),
      });

      const isDueSale = sIdx === 1 && day % 3 === 0;
      const customer = isDueSale || sIdx === 0 ? customers[(day + sIdx) % customers.length] : null;
      const duePaisa = isDueSale ? Math.round(computed.totalPaisa / 2) : 0;
      const paidPaisa = computed.totalPaisa - duePaisa;

      const paymentMethod =
        !isDueSale && sIdx === 0
          ? SalePaymentMethod.CASH
          : !isDueSale && sIdx === 2
            ? SalePaymentMethod.MOBILE_MONEY
            : SalePaymentMethod.CARD;

      const sale = await prisma.sale.create({
        data: {
          tenant_id: tenant.id,
          branch_id: branch.id,
          customer_id: customer?.id ?? null,
          cashier_id: sIdx % 2 === 0 ? cashier.id : owner.id,
          invoice_number: invoiceNumber,
          status: SaleStatus.COMPLETED,
          subtotal_paisa: BigInt(computed.subtotalPaisa),
          line_discount_paisa: BigInt(computed.lineDiscountPaisa),
          order_discount_paisa: BigInt(computed.orderDiscountPaisa),
          discount_paisa: BigInt(computed.totalDiscountPaisa),
          vat_paisa: BigInt(computed.vatPaisa),
          total_paisa: BigInt(computed.totalPaisa),
          paid_paisa: BigInt(paidPaisa),
          due_paisa: BigInt(duePaisa),
          change_paisa: 0n,
          created_at: saleTime,
          updated_at: saleTime,
        },
      });
      salesCount++;

      for (let i = 0; i < eligibleLines.length; i++) {
        const { item, quantity } = eligibleLines[i];
        const compLine = computed.lines[i];
        await prisma.saleItem.create({
          data: {
            tenant_id: tenant.id,
            sale_id: sale.id,
            product_id: item.record.id,
            product_name: item.name,
            sku: item.sku,
            quantity: new Prisma.Decimal(quantity),
            unit_price_paisa: BigInt(item.sell),
            unit_cost_paisa: BigInt(item.cost),
            gross_paisa: BigInt(compLine.grossPaisa),
            discount_paisa: BigInt(compLine.lineDiscountPaisa + compLine.allocatedOrderDiscountPaisa),
            vat_rate_percent: new Prisma.Decimal(item.vat),
            vat_paisa: BigInt(compLine.vatPaisa),
            total_paisa: BigInt(compLine.lineTotalPaisa),
            created_at: saleTime,
          },
        });

        const nextStock = (stockMap.get(item.record.id) ?? 0) - quantity;
        stockMap.set(item.record.id, nextStock);
        await prisma.stockMovement.create({
          data: {
            tenant_id: tenant.id,
            branch_id: branch.id,
            product_id: item.record.id,
            type: StockMovementType.SALE,
            quantity: new Prisma.Decimal(-quantity),
            unit_cost_paisa: BigInt(item.cost),
            reference_type: 'SALE',
            reference_id: sale.id,
            created_by: cashier.id,
            created_at: saleTime,
          },
        });
      }

      if (paidPaisa > 0) {
        await prisma.salePayment.create({
          data: {
            tenant_id: tenant.id,
            sale_id: sale.id,
            method: paymentMethod,
            amount_paisa: BigInt(paidPaisa),
            created_at: saleTime,
          },
        });

        const targetAcc =
          paymentMethod === SalePaymentMethod.MOBILE_MONEY
            ? mobileAccount
            : paymentMethod === SalePaymentMethod.CARD
              ? bankAccount
              : cashAccount;
        const amt = BigInt(paidPaisa);
        if (targetAcc.id === cashAccount.id) cashBalance += amt;
        else if (targetAcc.id === bankAccount.id) bankBalance += amt;
        else mobileBalance += amt;

        const balAfter =
          targetAcc.id === cashAccount.id
            ? cashBalance
            : targetAcc.id === bankAccount.id
              ? bankBalance
              : mobileBalance;

        await prisma.accountTransaction.create({
          data: {
            tenant_id: tenant.id,
            account_id: targetAcc.id,
            branch_id: branch.id,
            type: AccountTransactionType.SALE_RECEIPT,
            direction: AccountTransactionDirection.INFLOW,
            amount_paisa: amt,
            signed_amount_paisa: amt,
            balance_after_paisa: balAfter,
            reference_type: 'SALE',
            reference_id: sale.id,
            notes: `Sale ${invoiceNumber}`,
            occurred_at: saleTime,
            created_by: cashier.id,
            created_at: saleTime,
          },
        });
      }

      if (duePaisa > 0 && customer) {
        await prisma.salePayment.create({
          data: {
            tenant_id: tenant.id,
            sale_id: sale.id,
            method: SalePaymentMethod.DUE,
            amount_paisa: BigInt(duePaisa),
            created_at: saleTime,
          },
        });

        const prevDue = customerDueMap.get(customer.id) ?? 0n;
        const newDue = prevDue + BigInt(duePaisa);
        customerDueMap.set(customer.id, newDue);

        await prisma.customerLedger.create({
          data: {
            tenant_id: tenant.id,
            customer_id: customer.id,
            branch_id: branch.id,
            type: CustomerLedgerEntryType.SALE_DUE,
            amount_paisa: BigInt(duePaisa),
            balance_after_paisa: newDue,
            reference_type: 'SALE',
            reference_id: sale.id,
            notes: `Due from ${invoiceNumber}`,
            created_by: cashier.id,
            created_at: saleTime,
          },
        });
      }
    }

    // Periodically collect partial due from a customer (every 12 days)
    if (day > 5 && day % 12 === 0) {
      const dueCust = customers.find((c) => (customerDueMap.get(c.id) ?? 0n) > 10_000n);
      if (dueCust) {
        const curDue = customerDueMap.get(dueCust.id) ?? 0n;
        const collectAmt = curDue / 2n;
        if (collectAmt > 0n) {
          paymentSeq++;
          const colDate = daysAgo(day - 2, 16, 0);
          const nextDue = curDue - collectAmt;
          customerDueMap.set(dueCust.id, nextDue);
          cashBalance += collectAmt;

          const colPay = await prisma.customerPayment.create({
            data: {
              tenant_id: tenant.id,
              customer_id: dueCust.id,
              branch_id: mainBranch.id,
              receipt_number: `DEMO-RCP-${String(paymentSeq).padStart(4, '0')}`,
              amount_paisa: collectAmt,
              payment_method: 'CASH',
              payment_date: colDate,
              notes: 'Partial due collection',
              created_by: owner.id,
              created_at: colDate,
            },
          });

          await prisma.customerLedger.create({
            data: {
              tenant_id: tenant.id,
              customer_id: dueCust.id,
              branch_id: mainBranch.id,
              type: CustomerLedgerEntryType.PAYMENT,
              amount_paisa: -collectAmt,
              balance_after_paisa: nextDue,
              reference_type: 'CUSTOMER_PAYMENT',
              reference_id: colPay.id,
              notes: `Receipt ${colPay.receipt_number}`,
              created_by: owner.id,
              created_at: colDate,
            },
          });

          await prisma.accountTransaction.create({
            data: {
              tenant_id: tenant.id,
              account_id: cashAccount.id,
              branch_id: mainBranch.id,
              type: AccountTransactionType.CUSTOMER_COLLECTION,
              direction: AccountTransactionDirection.INFLOW,
              amount_paisa: collectAmt,
              signed_amount_paisa: collectAmt,
              balance_after_paisa: cashBalance,
              reference_type: 'CUSTOMER_PAYMENT',
              reference_id: colPay.id,
              notes: `Due collection from ${dueCust.name}`,
              occurred_at: colDate,
              created_by: owner.id,
              created_at: colDate,
            },
          });
        }
      }
    }
  }

  // Persist final stock levels, customer due balances, invoice counters, and money account balances
  for (const p of products) {
    await prisma.stockLevel.create({
      data: {
        tenant_id: tenant.id,
        branch_id: mainBranch.id,
        product_id: p.record.id,
        current_quantity: new Prisma.Decimal(mainStockMap.get(p.record.id) ?? 0),
        reorder_point: new Prisma.Decimal(p.reorder),
      },
    });
    await prisma.stockLevel.create({
      data: {
        tenant_id: tenant.id,
        branch_id: northBranch.id,
        product_id: p.record.id,
        current_quantity: new Prisma.Decimal(northStockMap.get(p.record.id) ?? 0),
        reorder_point: new Prisma.Decimal(p.reorder),
      },
    });
  }

  for (const cust of customers) {
    await prisma.customer.update({
      where: { id: cust.id },
      data: { current_due_paisa: customerDueMap.get(cust.id) ?? 0n },
    });
  }

  await prisma.invoiceCounter.create({
    data: { tenant_id: tenant.id, branch_id: mainBranch.id, last_number: mainSeq },
  });
  await prisma.invoiceCounter.create({
    data: { tenant_id: tenant.id, branch_id: northBranch.id, last_number: northSeq },
  });

  // 6. Expenses across 60 days
  const rentCat = await prisma.expenseCategory.create({
    data: { tenant_id: tenant.id, name: 'Shop Rent' },
  });
  const utilCat = await prisma.expenseCategory.create({
    data: { tenant_id: tenant.id, name: 'Electricity & Internet' },
  });

  const expensesToSeed = [
    { num: 'EXP-DEMO-001', cat: rentCat.id, title: 'Previous Month Shop Rent', amt: 150_000n, day: 35 },
    { num: 'EXP-DEMO-002', cat: utilCat.id, title: 'Monthly Electricity Bill', amt: 24_500n, day: 20 },
    { num: 'EXP-DEMO-003', cat: rentCat.id, title: 'Current Month Shop Rent', amt: 150_000n, day: 5 },
  ];

  for (const exp of expensesToSeed) {
    const expDate = daysAgo(exp.day, 15, 0);
    cashBalance -= exp.amt;
    const createdExp = await prisma.expense.create({
      data: {
        tenant_id: tenant.id,
        branch_id: mainBranch.id,
        category_id: exp.cat,
        money_account_id: cashAccount.id,
        expense_number: exp.num,
        title: exp.title,
        amount_paisa: exp.amt,
        expense_date: expDate,
        status: ExpenseStatus.POSTED,
        created_by: owner.id,
        created_at: expDate,
      },
    });
    await prisma.accountTransaction.create({
      data: {
        tenant_id: tenant.id,
        account_id: cashAccount.id,
        branch_id: mainBranch.id,
        type: AccountTransactionType.EXPENSE,
        direction: AccountTransactionDirection.OUTFLOW,
        amount_paisa: exp.amt,
        signed_amount_paisa: -exp.amt,
        balance_after_paisa: cashBalance,
        reference_type: 'EXPENSE',
        reference_id: createdExp.id,
        notes: exp.title,
        occurred_at: expDate,
        created_by: owner.id,
        created_at: expDate,
      },
    });
  }

  await prisma.moneyAccount.update({
    where: { id: cashAccount.id },
    data: { current_balance_paisa: cashBalance },
  });
  await prisma.moneyAccount.update({
    where: { id: bankAccount.id },
    data: { current_balance_paisa: bankBalance },
  });
  await prisma.moneyAccount.update({
    where: { id: mobileAccount.id },
    data: { current_balance_paisa: mobileBalance },
  });

  // 7. Sample Promotions & Bundle Kit (Phase 24)
  const mangoJuice = products.find((p) => p.sku === 'DEMO-JUICE-1L')?.record;
  const biscuits = products.find((p) => p.sku === 'DEMO-BISC-200')?.record;
  if (mangoJuice && biscuits) {
    const teaSnackBundleProduct = await prisma.product.create({
      data: {
        tenant_id: tenant.id,
        category_id: catSnacks.id,
        brand_id: brandFresh.id,
        unit_id: pcsUnit.id,
        name: 'Demo Refreshment Combo (Juice + Biscuits)',
        sku: 'DEMO-COMBO-01',
        barcode: '890100000099',
        cost_price: BigInt(9500 + 4200),
        selling_price: BigInt(17500),
        vat_rate_percent: new Prisma.Decimal(5),
        reorder_level: new Prisma.Decimal(0),
        is_bundle: true,
      },
    });
    await prisma.productBundle.create({
      data: {
        tenant_id: tenant.id,
        product_id: teaSnackBundleProduct.id,
        notes: '1L Mango Juice + Butter Biscuits Pack combo',
        items: {
          create: [
            {
              tenant_id: tenant.id,
              component_product_id: mangoJuice.id,
              quantity: new Prisma.Decimal(1),
            },
            {
              tenant_id: tenant.id,
              component_product_id: biscuits.id,
              quantity: new Prisma.Decimal(1),
            },
          ],
        },
      },
    });
  }

  await prisma.promotion.create({
    data: {
      tenant_id: tenant.id,
      name: 'Beverages 10% Off',
      code: 'BEV10',
      description: 'Automatic 10% discount on all beverage products',
      type: 'PERCENTAGE_OFF',
      scope: 'CATEGORY',
      conditions: { categoryIds: [catBeverages.id], discountPercent: 10 },
      priority: 10,
      stackable: true,
      min_cart_paisa: 0n,
      is_active: true,
      created_by: owner.id,
    },
  });

  await prisma.promotion.create({
    data: {
      tenant_id: tenant.id,
      name: 'Buy 2 Biscuits Get 1 Free',
      code: 'BISCBOGO',
      description: 'Buy 2 packs of Demo Butter Biscuits and get the 3rd free',
      type: 'BUY_X_GET_Y',
      scope: 'PRODUCT',
      conditions: biscuits
        ? { productIds: [biscuits.id], buyQty: 2, getQty: 1, getDiscountPercent: 100 }
        : { buyQty: 2, getQty: 1, getDiscountPercent: 100 },
      priority: 5,
      stackable: true,
      min_cart_paisa: 0n,
      is_active: Boolean(biscuits),
      created_by: owner.id,
    },
  });

  // 8. Sample Serial-Tracked Product & Warranty Claim (Phase 25)
  const phoneProduct = await prisma.product.create({
    data: {
      tenant_id: tenant.id,
      category_id: catBeverages.id,
      brand_id: brandFresh.id,
      unit_id: pcsUnit.id,
      name: 'Demo Pro Smartphone 128GB',
      sku: 'DEMO-PHONE-128',
      barcode: '890100000128',
      cost_price: BigInt(1_800_000),
      selling_price: BigInt(2_200_000),
      vat_rate_percent: new Prisma.Decimal(5),
      reorder_level: new Prisma.Decimal(2),
      is_serial_tracked: true,
      warranty_months: 12,
      warranty_terms: '12 months official warranty covering hardware defects.',
    },
  });

  await prisma.stockLevel.create({
    data: {
      tenant_id: tenant.id,
      branch_id: mainBranch.id,
      product_id: phoneProduct.id,
      current_quantity: new Prisma.Decimal(2),
      reorder_point: new Prisma.Decimal(2),
    },
  });

  const demoSerials = ['DEMO-IMEI-0001', 'DEMO-IMEI-0002'];
  for (const sn of demoSerials) {
    const createdSerial = await prisma.productSerial.create({
      data: {
        tenant_id: tenant.id,
        product_id: phoneProduct.id,
        branch_id: mainBranch.id,
        serial_number: sn,
        status: 'IN_STOCK',
        cost_price_paisa: BigInt(1_800_000),
        created_by: owner.id,
      },
    });
    await prisma.serialHistory.create({
      data: {
        tenant_id: tenant.id,
        serial_id: createdSerial.id,
        product_id: phoneProduct.id,
        branch_id: mainBranch.id,
        event_type: 'OPENING_STOCK',
        reference_type: 'DEMO_SEED',
        reference_id: createdSerial.id,
        notes: 'Initial demo stock',
        created_by: owner.id,
      },
    });
  }

  console.log(
    `Demo seed complete: shop='${DEMO_SHOP_SLUG}', products=${products.length}, customers=${customers.length}, sales=${salesCount} across 60 days.`,
  );
  console.log('Demo accounts: demo-owner@dokandesk.test, demo-manager@dokandesk.test, cashier@demo-shop.test');

  return {
    skipped: false,
    tenantId: tenant.id,
    salesCount,
    productsCount: products.length,
    customersCount: customers.length,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]).endsWith('seed-demo.js')) {
  const prisma = new PrismaClient();
  runDemoSeed(prisma)
    .then(async () => {
      await prisma.$disconnect();
    })
    .catch(async (err) => {
      console.error('Demo seed failed:', err);
      await prisma.$disconnect();
      process.exit(1);
    });
}
