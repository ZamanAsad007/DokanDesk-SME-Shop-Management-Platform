import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Store } from 'lucide-react';
import { toast } from 'sonner';
import { authApi } from '@/lib/endpoints';
import { formatApiError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';

const forgotSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  tenantSlug: z.string().trim().optional(),
});

const resetSchema = z.object({
  token: z.string().trim().min(10, 'Reset token is required'),
  newPassword: z.string().min(8, 'Password must be at least 8 characters'),
});

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [debugToken, setDebugToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const forgotForm = useForm<z.infer<typeof forgotSchema>>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: '', tenantSlug: '' },
  });

  const resetForm = useForm<z.infer<typeof resetSchema>>({
    resolver: zodResolver(resetSchema),
    defaultValues: { token: '', newPassword: '' },
  });

  const handleRequest = async (values: z.infer<typeof forgotSchema>) => {
    setSubmitting(true);
    try {
      const res = await authApi.forgotPassword({
        email: values.email,
        tenantSlug: values.tenantSlug || undefined,
      });
      toast.success(res.message);
      if (res.debugToken) {
        setDebugToken(res.debugToken);
        resetForm.setValue('token', res.debugToken);
      }
      setStep('reset');
    } catch (err) {
      toast.error(formatApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async (values: z.infer<typeof resetSchema>) => {
    setSubmitting(true);
    try {
      const res = await authApi.resetPassword(values);
      toast.success(res.message);
      navigate('/login');
    } catch (err) {
      toast.error(formatApiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Store className="h-6 w-6" />
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight">Reset Password</h1>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>{step === 'request' ? 'Request reset token' : 'Set new password'}</CardTitle>
            <CardDescription>
              {step === 'request'
                ? 'We will dispatch a password reset token if an account exists.'
                : 'Enter your reset token and choose a new password.'}
            </CardDescription>
          </CardHeader>

          {step === 'request' ? (
            <form onSubmit={forgotForm.handleSubmit(handleRequest)}>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email</Label>
                  <Input id="email" type="email" {...forgotForm.register('email')} />
                  {forgotForm.formState.errors.email ? (
                    <p className="text-xs text-destructive">
                      {forgotForm.formState.errors.email.message}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tenantSlug">Shop Slug (optional)</Label>
                  <Input id="tenantSlug" {...forgotForm.register('tenantSlug')} />
                </div>
              </CardContent>
              <CardFooter className="flex flex-col gap-3">
                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting ? 'Submitting...' : 'Send Reset Token'}
                </Button>
                <div className="flex w-full justify-between text-xs text-muted-foreground">
                  <Link to="/login" className="text-primary hover:underline">
                    Back to sign in
                  </Link>
                  <button
                    type="button"
                    className="text-primary hover:underline"
                    onClick={() => setStep('reset')}
                  >
                    Already have a token?
                  </button>
                </div>
              </CardFooter>
            </form>
          ) : (
            <form onSubmit={resetForm.handleSubmit(handleReset)}>
              <CardContent className="space-y-4">
                {debugToken ? (
                  <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                    Development mode token pre-filled from mock email dispatch.
                  </div>
                ) : null}
                <div className="space-y-1.5">
                  <Label htmlFor="token">Reset Token</Label>
                  <Input id="token" {...resetForm.register('token')} />
                  {resetForm.formState.errors.token ? (
                    <p className="text-xs text-destructive">
                      {resetForm.formState.errors.token.message}
                    </p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="newPassword">New Password</Label>
                  <Input
                    id="newPassword"
                    type="password"
                    {...resetForm.register('newPassword')}
                  />
                  {resetForm.formState.errors.newPassword ? (
                    <p className="text-xs text-destructive">
                      {resetForm.formState.errors.newPassword.message}
                    </p>
                  ) : null}
                </div>
              </CardContent>
              <CardFooter className="flex flex-col gap-3">
                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting ? 'Resetting...' : 'Reset Password'}
                </Button>
                <Link to="/login" className="text-xs text-primary hover:underline">
                  Back to sign in
                </Link>
              </CardFooter>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
