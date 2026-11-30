import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Store } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { formatApiError } from '@/lib/api-client';
import { slugify } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';

const registerSchema = z.object({
  shopName: z.string().trim().min(2, 'Shop name must be at least 2 characters').max(128),
  shopSlug: z
    .string()
    .trim()
    .min(2, 'Shop slug must be at least 2 characters')
    .max(64)
    .regex(/^[a-z0-9-]+$/, 'Lowercase letters, numbers, and dashes only'),
  currency: z.string().trim().min(1).max(8).default('BDT'),
  vatRatePercent: z.coerce.number().min(0).max(100).default(0),
  allowNegativeStock: z.boolean().default(false),
  ownerName: z.string().trim().min(2, 'Owner name must be at least 2 characters').max(128),
  ownerEmail: z.string().trim().email('Valid email is required'),
  ownerPhone: z.string().trim().max(32).optional(),
  ownerPassword: z.string().min(8, 'Password must be at least 8 characters'),
});

type RegisterFormValues = z.infer<typeof registerSchema>;

export function RegisterPage() {
  const { isAuthenticated, registerShop } = useAuth();
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);

  const form = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      shopName: '',
      shopSlug: '',
      currency: 'BDT',
      vatRatePercent: 0,
      allowNegativeStock: false,
      ownerName: '',
      ownerEmail: '',
      ownerPhone: '',
      ownerPassword: '',
    },
  });

  const shopName = form.watch('shopName');
  useEffect(() => {
    if (!slugTouched && shopName) {
      form.setValue('shopSlug', slugify(shopName), { shouldValidate: false });
    }
  }, [shopName, slugTouched, form]);

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  const onSubmit = async (values: RegisterFormValues) => {
    setSubmitting(true);
    try {
      await registerShop({
        ...values,
        ownerPhone: values.ownerPhone || undefined,
      });
      toast.success('Shop registered successfully');
      navigate('/', { replace: true });
    } catch (err) {
      toast.error(formatApiError(err, 'Registration failed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 px-4 py-10">
      <div className="w-full max-w-xl space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Store className="h-6 w-6" />
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight">Create your DokanDesk shop</h1>
          <p className="text-sm text-muted-foreground">
            Sets up your shop, main branch, and owner account in one step.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Shop & Owner Details</CardTitle>
            <CardDescription>All fields can be refined later in Shop Settings.</CardDescription>
          </CardHeader>
          <form onSubmit={form.handleSubmit(onSubmit)}>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="shopName">Shop Name</Label>
                  <Input
                    id="shopName"
                    placeholder="Demo Mart"
                    {...form.register('shopName')}
                  />
                  {form.formState.errors.shopName ? (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.shopName.message}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="shopSlug">Shop Slug</Label>
                  <Input
                    id="shopSlug"
                    placeholder="demo-mart"
                    {...form.register('shopSlug', {
                      onChange: () => setSlugTouched(true),
                    })}
                  />
                  {form.formState.errors.shopSlug ? (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.shopSlug.message}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="currency">Currency</Label>
                  <Input id="currency" {...form.register('currency')} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="vatRatePercent">Default VAT (%)</Label>
                  <Input
                    id="vatRatePercent"
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    {...form.register('vatRatePercent')}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-md border p-3">
                <div>
                  <Label htmlFor="allowNegativeStock">Allow Negative Stock</Label>
                  <p className="text-xs text-muted-foreground">
                    Permits sales when stock reaches zero (not recommended).
                  </p>
                </div>
                <Switch
                  id="allowNegativeStock"
                  checked={form.watch('allowNegativeStock')}
                  onCheckedChange={(checked) => form.setValue('allowNegativeStock', checked)}
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ownerName">Owner Name</Label>
                  <Input
                    id="ownerName"
                    placeholder="Demo Owner"
                    {...form.register('ownerName')}
                  />
                  {form.formState.errors.ownerName ? (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.ownerName.message}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ownerPhone">Phone (optional)</Label>
                  <Input
                    id="ownerPhone"
                    placeholder="+8801000000000"
                    {...form.register('ownerPhone')}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="ownerEmail">Owner Email</Label>
                  <Input
                    id="ownerEmail"
                    type="email"
                    placeholder="owner@demo-mart.test"
                    {...form.register('ownerEmail')}
                  />
                  {form.formState.errors.ownerEmail ? (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.ownerEmail.message}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ownerPassword">Password</Label>
                  <Input
                    id="ownerPassword"
                    type="password"
                    placeholder="Minimum 8 characters"
                    {...form.register('ownerPassword')}
                  />
                  {form.formState.errors.ownerPassword ? (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.ownerPassword.message}
                    </p>
                  ) : null}
                </div>
              </div>
            </CardContent>

            <CardFooter className="flex flex-col gap-3">
              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? 'Creating shop...' : 'Create Shop Account'}
              </Button>
              <p className="text-center text-xs text-muted-foreground">
                Already have an account?{' '}
                <Link to="/login" className="font-medium text-primary hover:underline">
                  Sign in
                </Link>
              </p>
            </CardFooter>
          </form>
        </Card>
      </div>
    </div>
  );
}
