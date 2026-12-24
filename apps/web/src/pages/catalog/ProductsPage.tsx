import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table';
import { Permission, fromPaisa, toPaisa } from '@dokandesk/shared';
import {
  Eye,
  ImagePlus,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { catalogApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { formatDateTime } from '@/lib/utils';
import type { ProductListItem } from '@/lib/types';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { PaginationControls } from '@/components/shared/pagination-controls';
import { MoneyDisplay } from '@/components/shared/money-display';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const productFormSchema = z.object({
  name: z.string().trim().min(2, 'Product name must be at least 2 characters').max(191),
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, 'SKU is required')
    .max(64)
    .regex(/^[A-Z0-9_-]+$/, 'SKU must be uppercase alphanumeric with - or _'),
  barcode: z.string().trim().max(64).optional(),
  description: z.string().trim().max(1000).optional(),
  categoryId: z.string().optional(),
  brandId: z.string().optional(),
  unitId: z.string().uuid('Select a unit'),
  costPrice: z.coerce.number().min(0, 'Cost price cannot be negative'),
  sellingPrice: z.coerce.number().min(0, 'Selling price cannot be negative'),
  mrp: z.union([z.coerce.number().min(0), z.literal('')]).optional(),
  vatRatePercent: z.coerce.number().min(0).max(100).default(0),
  reorderLevel: z.coerce.number().min(0).default(0),
  isSerialTracked: z.boolean().default(false),
  warrantyMonths: z.coerce.number().int().min(0).max(120).default(0),
  warrantyTerms: z.string().trim().max(2000).optional(),
  isActive: z.boolean().default(true),
  priceChangeReason: z.string().trim().max(255).optional(),
});

type ProductFormValues = z.infer<typeof productFormSchema>;

export function ProductsPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission(Permission.CATALOG_MANAGE);
  const canViewPricing = hasPermission(Permission.CATALOG_PRICING_VIEW);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryId, setCategoryId] = useState<string>('all');
  const [brandId, setBrandId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductListItem | null>(null);
  const [detailProductId, setDetailProductId] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const productsQuery = useQuery({
    queryKey: [
      'catalog',
      'products',
      { debouncedSearch, categoryId, brandId, statusFilter, page },
    ],
    queryFn: () =>
      catalogApi.listProducts({
        search: debouncedSearch || undefined,
        categoryId: categoryId === 'all' ? undefined : categoryId,
        brandId: brandId === 'all' ? undefined : brandId,
        isActive: statusFilter === 'all' ? undefined : statusFilter === 'active',
        page,
        limit: 20,
      }),
  });

  const categoriesQuery = useQuery({
    queryKey: ['catalog', 'categories'],
    queryFn: () => catalogApi.listCategories(),
  });

  const brandsQuery = useQuery({
    queryKey: ['catalog', 'brands'],
    queryFn: () => catalogApi.listBrands(),
  });

  const unitsQuery = useQuery({
    queryKey: ['catalog', 'units'],
    queryFn: () => catalogApi.listUnits(),
  });

  const detailQuery = useQuery({
    queryKey: ['catalog', 'product', detailProductId],
    queryFn: () => catalogApi.getProduct(detailProductId!),
    enabled: Boolean(detailProductId),
  });

  const form = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    defaultValues: {
      name: '',
      sku: '',
      barcode: '',
      description: '',
      categoryId: 'none',
      brandId: 'none',
      unitId: '',
      costPrice: 0,
      sellingPrice: 0,
      mrp: '',
      vatRatePercent: 0,
      reorderLevel: 0,
      isSerialTracked: false,
      warrantyMonths: 0,
      warrantyTerms: '',
      isActive: true,
      priceChangeReason: '',
    },
  });

  const openCreateModal = () => {
    setEditingProduct(null);
    const defaultUnitId = unitsQuery.data?.[0]?.id ?? '';
    form.reset({
      name: '',
      sku: '',
      barcode: '',
      description: '',
      categoryId: 'none',
      brandId: 'none',
      unitId: defaultUnitId,
      costPrice: 0,
      sellingPrice: 0,
      mrp: '',
      vatRatePercent: 0,
      reorderLevel: 5,
      isSerialTracked: false,
      warrantyMonths: 0,
      warrantyTerms: '',
      isActive: true,
      priceChangeReason: '',
    });
    setFormOpen(true);
  };

  const openEditModal = (product: ProductListItem) => {
    setEditingProduct(product);
    form.reset({
      name: product.name,
      sku: product.sku,
      barcode: product.barcode ?? '',
      description: product.description ?? '',
      categoryId: product.category?.id ?? 'none',
      brandId: product.brand?.id ?? 'none',
      unitId: product.unit.id,
      costPrice: fromPaisa(product.costPricePaisa),
      sellingPrice: fromPaisa(product.sellingPricePaisa),
      mrp: product.mrpPaisa !== null ? fromPaisa(product.mrpPaisa) : '',
      vatRatePercent: product.vatRatePercent,
      reorderLevel: product.reorderLevel,
      isSerialTracked: Boolean(product.isSerialTracked),
      warrantyMonths: product.warrantyMonths ?? 0,
      warrantyTerms: product.warrantyTerms ?? '',
      isActive: product.isActive,
      priceChangeReason: '',
    });
    setFormOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async (values: ProductFormValues) => {
      const payload = {
        name: values.name,
        sku: values.sku.toUpperCase(),
        barcode: values.barcode || undefined,
        description: values.description || undefined,
        categoryId: values.categoryId && values.categoryId !== 'none' ? values.categoryId : undefined,
        brandId: values.brandId && values.brandId !== 'none' ? values.brandId : undefined,
        unitId: values.unitId,
        costPricePaisa: toPaisa(values.costPrice),
        sellingPricePaisa: toPaisa(values.sellingPrice),
        mrpPaisa:
          values.mrp !== '' && values.mrp !== undefined ? toPaisa(values.mrp) : undefined,
        vatRatePercent: values.vatRatePercent,
        reorderLevel: values.reorderLevel,
        isSerialTracked: values.isSerialTracked,
        warrantyMonths: values.warrantyMonths,
        warrantyTerms: values.warrantyTerms || undefined,
        isActive: values.isActive,
      };

      if (editingProduct) {
        return catalogApi.updateProduct(editingProduct.id, {
          ...payload,
          barcode: values.barcode ? values.barcode : null,
          description: values.description ? values.description : null,
          categoryId: values.categoryId && values.categoryId !== 'none' ? values.categoryId : null,
          brandId: values.brandId && values.brandId !== 'none' ? values.brandId : null,
          mrpPaisa: values.mrp !== '' && values.mrp !== undefined ? toPaisa(values.mrp) : null,
          warrantyTerms: values.warrantyTerms ? values.warrantyTerms : null,
          priceChangeReason: values.priceChangeReason || undefined,
        });
      }

      return catalogApi.createProduct(payload);
    },
    onSuccess: () => {
      toast.success(editingProduct ? 'Product updated' : 'Product created');
      setFormOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['catalog', 'products'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to save product'));
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: (id: string) => catalogApi.deleteProduct(id),
    onSuccess: () => {
      toast.success('Product deactivated');
      void queryClient.invalidateQueries({ queryKey: ['catalog', 'products'] });
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to deactivate product'));
    },
  });

  const uploadImageMutation = useMutation({
    mutationFn: (vars: { id: string; filename: string; mimetype: string; base64Data: string }) =>
      catalogApi.uploadProductImage(vars.id, {
        filename: vars.filename,
        mimetype: vars.mimetype,
        base64Data: vars.base64Data,
      }),
    onSuccess: () => {
      toast.success('Product image uploaded');
      void queryClient.invalidateQueries({ queryKey: ['catalog', 'product', detailProductId] });
      void queryClient.invalidateQueries({ queryKey: ['catalog', 'products'] });
    },
    onError: (err) => {
      toast.error(formatApiError(err, 'Failed to upload image'));
    },
  });

  const handleImageFile = (file: File | undefined) => {
    if (!file || !detailProductId) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toast.error('Only JPEG, PNG, or WebP images are supported');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64Data = result.includes(',') ? result.split(',')[1] : result;
      uploadImageMutation.mutate({
        id: detailProductId,
        filename: file.name,
        mimetype: file.type,
        base64Data,
      });
    };
    reader.readAsDataURL(file);
  };

  const columns: ColumnDef<ProductListItem>[] = [
    {
      header: 'Product',
      cell: ({ row }) => {
        const p = row.original;
        return (
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="font-medium text-foreground">{p.name}</p>
              {p.isSerialTracked ? (
                <Badge variant="outline" className="text-[10px]">
                  Serial/IMEI
                </Badge>
              ) : null}
              {p.warrantyMonths && p.warrantyMonths > 0 ? (
                <Badge variant="secondary" className="text-[10px]">
                  {p.warrantyMonths}m Warranty
                </Badge>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">
              SKU: {p.sku}
              {p.barcode ? ` · Barcode: ${p.barcode}` : ''}
            </p>
          </div>
        );
      },
    },
    {
      header: 'Category / Brand',
      cell: ({ row }) => {
        const p = row.original;
        return (
          <div className="text-xs">
            <p className="text-foreground">{p.category?.name ?? 'Uncategorized'}</p>
            <p className="text-muted-foreground">{p.brand?.name ?? 'No brand'}</p>
          </div>
        );
      },
    },
    {
      header: 'Unit',
      cell: ({ row }) => <span className="text-xs uppercase">{row.original.unit.code}</span>,
    },
    ...(canViewPricing
      ? ([
          {
            header: 'Cost',
            cell: ({ row }) => <MoneyDisplay paisa={row.original.costPricePaisa} />,
          },
          {
            header: 'Selling Price',
            cell: ({ row }) => (
              <MoneyDisplay paisa={row.original.sellingPricePaisa} className="font-semibold" />
            ),
          },
        ] as ColumnDef<ProductListItem>[])
      : []),
    {
      header: 'VAT / Reorder',
      cell: ({ row }) => (
        <div className="text-xs tabular-nums">
          <p>{row.original.vatRatePercent}% VAT</p>
          <p className="text-muted-foreground">Min {row.original.reorderLevel}</p>
        </div>
      ),
    },
    {
      header: 'Status',
      cell: ({ row }) => (
        <Badge variant={row.original.isActive ? 'success' : 'secondary'}>
          {row.original.isActive ? 'Active' : 'Inactive'}
        </Badge>
      ),
    },
    {
      header: 'Actions',
      cell: ({ row }) => {
        const p = row.original;
        return (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setDetailProductId(p.id)}
              title="View details & price history"
            >
              <Eye className="h-4 w-4" />
            </Button>
            {canManage ? (
              <>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => openEditModal(p)}
                  title="Edit product"
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                {p.isActive ? (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => deactivateMutation.mutate(p.id)}
                    title="Deactivate product"
                    className="text-destructive hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        );
      },
    },
  ];

  const products = productsQuery.data?.products ?? [];
  const table = useReactTable({
    data: products,
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Products"
        description="Manage SKUs, barcodes, units, tax rates, and pricing in integer paisa."
        actions={
          canManage ? (
            <Button
              onClick={openCreateModal}
              disabled={!unitsQuery.data || unitsQuery.data.length === 0}
              title={
                !unitsQuery.data?.length
                  ? 'Create a unit first under Categories & Units'
                  : undefined
              }
            >
              <Plus className="h-4 w-4" />
              Add Product
            </Button>
          ) : null
        }
      />

      {canManage && unitsQuery.isSuccess && unitsQuery.data.length === 0 ? (
        <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          No units exist yet. Create at least one unit (e.g., pcs, kg) under{' '}
          <span className="font-semibold">Categories & Units</span> before adding products manually,
          or use CSV Import.
        </div>
      ) : null}

      {/* Filters */}
      <div className="grid gap-3 rounded-lg border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search name, SKU, barcode..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="pl-9"
          />
        </div>

        <Select
          value={categoryId}
          onValueChange={(val) => {
            setCategoryId(val);
            setPage(1);
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder="All Categories" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            {categoriesQuery.data?.map((cat) => (
              <SelectItem key={cat.id} value={cat.id}>
                {cat.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={brandId}
          onValueChange={(val) => {
            setBrandId(val);
            setPage(1);
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder="All Brands" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Brands</SelectItem>
            {brandsQuery.data?.map((brand) => (
              <SelectItem key={brand.id} value={brand.id}>
                {brand.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={statusFilter}
          onValueChange={(val: 'all' | 'active' | 'inactive') => {
            setStatusFilter(val);
            setPage(1);
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="active">Active Only</SelectItem>
            <SelectItem value="inactive">Inactive Only</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Table */}
      {productsQuery.isLoading ? (
        <TableSkeleton rows={6} columns={canViewPricing ? 7 : 5} />
      ) : products.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No products found"
          description={
            debouncedSearch || categoryId !== 'all' || brandId !== 'all'
              ? 'Try adjusting your search or filter criteria.'
              : 'Create your first product or import products from CSV.'
          }
          action={
            canManage && unitsQuery.data && unitsQuery.data.length > 0 ? (
              <Button onClick={openCreateModal}>
                <Plus className="h-4 w-4" />
                Add Product
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="rounded-lg border bg-card p-4">
          <Table>
            <TableHeader>
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <TableHead key={header.id}>
                      {flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  ))}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {table.getRowModel().rows.map((row) => (
                <TableRow key={row.id}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="mt-4">
            <PaginationControls meta={productsQuery.data?.meta} onPageChange={setPage} />
          </div>
        </div>
      )}

      {/* Create / Edit Dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingProduct ? 'Edit Product' : 'Add Product'}</DialogTitle>
            <DialogDescription>
              Prices are entered in major currency units and stored cleanly as integer paisa.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))}
            className="space-y-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="prod-name">Product Name</Label>
                <Input id="prod-name" {...form.register('name')} />
                {form.formState.errors.name ? (
                  <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prod-sku">SKU</Label>
                <Input id="prod-sku" placeholder="RICE-5KG" {...form.register('sku')} />
                {form.formState.errors.sku ? (
                  <p className="text-xs text-destructive">{form.formState.errors.sku.message}</p>
                ) : null}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="prod-barcode">Barcode</Label>
                <Input id="prod-barcode" {...form.register('barcode')} />
              </div>

              <div className="space-y-1.5">
                <Label>Unit</Label>
                <Select
                  value={form.watch('unitId')}
                  onValueChange={(val) => form.setValue('unitId', val)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select unit" />
                  </SelectTrigger>
                  <SelectContent>
                    {unitsQuery.data?.map((unit) => (
                      <SelectItem key={unit.id} value={unit.id}>
                        {unit.name} ({unit.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {form.formState.errors.unitId ? (
                  <p className="text-xs text-destructive">
                    {form.formState.errors.unitId.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label>Category</Label>
                <Select
                  value={form.watch('categoryId') || 'none'}
                  onValueChange={(val) => form.setValue('categoryId', val)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Uncategorized</SelectItem>
                    {categoriesQuery.data?.map((cat) => (
                      <SelectItem key={cat.id} value={cat.id}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-4">
              <div className="space-y-1.5">
                <Label>Brand</Label>
                <Select
                  value={form.watch('brandId') || 'none'}
                  onValueChange={(val) => form.setValue('brandId', val)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="None" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No Brand</SelectItem>
                    {brandsQuery.data?.map((brand) => (
                      <SelectItem key={brand.id} value={brand.id}>
                        {brand.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="costPrice">Cost Price</Label>
                <Input
                  id="costPrice"
                  type="number"
                  step="0.01"
                  min="0"
                  {...form.register('costPrice')}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sellingPrice">Selling Price</Label>
                <Input
                  id="sellingPrice"
                  type="number"
                  step="0.01"
                  min="0"
                  {...form.register('sellingPrice')}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="mrp">MRP (optional)</Label>
                <Input id="mrp" type="number" step="0.01" min="0" {...form.register('mrp')} />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="vatRatePercent">VAT (%)</Label>
                <Input
                  id="vatRatePercent"
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  {...form.register('vatRatePercent')}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reorderLevel">Reorder Level</Label>
                <Input
                  id="reorderLevel"
                  type="number"
                  step="0.001"
                  min="0"
                  {...form.register('reorderLevel')}
                />
              </div>
            </div>

            {editingProduct ? (
              <div className="space-y-1.5">
                <Label htmlFor="priceChangeReason">Price Change Reason (optional)</Label>
                <Input
                  id="priceChangeReason"
                  placeholder="Supplier price update"
                  {...form.register('priceChangeReason')}
                />
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="description">Description</Label>
              <Textarea id="description" rows={2} {...form.register('description')} />
            </div>

            <div className="grid gap-3 rounded-md border p-3 sm:grid-cols-2">
              <div className="flex items-center justify-between gap-2 sm:col-span-2">
                <div>
                  <Label htmlFor="isSerialTracked">Serial / IMEI Tracking</Label>
                  <p className="text-xs text-muted-foreground">
                    Require capturing unique serial/IMEI numbers on purchase and POS sale.
                  </p>
                </div>
                <Switch
                  id="isSerialTracked"
                  checked={form.watch('isSerialTracked')}
                  onCheckedChange={(checked) => form.setValue('isSerialTracked', checked)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="warrantyMonths">Warranty Policy (Months)</Label>
                <Input
                  id="warrantyMonths"
                  type="number"
                  min="0"
                  max="120"
                  step="1"
                  {...form.register('warrantyMonths')}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="warrantyTerms">Warranty Terms (optional)</Label>
                <Input
                  id="warrantyTerms"
                  placeholder="e.g. Manufacturer defects only"
                  {...form.register('warrantyTerms')}
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-md border p-3">
              <div>
                <Label htmlFor="isActive">Active Product</Label>
                <p className="text-xs text-muted-foreground">
                  Inactive products are hidden from POS search.
                </p>
              </div>
              <Switch
                id="isActive"
                checked={form.watch('isActive')}
                onCheckedChange={(checked) => form.setValue('isActive', checked)}
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {saveMutation.isPending
                  ? 'Saving...'
                  : editingProduct
                    ? 'Save Changes'
                    : 'Create Product'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Product Detail + Price History + Image Upload Dialog */}
      <Dialog
        open={Boolean(detailProductId)}
        onOpenChange={(open) => {
          if (!open) setDetailProductId(null);
        }}
      >
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{detailQuery.data?.name || 'Product Details'}</DialogTitle>
            <DialogDescription>
              SKU: {detailQuery.data?.sku || '...'}
              {detailQuery.data?.barcode ? ` · Barcode: ${detailQuery.data.barcode}` : ''}
            </DialogDescription>
          </DialogHeader>

          {detailQuery.isLoading ? (
            <TableSkeleton rows={3} columns={4} />
          ) : detailQuery.data ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border p-4">
                <div className="space-y-1 text-sm">
                  <p>
                    <span className="text-muted-foreground">Unit:</span>{' '}
                    {detailQuery.data.unit.name} ({detailQuery.data.unit.code})
                  </p>
                  <p>
                    <span className="text-muted-foreground">Category:</span>{' '}
                    {detailQuery.data.category?.name ?? 'Uncategorized'} ·{' '}
                    <span className="text-muted-foreground">Brand:</span>{' '}
                    {detailQuery.data.brand?.name ?? 'None'}
                  </p>
                  {canViewPricing ? (
                    <p>
                      <span className="text-muted-foreground">Cost:</span>{' '}
                      <MoneyDisplay paisa={detailQuery.data.costPricePaisa} /> ·{' '}
                      <span className="text-muted-foreground">Selling:</span>{' '}
                      <MoneyDisplay
                        paisa={detailQuery.data.sellingPricePaisa}
                        className="font-semibold"
                      />
                    </p>
                  ) : null}
                </div>

                {canManage ? (
                  <label className="cursor-pointer">
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => handleImageFile(e.target.files?.[0])}
                    />
                    <span className="inline-flex h-9 items-center gap-2 rounded-md border px-3 text-xs font-medium hover:bg-accent">
                      <ImagePlus className="h-4 w-4" />
                      {uploadImageMutation.isPending ? 'Uploading...' : 'Upload Image'}
                    </span>
                  </label>
                ) : null}
              </div>

              <div>
                <h4 className="mb-2 text-sm font-semibold">Recent Price History</h4>
                {detailQuery.data.priceHistory.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No price changes recorded.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead>Cost</TableHead>
                        <TableHead>Selling</TableHead>
                        <TableHead>Reason</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {detailQuery.data.priceHistory.map((ph) => (
                        <TableRow key={ph.id}>
                          <TableCell className="text-xs">{formatDateTime(ph.createdAt)}</TableCell>
                          <TableCell className="text-xs">
                            <MoneyDisplay paisa={ph.oldCostPricePaisa} /> →{' '}
                            <MoneyDisplay paisa={ph.newCostPricePaisa} />
                          </TableCell>
                          <TableCell className="text-xs">
                            <MoneyDisplay paisa={ph.oldSellingPricePaisa} /> →{' '}
                            <MoneyDisplay paisa={ph.newSellingPricePaisa} />
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {ph.changeReason || '—'}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
