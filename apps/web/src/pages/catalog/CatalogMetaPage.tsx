import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Permission } from '@dokandesk/shared';
import { Plus, Ruler, Tag, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { catalogApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { TableSkeleton } from '@/components/shared/table-skeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';

export function CatalogMetaPage() {
  const { hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission(Permission.CATALOG_MANAGE);

  const [catName, setCatName] = useState('');
  const [catParentId, setCatParentId] = useState('none');
  const [brandName, setBrandName] = useState('');
  const [unitName, setUnitName] = useState('');
  const [unitCode, setUnitCode] = useState('');
  const [fromUnitId, setFromUnitId] = useState('');
  const [toUnitId, setToUnitId] = useState('');
  const [multiplier, setMultiplier] = useState('12');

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

  const createCategory = useMutation({
    mutationFn: () =>
      catalogApi.createCategory({
        name: catName.trim(),
        parentId: catParentId === 'none' ? undefined : catParentId,
      }),
    onSuccess: () => {
      toast.success('Category created');
      setCatName('');
      setCatParentId('none');
      void queryClient.invalidateQueries({ queryKey: ['catalog', 'categories'] });
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const deleteCategory = useMutation({
    mutationFn: (id: string) => catalogApi.deleteCategory(id),
    onSuccess: () => {
      toast.success('Category deleted');
      void queryClient.invalidateQueries({ queryKey: ['catalog', 'categories'] });
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const createBrand = useMutation({
    mutationFn: () => catalogApi.createBrand({ name: brandName.trim() }),
    onSuccess: () => {
      toast.success('Brand created');
      setBrandName('');
      void queryClient.invalidateQueries({ queryKey: ['catalog', 'brands'] });
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const deleteBrand = useMutation({
    mutationFn: (id: string) => catalogApi.deleteBrand(id),
    onSuccess: () => {
      toast.success('Brand deleted');
      void queryClient.invalidateQueries({ queryKey: ['catalog', 'brands'] });
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const createUnit = useMutation({
    mutationFn: () =>
      catalogApi.createUnit({
        name: unitName.trim(),
        code: unitCode.trim().toLowerCase(),
      }),
    onSuccess: () => {
      toast.success('Unit created');
      setUnitName('');
      setUnitCode('');
      void queryClient.invalidateQueries({ queryKey: ['catalog', 'units'] });
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const createConversion = useMutation({
    mutationFn: () =>
      catalogApi.createUnitConversion({
        fromUnitId,
        toUnitId,
        multiplier: Number(multiplier),
      }),
    onSuccess: () => {
      toast.success('Unit conversion saved');
      void queryClient.invalidateQueries({ queryKey: ['catalog', 'units'] });
    },
    onError: (err) => toast.error(formatApiError(err)),
  });

  const categories = categoriesQuery.data ?? [];
  const brands = brandsQuery.data ?? [];
  const units = unitsQuery.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Categories, Brands & Units"
        description="Organize your product catalog hierarchy and measurement units."
      />

      <Tabs defaultValue="categories">
        <TabsList>
          <TabsTrigger value="categories">Categories ({categories.length})</TabsTrigger>
          <TabsTrigger value="brands">Brands ({brands.length})</TabsTrigger>
          <TabsTrigger value="units">Units & Conversions ({units.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="categories" className="space-y-4">
          {canManage ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Add Category</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (catName.trim()) createCategory.mutate();
                  }}
                  className="flex flex-col gap-3 sm:flex-row sm:items-end"
                >
                  <div className="flex-1 space-y-1.5">
                    <Label htmlFor="catName">Name</Label>
                    <Input
                      id="catName"
                      placeholder="Groceries"
                      value={catName}
                      onChange={(e) => setCatName(e.target.value)}
                    />
                  </div>
                  <div className="w-full space-y-1.5 sm:w-60">
                    <Label>Parent Category</Label>
                    <Select value={catParentId} onValueChange={setCatParentId}>
                      <SelectTrigger>
                        <SelectValue placeholder="None (Top-level)" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">None (Top-level)</SelectItem>
                        {categories.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <Button type="submit" disabled={!catName.trim() || createCategory.isPending}>
                    <Plus className="h-4 w-4" />
                    Add Category
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          {categoriesQuery.isLoading ? (
            <TableSkeleton rows={4} columns={3} />
          ) : categories.length === 0 ? (
            <EmptyState
              icon={Tag}
              title="No categories yet"
              description="Add categories to group products on reports and filters."
            />
          ) : (
            <Card className="p-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Parent</TableHead>
                    <TableHead>Subcategories</TableHead>
                    {canManage ? <TableHead className="w-20">Actions</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {categories.map((cat) => {
                    const parent = categories.find((c) => c.id === cat.parent_id);
                    return (
                      <TableRow key={cat.id}>
                        <TableCell className="font-medium">{cat.name}</TableCell>
                        <TableCell className="text-muted-foreground">
                          {parent?.name ?? 'Top-level'}
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary">{cat.children?.length ?? 0}</Badge>
                        </TableCell>
                        {canManage ? (
                          <TableCell>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => deleteCategory.mutate(cat.id)}
                              className="text-destructive hover:text-destructive"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="brands" className="space-y-4">
          {canManage ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Add Brand</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (brandName.trim()) createBrand.mutate();
                  }}
                  className="flex flex-col gap-3 sm:flex-row sm:items-end"
                >
                  <div className="flex-1 space-y-1.5">
                    <Label htmlFor="brandName">Brand Name</Label>
                    <Input
                      id="brandName"
                      placeholder="FreshCo"
                      value={brandName}
                      onChange={(e) => setBrandName(e.target.value)}
                    />
                  </div>
                  <Button type="submit" disabled={!brandName.trim() || createBrand.isPending}>
                    <Plus className="h-4 w-4" />
                    Add Brand
                  </Button>
                </form>
              </CardContent>
            </Card>
          ) : null}

          {brandsQuery.isLoading ? (
            <TableSkeleton rows={4} columns={2} />
          ) : brands.length === 0 ? (
            <EmptyState
              icon={Tag}
              title="No brands yet"
              description="Create brands to filter and organize inventory."
            />
          ) : (
            <Card className="p-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Brand Name</TableHead>
                    {canManage ? <TableHead className="w-20">Actions</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {brands.map((brand) => (
                    <TableRow key={brand.id}>
                      <TableCell className="font-medium">{brand.name}</TableCell>
                      {canManage ? (
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => deleteBrand.mutate(brand.id)}
                            className="text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="units" className="space-y-4">
          {canManage ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Add Measurement Unit</CardTitle>
                  <CardDescription>Examples: Piece (pcs), Kilogram (kg), Litre (ltr)</CardDescription>
                </CardHeader>
                <CardContent>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (unitName.trim() && unitCode.trim()) createUnit.mutate();
                    }}
                    className="grid gap-3 sm:grid-cols-3 sm:items-end"
                  >
                    <div className="space-y-1.5">
                      <Label htmlFor="unitName">Name</Label>
                      <Input
                        id="unitName"
                        placeholder="Piece"
                        value={unitName}
                        onChange={(e) => setUnitName(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="unitCode">Code</Label>
                      <Input
                        id="unitCode"
                        placeholder="pcs"
                        value={unitCode}
                        onChange={(e) => setUnitCode(e.target.value)}
                      />
                    </div>
                    <Button
                      type="submit"
                      disabled={!unitName.trim() || !unitCode.trim() || createUnit.isPending}
                    >
                      <Plus className="h-4 w-4" />
                      Add Unit
                    </Button>
                  </form>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Unit Conversion Rule</CardTitle>
                  <CardDescription>Define e.g. 1 dozen = 12 pcs</CardDescription>
                </CardHeader>
                <CardContent>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (fromUnitId && toUnitId && Number(multiplier) > 0) {
                        createConversion.mutate();
                      }
                    }}
                    className="grid gap-3 sm:grid-cols-4 sm:items-end"
                  >
                    <div className="space-y-1.5">
                      <Label>From</Label>
                      <Select value={fromUnitId} onValueChange={setFromUnitId}>
                        <SelectTrigger>
                          <SelectValue placeholder="Unit" />
                        </SelectTrigger>
                        <SelectContent>
                          {units.map((u) => (
                            <SelectItem key={u.id} value={u.id}>
                              {u.code}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>To</Label>
                      <Select value={toUnitId} onValueChange={setToUnitId}>
                        <SelectTrigger>
                          <SelectValue placeholder="Unit" />
                        </SelectTrigger>
                        <SelectContent>
                          {units.map((u) => (
                            <SelectItem key={u.id} value={u.id}>
                              {u.code}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="multiplier">Multiplier</Label>
                      <Input
                        id="multiplier"
                        type="number"
                        step="0.001"
                        min="0.001"
                        value={multiplier}
                        onChange={(e) => setMultiplier(e.target.value)}
                      />
                    </div>
                    <Button
                      type="submit"
                      disabled={!fromUnitId || !toUnitId || createConversion.isPending}
                    >
                      Save Rule
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </div>
          ) : null}

          {unitsQuery.isLoading ? (
            <TableSkeleton rows={4} columns={3} />
          ) : units.length === 0 ? (
            <EmptyState
              icon={Ruler}
              title="No units configured"
              description="Add measurement units like pcs, kg, and dozen before creating products."
            />
          ) : (
            <Card className="p-4">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead>Conversions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {units.map((unit) => (
                    <TableRow key={unit.id}>
                      <TableCell className="font-medium">{unit.name}</TableCell>
                      <TableCell>
                        <Badge variant="outline">{unit.code}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {unit.conversions_from && unit.conversions_from.length > 0
                          ? unit.conversions_from
                              .map(
                                (c) =>
                                  `1 ${unit.code} = ${c.multiplier} ${c.to_unit?.code ?? ''}`,
                              )
                              .join(', ')
                          : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
