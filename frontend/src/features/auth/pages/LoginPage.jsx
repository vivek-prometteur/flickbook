import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/common/FormField';
import { AuthCard } from '../components/AuthCard';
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
    <AuthCard
      title="Sign in"
      text="To book seats and see your tickets."
      error={errors.root?.server}
      footer={
        <>
          New to FlickBook?{' '}
          <Link
            to={registerHref}
            className="inline-block font-medium text-foreground underline pointer-coarse:py-3"
          >
            Create an account
          </Link>
        </>
      }
    >
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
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
    </AuthCard>
  );
}
