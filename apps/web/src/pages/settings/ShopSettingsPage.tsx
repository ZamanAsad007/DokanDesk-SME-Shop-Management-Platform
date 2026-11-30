import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Permission } from '@dokandesk/shared';
import { Save } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { tenantsApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const settingsSchema = z.object({
  name: z.string().trim().min(2, 'Shop name must be at least 2 characters').max(128),
  currency: z.string().trim().min(1).max(8),
  vatRatePercent: z.coerce.number().min(0).max(100),
  allowNegativeStock: z.boolean(),
  requireOpenShift: z.boolean(),
  cashierMaxDiscountPercent: z.coerce.number().min(0).max(100),
});

type SettingsFormValues = z.infer<typeof settingsSchema>;

export function ShopSettingsPage() {
  const { hasPermission, refreshProfile } = useAuth();
  const queryClient = useQueryClient();
  const canManage = hasPermission(Permission.SETTINGS_MANAGE);

  const settingsQuery = useQuery({
    queryKey: ['tenants', 'settings'],
    queryFn: () => tenantsApi.getSettings(),
  });

  const form = useForm<SettingsFormValues>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      name: '',
      currency: 'BDT',
      vatRatePercent: 0,
      allowNegativeStock: false,
      requireOpenShift: false,
      cashierMaxDiscountPercent: 10,
    },
  });

  useEffect(() => {
    if (settingsQuery.data) {
      form.reset({
        name: settingsQuery.data.name,
        currency: settingsQuery.data.currency,
        vatRatePercent: settingsQuery.data.vatRatePercent,
        allowNegativeStock: settingsQuery.data.allowNegativeStock,
        requireOpenShift: settingsQuery.data.requireOpenShift,
        cashierMaxDiscountPercent: settingsQuery.data.cashierMaxDiscountPercent,
      });
    }
  }, [settingsQuery.data, form]);

  const updateMutation = useMutation({
    mutationFn: (values: SettingsFormValues) => tenantsApi.updateSettings(values),
    onSuccess: async () => {
      toast.success('Shop profile updated');
      await queryClient.invalidateQueries({ queryKey: ['tenants', 'settings'] });
      await refreshProfile();
    },
    onError: (err) => toast.error(formatApiError(err, 'Failed to update settings')),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Shop Profile & Rules"
        description="Configure your shop identity, currency, default VAT rate, and POS guardrails."
        actions={
          settingsQuery.data ? (
            <Badge variant="outline">
              @{settingsQuery.data.slug} · {settingsQuery.data.status}
            </Badge>
          ) : null
        }
      />

      {settingsQuery.isLoading ? (
        <Card className="p-6 space-y-4">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>General & POS Policies</CardTitle>
            <CardDescription>
              {canManage
                ? 'Changes apply immediately across all branches.'
                : 'Read-only view. Only shop owners can modify these settings.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={form.handleSubmit((values) => updateMutation.mutate(values))}
              className="space-y-5"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="shop-name">Shop Name</Label>
                  <Input id="shop-name" disabled={!canManage} {...form.register('name')} />
                  {form.formState.errors.name ? (
                    <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="currency">Currency Code</Label>
                  <Input id="currency" disabled={!canManage} {...form.register('currency')} />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="vatRatePercent">Default VAT Rate (%)</Label>
                  <Input
                    id="vatRatePercent"
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    disabled={!canManage}
                    {...form.register('vatRatePercent')}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="cashierMaxDiscountPercent">
                    Cashier Max Discount Limit (%)
                  </Label>
                  <Input
                    id="cashierMaxDiscountPercent"
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    disabled={!canManage}
                    {...form.register('cashierMaxDiscountPercent')}
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-md border p-3.5">
                  <div>
                    <Label htmlFor="allowNegativeStock">Allow Negative Stock</Label>
                    <p className="text-xs text-muted-foreground">
                      Allow POS checkout even when branch stock drops below zero.
                    </p>
                  </div>
                  <Switch
                    id="allowNegativeStock"
                    disabled={!canManage}
                    checked={form.watch('allowNegativeStock')}
                    onCheckedChange={(checked) => form.setValue('allowNegativeStock', checked)}
                  />
                </div>

                <div className="flex items-center justify-between rounded-md border p-3.5">
                  <div>
                    <Label htmlFor="requireOpenShift">Require Open Cashier Shift</Label>
                    <p className="text-xs text-muted-foreground">
                      Enforce an active cash shift before POS checkout is permitted.
                    </p>
                  </div>
                  <Switch
                    id="requireOpenShift"
                    disabled={!canManage}
                    checked={form.watch('requireOpenShift')}
                    onCheckedChange={(checked) => form.setValue('requireOpenShift', checked)}
                  />
                </div>
              </div>

              {canManage ? (
                <div className="flex justify-end">
                  <Button type="submit" disabled={updateMutation.isPending}>
                    <Save className="h-4 w-4" />
                    {updateMutation.isPending ? 'Saving...' : 'Save Settings'}
                  </Button>
                </div>
              ) : null}
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
