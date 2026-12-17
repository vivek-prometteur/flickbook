import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/common/FormField';
import { useAuth } from '../hooks/useAuth';
import { loginSchema } from '../schemas';
import { applyServerError } from '../formErrors';

// After a successful sign-in, GuestOnly sends the user to ?redirect (or home).
export function LoginPage() {
  const { login } = useAuth();
  const [searchParams] = useSearchParams();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });

  const onSubmit = async (values) => {
    try {
      await login(values);
    } catch (error) {
      applyServerError(error, setError, ['email', 'password']);
    }
  };

  const redirect = searchParams.get('redirect');
  const registerHref = redirect
    ? `/register?redirect=${encodeURIComponent(redirect)}`
    : '/register';

  return (
    <section className="mx-auto w-full max-w-sm space-y-6 py-8">
      <h1 className="text-2xl font-bold tracking-tight">Sign in</h1>
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {errors.root?.server && (
          <p role="alert" className="text-sm text-destructive">
            {errors.root.server.message}
          </p>
        )}
        <FormField
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          error={errors.email}
          registration={register('email')}
        />
        <FormField
          id="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          error={errors.password}
          registration={register('password')}
        />
        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
      <p className="text-sm text-muted-foreground">
        New to FlickBook?{' '}
        <Link to={registerHref} className="font-medium text-foreground underline">
          Create an account
        </Link>
      </p>
    </section>
  );
}
