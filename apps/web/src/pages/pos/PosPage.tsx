import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Permission } from '@dokandesk/shared';
import {
  AlertTriangle,
  ArrowLeft,
  Barcode,
  Building2,
  Clock,
  CreditCard,
  Keyboard,
  Languages,
  Minus,
  Moon,
  Package,
  PauseCircle,
  Percent,
  PlayCircle,
  Plus,
  QrCode,
  Search,
  ShoppingCart,
  Sparkles,
  Sun,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { useTheme } from '@/features/theme/ThemeContext';
import { setAppLanguage } from '@/i18n';
import { b2bApi, catalogApi, insightsApi, inventoryApi, promotionsApi, salesApi, tenantsApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import type { Customer, ProductListItem, PromotionPreviewResponse, SaleDetail } from '@/lib/types';
import {
  computePosCartSummary,
  findExactBarcodeOrSkuMatch,
  generateIdempotencyKey,
  upsertProductInCart,
  type DiscountMode,
  type PosCartItem,
  type PosDiscountConfig,
} from '@/features/pos/pos-cart';
import { MoneyDisplay } from '@/components/shared/money-display';
import { EmptyState } from '@/components/shared/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { CustomerPickerDialog } from '@/components/pos/CustomerPickerDialog';
import { ShortcutsHelpDialog } from '@/components/pos/ShortcutsHelpDialog';
import { OpenShiftDialog } from '@/components/pos/OpenShiftDialog';
import { HoldCartDialog, HeldCartsListDialog } from '@/components/pos/HeldCartsDialog';
import { PaymentModal } from '@/components/pos/PaymentModal';
import { ReceiptModal } from '@/components/pos/ReceiptModal';
import { SerialPickerDialog } from '@/components/pos/SerialPickerDialog';

export function PosPage() {
  const { i18n } = useTranslation();
  const { isDark, toggleTheme } = useTheme();
  const { user, tenant, branches, activeBranchId, setActiveBranchId, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currentLang = i18n.language === 'bn' ? 'bn' : 'en';

  const canViewInventory = hasPermission(Permission.INVENTORY_VIEW);
  const canViewSettings = hasPermission(Permission.SETTINGS_VIEW);
  const canManageShift = hasPermission(Permission.SALES_SHIFT_MANAGE);
  const canOverrideDiscount = hasPermission(Permission.SALES_DISCOUNT_OVERRIDE);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Catalog filters & search
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [scanningBarcode, setScanningBarcode] = useState(false);

  // Active cart state
  const [cartItems, setCartItems] = useState<PosCartItem[]>([]);
  const [orderDiscount, setOrderDiscount] = useState<PosDiscountConfig>({
    mode: 'NONE',
    value: 0,
  });
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [expandedDiscountKey, setExpandedDiscountKey] = useState<string | null>(null);
  const [promoPreview, setPromoPreview] = useState<PromotionPreviewResponse | null>(null);

  const cartProductIds = useMemo(
    () => Array.from(new Set(cartItems.map((i) => i.productId))),
    [cartItems],
  );

  const posSuggestionsQuery = useQuery({
    queryKey: ['pos', 'basket-suggestions', activeBranchId, cartProductIds],
    queryFn: () =>
      insightsApi.getPosSuggestions({
        branchId: activeBranchId ?? undefined,
        productIds: cartProductIds,
        limit: 4,
      }),
    enabled:
      cartProductIds.length > 0 && typeof insightsApi?.getPosSuggestions === 'function',
  });

  // Idempotency key for current checkout attempt
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey());
  const cartSignature = useMemo(
    () =>
      JSON.stringify({
        branchId: activeBranchId,
        customerId: selectedCustomer?.id ?? null,
        items: cartItems.map((i) => ({
          p: i.productId,
          q: i.quantity,
          d: i.discount,
          s: i.serialNumbers ?? [],
        })),
        orderDiscount,
      }),
    [activeBranchId, selectedCustomer?.id, cartItems, orderDiscount],
  );
  const lastSignatureRef = useRef<string>(cartSignature);
  useEffect(() => {
    if (lastSignatureRef.current !== cartSignature) {
      lastSignatureRef.current = cartSignature;
      setIdempotencyKey(generateIdempotencyKey());
    }
  }, [cartSignature]);

  // Live tiered price resolution by customer group and item quantity
  const pricingLookupKey = useMemo(
    () =>
      JSON.stringify({
        customerId: selectedCustomer?.id ?? null,
        items: cartItems.map((i) => ({
          productId: i.productId,
          variantId: i.variantId ?? null,
          quantity: i.quantity,
        })),
      }),
    [selectedCustomer?.id, cartItems],
  );

  useEffect(() => {
    if (cartItems.length === 0 || typeof b2bApi?.resolvePrices !== 'function') {
      return;
    }

    let cancelled = false;
    const payload = JSON.parse(pricingLookupKey) as {
      customerId: string | null;
      items: Array<{ productId: string; variantId: string | null; quantity: number }>;
    };

    void b2bApi
      .resolvePrices(payload)
      .then((res) => {
        if (cancelled) return;
        const resolvedMap = new Map(
          res.items.map((r) => [`${r.productId}:${r.variantId ?? ''}`, r]),
        );
        setCartItems((prev) => {
          let changed = false;
          const next = prev.map((item) => {
            const match = resolvedMap.get(`${item.productId}:${item.variantId ?? ''}`);
            if (!match) return item;
            const nextPrice = match.unitPricePaisa;
            const nextListName = match.appliedPriceListName ?? null;
            if (
              item.unitPricePaisa === nextPrice &&
              (item.appliedPriceListName ?? null) === nextListName
            ) {
              return item;
            }
            changed = true;
            return {
              ...item,
              baseUnitPricePaisa: item.baseUnitPricePaisa ?? match.baseUnitPricePaisa,
              unitPricePaisa: nextPrice,
              appliedPriceListName: nextListName,
            };
          });
          return changed ? next : prev;
        });
      })
      .catch(() => {
        // Non-blocking: keep base catalog prices if price resolution is unavailable
      });

    return () => {
      cancelled = true;
    };
  }, [pricingLookupKey, cartItems.length]);

  // Live automatic promotion preview in POS cart
  useEffect(() => {
    if (cartItems.length === 0) {
      setPromoPreview(null);
      return;
    }
    if (typeof promotionsApi?.previewPromotions !== 'function') {
      return;
    }

    let cancelled = false;
    const payload = JSON.parse(pricingLookupKey) as {
      customerId: string | null;
      items: Array<{ productId: string; variantId: string | null; quantity: number }>;
    };

    void promotionsApi
      .previewPromotions(payload)
      .then((res) => {
        if (cancelled) return;
        setPromoPreview(res);
        setCartItems((prev) => {
          let changed = false;
          const next = prev.map((item, idx) => {
            const matchedLine =
              res.lines[idx]?.productId === item.productId
                ? res.lines[idx]
                : res.lines.find(
                    (l) =>
                      l.productId === item.productId &&
                      (l.variantId ?? null) === (item.variantId ?? null),
                  );
            const nextPromo = matchedLine?.promoDiscountPaisa ?? 0;
            if ((item.promoDiscountPaisa ?? 0) === nextPromo) {
              return item;
            }
            changed = true;
            return { ...item, promoDiscountPaisa: nextPromo };
          });
          return changed ? next : prev;
        });
      })
      .catch(() => {
        // Non-blocking: checkout still evaluates promotions authoritatively on server
      });

    return () => {
      cancelled = true;
    };
  }, [pricingLookupKey, cartItems.length]);

  // Modal states
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [holdDialogOpen, setHoldDialogOpen] = useState(false);
  const [heldListOpen, setHeldListOpen] = useState(false);
  const [shiftDialogOpen, setShiftDialogOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [completedSale, setCompletedSale] = useState<SaleDetail | null>(null);
  const [receiptModalOpen, setReceiptModalOpen] = useState(false);
  const [serialPickerProductId, setSerialPickerProductId] = useState<string | null>(null);

  const anyModalOpen =
    shortcutsOpen ||
    customerPickerOpen ||
    holdDialogOpen ||
    heldListOpen ||
    shiftDialogOpen ||
    paymentModalOpen ||
    receiptModalOpen ||
    Boolean(serialPickerProductId);

  const focusSearchInput = useCallback(() => {
    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (!anyModalOpen) {
      focusSearchInput();
    }
  }, [anyModalOpen, focusSearchInput]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 180);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Queries
  const categoriesQuery = useQuery({
    queryKey: ['pos', 'categories'],
    queryFn: () => catalogApi.listCategories(),
  });

  const productsQuery = useQuery({
    queryKey: ['pos', 'products', debouncedSearch, selectedCategoryId],
    queryFn: () =>
      catalogApi.listProducts({
        search: debouncedSearch || undefined,
        categoryId: selectedCategoryId !== 'all' ? selectedCategoryId : undefined,
        isActive: true,
        page: 1,
        limit: 48,
      }),
  });

  const stockLevelsQuery = useQuery({
    queryKey: ['pos', 'stock-levels', activeBranchId],
    queryFn: () =>
      inventoryApi.getLevels({
        branchId: activeBranchId ?? undefined,
        page: 1,
        limit: 100,
      }),
    enabled: canViewInventory && Boolean(activeBranchId),
  });

  const bundleAvailabilityQuery = useQuery({
    queryKey: ['pos', 'bundle-availability', activeBranchId],
    queryFn: () => promotionsApi.getBundleAvailability(activeBranchId!),
    enabled:
      canViewInventory &&
      Boolean(activeBranchId) &&
      typeof promotionsApi?.getBundleAvailability === 'function',
  });

  const tenantSettingsQuery = useQuery({
    queryKey: ['pos', 'tenant-settings'],
    queryFn: () => tenantsApi.getSettings(),
    enabled: canViewSettings,
  });

  const currentShiftQuery = useQuery({
    queryKey: ['pos', 'current-shift', activeBranchId],
    queryFn: () => salesApi.getCurrentShift(activeBranchId ?? undefined),
    enabled: canManageShift && Boolean(activeBranchId),
  });

  const heldCartsCountQuery = useQuery({
    queryKey: ['pos', 'held-carts', activeBranchId],
    queryFn: () => salesApi.listHeldCarts({ branchId: activeBranchId ?? undefined, limit: 50 }),
    enabled: Boolean(activeBranchId),
  });

  const products = productsQuery.data?.products ?? [];
  const stockByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const lvl of stockLevelsQuery.data?.items ?? []) {
      map.set(lvl.product_id, lvl.current_quantity);
    }
    for (const b of bundleAvailabilityQuery.data ?? []) {
      map.set(b.productId, b.availableQuantity);
    }
    return map;
  }, [stockLevelsQuery.data?.items, bundleAvailabilityQuery.data]);

  const tenantVatRate = tenantSettingsQuery.data?.vatRatePercent ?? tenant?.vatRatePercent ?? 0;
  const allowNegativeStock =
    tenantSettingsQuery.data?.allowNegativeStock ?? tenant?.allowNegativeStock ?? false;
  const cashierMaxDiscountPercent = tenantSettingsQuery.data?.cashierMaxDiscountPercent;

  const totals = useMemo(
    () => computePosCartSummary(cartItems, orderDiscount, tenantVatRate),
    [cartItems, orderDiscount, tenantVatRate],
  );

  const discountExceedsCashierLimit =
    !canOverrideDiscount &&
    totals !== null &&
    cashierMaxDiscountPercent !== undefined &&
    totals.effectiveManualDiscountPercent > cashierMaxDiscountPercent;

  const addProductToCart = useCallback(
    (product: ProductListItem) => {
      if (!product.isActive) {
        toast.error(`${product.name} is inactive`);
        return;
      }
      if (!allowNegativeStock && canViewInventory) {
        const available = stockByProduct.get(product.id);
        if (available !== undefined) {
          const existingQty =
            cartItems.find((i) => i.productId === product.id)?.quantity ?? 0;
          if (existingQty + 1 > available) {
            toast.warning(`Only ${available} ${product.unit.code} available in stock`);
          }
        }
      }
      setCartItems((prev) => upsertProductInCart(prev, product, 1));
      if (product.isSerialTracked) {
        setSerialPickerProductId(product.id);
      } else {
        focusSearchInput();
      }
    },
    [allowNegativeStock, canViewInventory, stockByProduct, cartItems, focusSearchInput],
  );

  const handleSearchKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const raw = searchInput.trim();
    if (!raw) return;

    e.preventDefault();
    const localExact = findExactBarcodeOrSkuMatch(products, raw);
    if (localExact) {
      addProductToCart(localExact);
      setSearchInput('');
      setDebouncedSearch('');
      return;
    }

    setScanningBarcode(true);
    try {
      const res = await catalogApi.listProducts({
        search: raw,
        isActive: true,
        page: 1,
        limit: 10,
      });
      const remoteExact = findExactBarcodeOrSkuMatch(res.products, raw);
      const matched = remoteExact ?? (res.products.length === 1 ? res.products[0] : undefined);
      if (matched) {
        addProductToCart(matched);
        setSearchInput('');
        setDebouncedSearch('');
      } else if (res.products.length === 0) {
        toast.error(`No product found for "${raw}"`);
      }
    } catch (err) {
      toast.error(formatApiError(err, 'Barcode lookup failed'));
    } finally {
      setScanningBarcode(false);
      focusSearchInput();
    }
  };

  const updateItemQuantity = (productId: string, nextQty: number) => {
    if (!Number.isFinite(nextQty)) return;
    if (nextQty <= 0) {
      setCartItems((prev) => prev.filter((item) => item.productId !== productId));
      return;
    }
    setCartItems((prev) =>
      prev.map((item) => {
        if (item.productId !== productId) return item;
        const normalizedQty = item.isSerialTracked
          ? Math.max(1, Math.round(nextQty))
          : Number(nextQty.toFixed(3));
        const trimmedSerials =
          item.serialNumbers && item.serialNumbers.length > normalizedQty
            ? item.serialNumbers.slice(0, normalizedQty)
            : item.serialNumbers;
        return { ...item, quantity: normalizedQty, serialNumbers: trimmedSerials };
      }),
    );
  };

  const updateItemDiscount = (productId: string, mode: DiscountMode, value: number) => {
    setCartItems((prev) =>
      prev.map((item) =>
        item.productId === productId
          ? { ...item, discount: { mode, value: Number.isFinite(value) ? Math.max(0, value) : 0 } }
          : item,
      ),
    );
  };

  const removeItem = (productId: string) => {
    setCartItems((prev) => prev.filter((item) => item.productId !== productId));
    focusSearchInput();
  };

  const clearCart = useCallback(() => {
    setCartItems([]);
    setOrderDiscount({ mode: 'NONE', value: 0 });
    setSelectedCustomer(null);
    setExpandedDiscountKey(null);
    setPromoPreview(null);
    setIdempotencyKey(generateIdempotencyKey());
    focusSearchInput();
  }, [focusSearchInput]);

  const openPaymentModal = useCallback(() => {
    if (!activeBranchId) {
      toast.error('Please select an active branch first');
      return;
    }
    if (cartItems.length === 0) {
      toast.error('Add at least one item to the cart before checkout');
      return;
    }
    const missingSerialItem = cartItems.find(
      (i) => i.isSerialTracked && (i.serialNumbers?.length ?? 0) !== i.quantity,
    );
    if (missingSerialItem) {
      toast.error(
        `Select ${missingSerialItem.quantity} serial/IMEI number(s) for ${missingSerialItem.name}`,
      );
      setSerialPickerProductId(missingSerialItem.productId);
      return;
    }
    setPaymentModalOpen(true);
  }, [activeBranchId, cartItems]);

  // Global POS keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F1') {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        if (!anyModalOpen) {
          focusSearchInput();
          searchInputRef.current?.select();
        }
        return;
      }
      if (e.key === 'F4') {
        e.preventDefault();
        if (!paymentModalOpen && !receiptModalOpen) {
          setCustomerPickerOpen(true);
        }
        return;
      }
      if (e.key === 'F6') {
        e.preventDefault();
        if (!paymentModalOpen && !receiptModalOpen) {
          setHeldListOpen(true);
        }
        return;
      }
      if (e.key === 'F7') {
        e.preventDefault();
        if (!anyModalOpen && cartItems.length > 0) {
          setHoldDialogOpen(true);
        }
        return;
      }
      if (e.key === 'F8') {
        e.preventDefault();
        if (!anyModalOpen && cartItems.length > 0) {
          clearCart();
          toast.info('Cart cleared');
        }
        return;
      }
      if (e.key === 'F9' || e.key === 'F12') {
        e.preventDefault();
        if (!anyModalOpen) {
          openPaymentModal();
        }
        return;
      }
      if (e.key === 'Escape' && !anyModalOpen) {
        if (searchInput) {
          setSearchInput('');
          setDebouncedSearch('');
        }
        focusSearchInput();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    anyModalOpen,
    cartItems.length,
    clearCart,
    focusSearchInput,
    openPaymentModal,
    paymentModalOpen,
    receiptModalOpen,
    searchInput,
  ]);

  const handleSaleSuccess = (sale: SaleDetail) => {
    setPaymentModalOpen(false);
    setCompletedSale(sale);
    setReceiptModalOpen(true);
    clearCart();
    void queryClient.invalidateQueries({ queryKey: ['pos', 'stock-levels'] });
    void queryClient.invalidateQueries({ queryKey: ['pos', 'bundle-availability'] });
    void queryClient.invalidateQueries({ queryKey: ['pos', 'customers'] });
  };

  const handleStartNewSale = () => {
    setReceiptModalOpen(false);
    setCompletedSale(null);
    setIdempotencyKey(generateIdempotencyKey());
    focusSearchInput();
  };

  const serialPickerItem = useMemo(
    () => cartItems.find((i) => i.productId === serialPickerProductId) ?? null,
    [cartItems, serialPickerProductId],
  );

  const currentShift = currentShiftQuery.data;
  const heldCartsCount = heldCartsCountQuery.data?.meta?.total ?? heldCartsCountQuery.data?.data.length ?? 0;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background">
      {/* Top POS Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b bg-card px-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" asChild>
            <Link to="/">
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">Back Office</span>
            </Link>
          </Button>

          <div className="hidden h-5 w-px bg-border sm:block" />

          <div className="flex items-center gap-2">
            <ShoppingCart className="h-4 w-4 text-primary" />
            <span className="text-sm font-bold">{tenant?.name ?? 'DokanDesk'} POS</span>
          </div>

          {branches.length > 0 ? (
            <div className="flex items-center gap-1.5">
              <Building2 className="hidden h-3.5 w-3.5 text-muted-foreground md:block" />
              <Select
                value={activeBranchId ?? undefined}
                onValueChange={(val) => setActiveBranchId(val)}
              >
                <SelectTrigger className="h-8 w-[150px] text-xs sm:w-[190px]">
                  <SelectValue placeholder="Select branch" />
                </SelectTrigger>
                <SelectContent>
                  {branches.map((branch) => (
                    <SelectItem key={branch.id} value={branch.id}>
                      {branch.name} ({branch.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}

          {canManageShift && activeBranchId ? (
            currentShift ? (
              <Badge variant="success" className="hidden gap-1 md:inline-flex">
                <Clock className="h-3 w-3" />
                Shift Open
              </Badge>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="hidden h-8 text-xs md:inline-flex"
                onClick={() => setShiftDialogOpen(true)}
              >
                <Clock className="h-3.5 w-3.5 text-amber-600" />
                Open Shift
              </Button>
            )
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setHeldListOpen(true)}
            disabled={!activeBranchId}
          >
            <PlayCircle className="h-4 w-4" />
            <span className="hidden sm:inline">Held</span>
            <Badge variant={heldCartsCount > 0 ? 'default' : 'secondary'} className="ml-0.5 px-1.5">
              {heldCartsCount}
            </Badge>
            <span className="hidden text-[10px] text-muted-foreground lg:inline">(F6)</span>
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShortcutsOpen(true)}
          >
            <Keyboard className="h-4 w-4" />
            <span className="hidden sm:inline">Shortcuts</span>
            <span className="hidden text-[10px] text-muted-foreground lg:inline">(F1)</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void setAppLanguage(currentLang === 'en' ? 'bn' : 'en')}
            aria-label="Toggle language"
          >
            <Languages className="h-4 w-4" />
            <span className="hidden sm:inline">{currentLang === 'en' ? 'বাংলা' : 'EN'}</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            aria-label={isDark ? 'Light mode' : 'Dark mode'}
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>

          <Badge variant="secondary" className="hidden text-xs md:inline-flex">
            {user?.name} · {user?.role}
          </Badge>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
        {/* LEFT PANE: Search / Barcode & Product Grid */}
        <section className="flex min-h-0 flex-col border-b bg-muted/20 lg:col-span-7 lg:border-b-0 lg:border-r">
          <div className="space-y-3 border-b bg-card p-3 sm:p-4">
            <div className="relative">
              <Barcode className="absolute left-3 top-3 h-4 w-4 text-primary" />
              <Input
                ref={searchInputRef}
                aria-label="Scan barcode or search products"
                placeholder="Scan barcode or search product by name, SKU... (F2)"
                className="h-10 pl-9 pr-20 text-sm"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                autoFocus
              />
              {searchInput ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedSearch('');
                    focusSearchInput();
                  }}
                  className="absolute right-12 top-2.5 rounded p-1 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              ) : null}
              <Search className="absolute right-3 top-3 h-4 w-4 text-muted-foreground" />
            </div>

            {/* Category Filter Pills */}
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              <Button
                type="button"
                variant={selectedCategoryId === 'all' ? 'default' : 'outline'}
                size="sm"
                className="h-7 shrink-0 text-xs"
                onClick={() => {
                  setSelectedCategoryId('all');
                  focusSearchInput();
                }}
              >
                All Categories
              </Button>
              {(categoriesQuery.data ?? []).map((cat) => (
                <Button
                  key={cat.id}
                  type="button"
                  variant={selectedCategoryId === cat.id ? 'default' : 'outline'}
                  size="sm"
                  className="h-7 shrink-0 text-xs"
                  onClick={() => {
                    setSelectedCategoryId(cat.id);
                    focusSearchInput();
                  }}
                >
                  {cat.name}
                </Button>
              ))}
            </div>
          </div>

          {/* Product Grid */}
          <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
            {scanningBarcode ? (
              <div className="mb-3 rounded-md border bg-primary/5 px-3 py-2 text-xs text-primary">
                Looking up barcode...
              </div>
            ) : null}

            {productsQuery.isLoading ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {Array.from({ length: 8 }).map((_, idx) => (
                  <Skeleton key={idx} className="h-28 w-full rounded-lg" />
                ))}
              </div>
            ) : products.length === 0 ? (
              <EmptyState
                icon={Package}
                title="No matching products"
                description="Try another product name, SKU, or barcode, or clear your category filter."
              />
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                {products.map((product) => {
                  const stockQty = canViewInventory ? stockByProduct.get(product.id) : undefined;
                  const outOfStock =
                    !allowNegativeStock && stockQty !== undefined && stockQty <= 0;

                  return (
                    <button
                      key={product.id}
                      type="button"
                      onClick={() => addProductToCart(product)}
                      className="group flex flex-col justify-between rounded-lg border bg-card p-3 text-left shadow-sm transition-all hover:border-primary hover:shadow focus:outline-none focus:ring-2 focus:ring-ring"
                    >
                      <div className="space-y-1">
                        <div className="flex items-start justify-between gap-1">
                          <p className="line-clamp-2 text-sm font-semibold leading-snug text-foreground group-hover:text-primary">
                            {product.name}
                          </p>
                          {product.isBundle ? (
                            <Badge variant="secondary" className="shrink-0 px-1 py-0 text-[10px]">
                              Bundle
                            </Badge>
                          ) : null}
                          {product.isSerialTracked ? (
                            <Badge variant="outline" className="shrink-0 px-1 py-0 text-[10px]">
                              Serial
                            </Badge>
                          ) : null}
                        </div>
                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                          {product.sku}
                          {product.barcode ? ` · ${product.barcode}` : ''}
                        </p>
                      </div>

                      <div className="mt-3 flex items-end justify-between gap-2">
                        <div>
                          <p className="text-sm font-bold text-foreground">
                            <MoneyDisplay paisa={product.sellingPricePaisa} />
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            per {product.unit.code}
                            {product.vatRatePercent > 0
                              ? ` · VAT ${product.vatRatePercent}%`
                              : ''}
                          </p>
                        </div>

                        {stockQty !== undefined ? (
                          <Badge
                            variant={
                              outOfStock
                                ? 'destructive'
                                : stockQty <= product.reorderLevel
                                  ? 'warning'
                                  : 'secondary'
                            }
                            className="px-1.5 py-0 text-[10px]"
                          >
                            {stockQty}
                          </Badge>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* RIGHT PANE: Customer, Cart Grid, Discounts & Checkout */}
        <section className="flex min-h-0 flex-col bg-card lg:col-span-5">
          {/* Customer Picker Bar */}
          <div className="flex items-center justify-between gap-2 border-b px-4 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <User className="h-4 w-4 shrink-0 text-primary" />
                <span className="truncate text-sm font-semibold">
                  {selectedCustomer ? selectedCustomer.name : 'Walk-in Customer'}
                </span>
                {selectedCustomer?.customer_group ? (
                  <Badge variant="secondary" className="text-[10px]">
                    {selectedCustomer.customer_group.name}
                  </Badge>
                ) : null}
                {selectedCustomer && selectedCustomer.current_due_paisa > 0 ? (
                  <Badge variant="warning" className="text-[10px]">
                    Due: <MoneyDisplay paisa={selectedCustomer.current_due_paisa} />
                  </Badge>
                ) : null}
              </div>
              {selectedCustomer ? (
                <p className="truncate text-xs text-muted-foreground">
                  {selectedCustomer.phone || 'No phone'}
                  {selectedCustomer.credit_limit_paisa !== null ? (
                    <>
                      {' '}
                      · Limit: <MoneyDisplay paisa={selectedCustomer.credit_limit_paisa} />
                    </>
                  ) : null}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">Press F4 to select or quick-add</p>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {selectedCustomer ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Reset to walk-in customer"
                  onClick={() => {
                    setSelectedCustomer(null);
                    focusSearchInput();
                  }}
                >
                  <X className="h-4 w-4" />
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setCustomerPickerOpen(true)}
              >
                {selectedCustomer ? 'Change (F4)' : 'Customer (F4)'}
              </Button>
            </div>
          </div>

          {/* Cart Items List */}
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-2">
            {cartItems.length === 0 ? (
              <div className="flex h-full min-h-[200px] flex-col items-center justify-center text-center">
                <ShoppingCart className="h-10 w-10 text-muted-foreground/40" />
                <p className="mt-2 text-sm font-medium text-foreground">Cart is empty</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Scan a barcode or click any product on the left to start billing.
                </p>
              </div>
            ) : (
              <div className="divide-y">
                {cartItems.map((item, idx) => {
                  const computedLine = totals?.lines[idx];
                  const isDiscountOpen = expandedDiscountKey === item.productId;

                  return (
                    <div key={item.productId} className="space-y-2 py-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-foreground">
                            {item.name}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                            <span>
                              {item.sku} · <MoneyDisplay paisa={item.unitPricePaisa} /> /{' '}
                              {item.unitCode}
                            </span>
                            {item.isBundle ? (
                              <Badge variant="outline" className="h-4 px-1 text-[10px]">
                                Bundle
                              </Badge>
                            ) : null}
                            {item.appliedPriceListName ? (
                              <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                                {item.appliedPriceListName}
                              </Badge>
                            ) : null}
                            {item.isSerialTracked ? (
                              <button
                                type="button"
                                onClick={() => setSerialPickerProductId(item.productId)}
                                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                  (item.serialNumbers?.length ?? 0) === item.quantity
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                    : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300'
                                }`}
                              >
                                <QrCode className="h-2.5 w-2.5" />
                                Serials {item.serialNumbers?.length ?? 0}/{item.quantity}
                              </button>
                            ) : null}
                          </div>
                          {item.isSerialTracked &&
                          item.serialNumbers &&
                          item.serialNumbers.length > 0 ? (
                            <div className="mt-1 flex flex-wrap gap-1">
                              {item.serialNumbers.map((sn) => (
                                <Badge key={sn} variant="outline" className="font-mono text-[10px]">
                                  {sn}
                                </Badge>
                              ))}
                            </div>
                          ) : null}
                        </div>

                        <div className="text-right">
                          <p className="text-sm font-semibold">
                            <MoneyDisplay paisa={computedLine?.lineTotalPaisa ?? item.unitPricePaisa} />
                          </p>
                          {computedLine && computedLine.promoDiscountPaisa > 0 ? (
                            <p className="text-[11px] text-primary">
                              -<MoneyDisplay paisa={computedLine.promoDiscountPaisa} /> promo
                            </p>
                          ) : null}
                          {computedLine && computedLine.manualLineDiscountPaisa > 0 ? (
                            <p className="text-[11px] text-emerald-700">
                              -<MoneyDisplay paisa={computedLine.manualLineDiscountPaisa} /> disc
                            </p>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="h-7 w-7"
                            aria-label={`Decrease quantity for ${item.name}`}
                            onClick={() => updateItemQuantity(item.productId, item.quantity - 1)}
                          >
                            <Minus className="h-3 w-3" />
                          </Button>
                          <Input
                            aria-label={`Quantity for ${item.name}`}
                            type="number"
                            min="0.001"
                            step="any"
                            className="h-7 w-16 px-1.5 text-center text-xs tabular-nums"
                            value={item.quantity}
                            onChange={(e) => {
                              const parsed = parseFloat(e.target.value);
                              if (!Number.isNaN(parsed)) {
                                updateItemQuantity(item.productId, parsed);
                              }
                            }}
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="h-7 w-7"
                            aria-label={`Increase quantity for ${item.name}`}
                            onClick={() => updateItemQuantity(item.productId, item.quantity + 1)}
                          >
                            <Plus className="h-3 w-3" />
                          </Button>
                        </div>

                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant={item.discount.mode !== 'NONE' ? 'secondary' : 'ghost'}
                            size="sm"
                            className="h-7 px-2 text-xs"
                            onClick={() =>
                              setExpandedDiscountKey(isDiscountOpen ? null : item.productId)
                            }
                          >
                            <Percent className="h-3 w-3" />
                            Line Disc
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            aria-label={`Remove ${item.name}`}
                            onClick={() => removeItem(item.productId)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </div>
                      </div>

                      {isDiscountOpen ? (
                        <div className="flex items-center gap-2 rounded-md border bg-muted/40 p-2">
                          <Select
                            value={item.discount.mode}
                            onValueChange={(val) =>
                              updateItemDiscount(
                                item.productId,
                                val as DiscountMode,
                                val === 'NONE' ? 0 : item.discount.value,
                              )
                            }
                          >
                            <SelectTrigger className="h-7 w-28 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="NONE">No Discount</SelectItem>
                              <SelectItem value="PERCENT">% Percent</SelectItem>
                              <SelectItem value="AMOUNT">Fixed Amt</SelectItem>
                            </SelectContent>
                          </Select>
                          {item.discount.mode !== 'NONE' ? (
                            <Input
                              aria-label={`Discount value for ${item.name}`}
                              type="number"
                              min="0"
                              max={item.discount.mode === 'PERCENT' ? 100 : undefined}
                              step="0.01"
                              className="h-7 flex-1 text-xs"
                              value={item.discount.value || ''}
                              onChange={(e) =>
                                updateItemDiscount(
                                  item.productId,
                                  item.discount.mode,
                                  Number(e.target.value || 0),
                                )
                              }
                            />
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Frequently Bought Together POS Suggestions */}
          {cartItems.length > 0 &&
          posSuggestionsQuery.data?.suggestions &&
          posSuggestionsQuery.data.suggestions.length > 0 ? (
            <div
              aria-label="Frequently bought together suggestions"
              className="shrink-0 border-t bg-primary/5 px-4 py-2"
            >
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-primary">
                <Sparkles className="h-3 w-3" />
                <span>Frequently Bought Together</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {posSuggestionsQuery.data.suggestions.map((sug) => (
                  <Button
                    key={sug.productId}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1 bg-background px-2 text-xs"
                    onClick={async () => {
                      const localMatch = products.find((p) => p.id === sug.productId);
                      if (localMatch) {
                        addProductToCart(localMatch);
                        return;
                      }
                      try {
                        const fetched = await catalogApi.getProduct(sug.productId);
                        addProductToCart(fetched);
                      } catch (err) {
                        toast.error(formatApiError(err, 'Failed to add suggested product'));
                      }
                    }}
                  >
                    <Plus className="h-3 w-3 text-primary" />
                    <span className="max-w-[130px] truncate">{sug.productName}</span>
                    <span className="text-[10px] text-muted-foreground tabular-nums">
                      <MoneyDisplay paisa={sug.sellingPricePaisa} />
                    </span>
                  </Button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Order Discount, Summary & Action Buttons */}
          <div className="shrink-0 space-y-3 border-t bg-muted/20 p-4">
            {/* Order-level Discount Control */}
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs font-medium text-muted-foreground">Order Discount</Label>
              <div className="flex items-center gap-1.5">
                <Select
                  value={orderDiscount.mode}
                  onValueChange={(val) =>
                    setOrderDiscount({
                      mode: val as DiscountMode,
                      value: val === 'NONE' ? 0 : orderDiscount.value,
                    })
                  }
                  disabled={cartItems.length === 0}
                >
                  <SelectTrigger aria-label="Order discount type" className="h-8 w-28 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="NONE">None</SelectItem>
                    <SelectItem value="PERCENT">% Percent</SelectItem>
                    <SelectItem value="AMOUNT">Fixed Amt</SelectItem>
                  </SelectContent>
                </Select>

                {orderDiscount.mode !== 'NONE' ? (
                  <Input
                    aria-label="Order discount value"
                    type="number"
                    min="0"
                    max={orderDiscount.mode === 'PERCENT' ? 100 : undefined}
                    step="0.01"
                    className="h-8 w-24 text-right text-xs"
                    value={orderDiscount.value || ''}
                    onChange={(e) =>
                      setOrderDiscount({
                        mode: orderDiscount.mode,
                        value: Math.max(0, Number(e.target.value || 0)),
                      })
                    }
                  />
                ) : null}
              </div>
            </div>

            {promoPreview && promoPreview.appliedPromotions.length > 0 ? (
              <div
                aria-label="Applied promotions"
                className="space-y-1 rounded-md border border-primary/30 bg-primary/5 px-2.5 py-2 text-xs"
              >
                <div className="flex items-center justify-between font-semibold text-primary">
                  <span className="flex items-center gap-1">
                    <Sparkles className="h-3.5 w-3.5" />
                    Applied Promotions
                  </span>
                  <span className="tabular-nums">
                    -<MoneyDisplay paisa={promoPreview.totalPromoDiscountPaisa} />
                  </span>
                </div>
                <div className="space-y-0.5 text-[11px] text-muted-foreground">
                  {promoPreview.appliedPromotions.map((ap) => (
                    <div key={ap.promotionId} className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        {ap.name}
                        {ap.code ? ` (${ap.code})` : ''}
                      </span>
                      <span className="shrink-0 tabular-nums text-foreground">
                        -<MoneyDisplay paisa={ap.discountPaisa} />
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {discountExceedsCashierLimit ? (
              <div className="flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Discount ({totals?.effectiveManualDiscountPercent.toFixed(1)}%) exceeds cashier limit (
                  {cashierMaxDiscountPercent}%). Manager PIN required at payment.
                </span>
              </div>
            ) : null}

            {/* Totals Breakdown */}
            <div className="space-y-1 text-sm">
              <div className="flex justify-between text-muted-foreground">
                <span>Subtotal</span>
                <MoneyDisplay paisa={totals?.subtotalPaisa ?? 0} />
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Discounts</span>
                <span className="tabular-nums text-emerald-700">
                  -<MoneyDisplay paisa={totals?.totalDiscountPaisa ?? 0} />
                </span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>VAT</span>
                <MoneyDisplay paisa={totals?.vatPaisa ?? 0} />
              </div>
              <div className="flex items-baseline justify-between border-t pt-2">
                <span className="text-base font-bold">Total</span>
                <span className="text-2xl font-extrabold text-primary">
                  <MoneyDisplay paisa={totals?.totalPaisa ?? 0} />
                </span>
              </div>
            </div>

            {/* Bottom Actions */}
            <div className="grid grid-cols-4 gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={clearCart}
                disabled={cartItems.length === 0}
                title="Clear cart (F8)"
              >
                <Trash2 className="h-4 w-4" />
                <span className="hidden sm:inline">Clear</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setHoldDialogOpen(true)}
                disabled={cartItems.length === 0 || !activeBranchId}
                title="Hold cart (F7)"
              >
                <PauseCircle className="h-4 w-4" />
                <span className="hidden sm:inline">Hold</span>
              </Button>
              <Button
                type="button"
                size="lg"
                className="col-span-2 font-semibold"
                onClick={openPaymentModal}
                disabled={cartItems.length === 0 || !activeBranchId}
              >
                <CreditCard className="h-4 w-4" />
                Pay & Checkout (F9)
              </Button>
            </div>
          </div>
        </section>
      </div>

      {/* Modals */}
      <ShortcutsHelpDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />

      <CustomerPickerDialog
        open={customerPickerOpen}
        onOpenChange={setCustomerPickerOpen}
        selectedCustomer={selectedCustomer}
        onSelectCustomer={(cust) => {
          setSelectedCustomer(cust);
        }}
      />

      {activeBranchId ? (
        <>
          <HoldCartDialog
            open={holdDialogOpen}
            onOpenChange={setHoldDialogOpen}
            branchId={activeBranchId}
            customerId={selectedCustomer?.id ?? null}
            items={cartItems}
            orderDiscount={orderDiscount}
            onHeldSuccess={clearCart}
          />

          <HeldCartsListDialog
            open={heldListOpen}
            onOpenChange={setHeldListOpen}
            branchId={activeBranchId}
            knownProducts={products}
            hasActiveItems={cartItems.length > 0}
            onResumeCart={(restored) => {
              setCartItems(restored.items);
              setOrderDiscount(restored.orderDiscount);
              setSelectedCustomer(restored.customer);
            }}
          />

          <OpenShiftDialog
            open={shiftDialogOpen}
            onOpenChange={setShiftDialogOpen}
            branchId={activeBranchId}
          />

          <PaymentModal
            open={paymentModalOpen}
            onOpenChange={setPaymentModalOpen}
            branchId={activeBranchId}
            shiftId={currentShift?.id ?? null}
            customer={selectedCustomer}
            onOpenCustomerPicker={() => setCustomerPickerOpen(true)}
            onOpenShiftModal={() => setShiftDialogOpen(true)}
            items={cartItems}
            orderDiscount={orderDiscount}
            totals={totals}
            cashierMaxDiscountPercent={cashierMaxDiscountPercent}
            idempotencyKey={idempotencyKey}
            onSaleSuccess={handleSaleSuccess}
          />
        </>
      ) : null}

      <ReceiptModal
        open={receiptModalOpen}
        onOpenChange={setReceiptModalOpen}
        sale={completedSale}
        onStartNewSale={handleStartNewSale}
      />

      {activeBranchId && serialPickerItem ? (
        <SerialPickerDialog
          open={Boolean(serialPickerItem)}
          onOpenChange={(open) => {
            if (!open) {
              setSerialPickerProductId(null);
              focusSearchInput();
            }
          }}
          branchId={activeBranchId}
          productId={serialPickerItem.productId}
          productName={serialPickerItem.name}
          requiredQty={Math.max(1, Math.round(serialPickerItem.quantity))}
          selectedSerials={serialPickerItem.serialNumbers ?? []}
          onConfirm={(serials) => {
            setCartItems((prev) =>
              prev.map((i) =>
                i.productId === serialPickerItem.productId
                  ? { ...i, serialNumbers: serials }
                  : i,
              ),
            );
          }}
        />
      ) : null}
    </div>
  );
}
