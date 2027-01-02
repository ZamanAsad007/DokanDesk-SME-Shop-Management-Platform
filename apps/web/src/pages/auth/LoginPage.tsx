import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ShieldCheck, Store } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthContext';
import { formatApiError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
  tenantSlug: z.string().trim().optional(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { isAuthenticated, login, verifyTwoFactorLogin, demoLogin } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [submitting, setSubmitting] = useState(false);
  const [challenge, setChallenge] = useState<{ challengeToken: string; email: string } | null>(
    null,
  );
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [demoRoleLoading, setDemoRoleLoading] = useState<'OWNER' | 'MANAGER' | 'CASHIER' | null>(
    null,
  );
  const isDemoLoginEnabled = import.meta.env.VITE_ENABLE_DEMO_LOGIN === 'true';

  const fromPath = (location.state as { from?: string } | null)?.from || '/';

  const form = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
      tenantSlug: '',
    },
  });

  if (isAuthenticated) {
    return <Navigate to={fromPath} replace />;
  }

  const onSubmit = async (values: LoginFormValues) => {
    setSubmitting(true);
    try {
      const result = await login({
        email: values.email,
        password: values.password,
        tenantSlug: values.tenantSlug || undefined,
      });
      if (result && result.requiresTwoFactor) {
        setChallenge({ challengeToken: result.challengeToken, email: result.email });
        setTwoFactorCode('');
        toast.info('Enter your 6-digit authenticator code or recovery code');
        return;
      }
      toast.success('Signed in successfully');
      navigate(fromPath, { replace: true });
    } catch (err) {
      toast.error(formatApiError(err, 'Unable to sign in'));
    } finally {
      setSubmitting(false);
    }
  };

  const onVerifyTwoFactor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge || !twoFactorCode.trim()) return;
    setSubmitting(true);
    try {
      await verifyTwoFactorLogin({
        challengeToken: challenge.challengeToken,
        code: twoFactorCode.trim(),
      });
      toast.success('Two-factor verification complete');
      navigate(fromPath, { replace: true });
    } catch (err) {
      toast.error(formatApiError(err, 'Invalid authentication or recovery code'));
    } finally {
      setSubmitting(false);
    }
  };

  const onDemoLogin = async (role: 'OWNER' | 'MANAGER' | 'CASHIER') => {
    setDemoRoleLoading(role);
    try {
      await demoLogin(role);
      toast.success(`Signed in to DokanDemo Superstore (${role.toLowerCase()})`);
      navigate(fromPath, { replace: true });
    } catch (err) {
      toast.error(formatApiError(err, 'Unable to sign in to demo shop'));
    } finally {
      setDemoRoleLoading(null);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Store className="h-6 w-6" />
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight">DokanDesk</h1>
          <p className="text-sm text-muted-foreground">Multi-tenant SME Shop Management Platform</p>
        </div>

        {challenge ? (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-primary" />
                Two-Factor Verification
              </CardTitle>
              <CardDescription>
                Enter the 6-digit code from your authenticator app or a one-time recovery code for{' '}
                <span className="font-medium text-foreground">{challenge.email}</span>.
              </CardDescription>
            </CardHeader>
            <form onSubmit={onVerifyTwoFactor}>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="totp-code">Authenticator or Recovery Code</Label>
                  <Input
                    id="totp-code"
                    autoFocus
                    placeholder="123456 or ABCD-1234"
                    value={twoFactorCode}
                    onChange={(e) => setTwoFactorCode(e.target.value)}
                  />
                </div>
              </CardContent>
              <CardFooter className="flex flex-col gap-2">
                <Button
                  type="submit"
                  className="w-full"
                  disabled={submitting || !twoFactorCode.trim()}
                >
                  {submitting ? 'Verifying...' : 'Verify & Sign in'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full"
                  onClick={() => {
                    setChallenge(null);
                    setTwoFactorCode('');
                  }}
                >
                  Back to credentials
                </Button>
              </CardFooter>
            </form>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Sign in to your shop</CardTitle>
              <CardDescription>Enter your account credentials to continue.</CardDescription>
            </CardHeader>
            <form onSubmit={form.handleSubmit(onSubmit)}>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    placeholder="cashier@demo-shop.test"
                    {...form.register('email')}
                  />
                  {form.formState.errors.email ? (
                    <p className="text-xs text-destructive">{form.formState.errors.email.message}</p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password">Password</Label>
                    <Link to="/forgot-password" className="text-xs text-primary hover:underline">
                      Forgot password?
                    </Link>
                  </div>
                  <Input
                    id="password"
                    type="password"
                    autoComplete="current-password"
                    placeholder="••••••••"
                    {...form.register('password')}
                  />
                  {form.formState.errors.password ? (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.password.message}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tenantSlug">
                    Shop Slug <span className="text-xs text-muted-foreground">(optional)</span>
                  </Label>
                  <Input id="tenantSlug" placeholder="demo-shop" {...form.register('tenantSlug')} />
                </div>
              </CardContent>

              <CardFooter className="flex flex-col gap-3">
                <Button
                  type="submit"
                  className="w-full"
                  disabled={submitting || Boolean(demoRoleLoading)}
                >
                  {submitting ? 'Signing in...' : 'Sign in'}
                </Button>
                <p className="text-center text-xs text-muted-foreground">
                  New to DokanDesk?{' '}
                  <Link to="/register" className="font-medium text-primary hover:underline">
                    Register a new shop
                  </Link>
                </p>
              </CardFooter>
            </form>
          </Card>
        )}

        {isDemoLoginEnabled ? (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Try Demo Shop (DokanDemo Superstore)</CardTitle>
              <CardDescription className="text-xs">
                Explore fake seeded data across POS, inventory, dues, and reports.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-3 gap-2">
              {(['OWNER', 'MANAGER', 'CASHIER'] as const).map((role) => (
                <Button
                  key={role}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={submitting || Boolean(demoRoleLoading)}
                  onClick={() => void onDemoLogin(role)}
                >
                  {demoRoleLoading === role ? 'Loading...' : role[0] + role.slice(1).toLowerCase()}
                </Button>
              ))}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
