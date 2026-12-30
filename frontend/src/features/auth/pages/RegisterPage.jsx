import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/common/FormField';
import { AuthCard } from '../components/AuthCard';
import { useAuth } from '../hooks/useAuth';
import { registerSchema } from '../schemas';
import { applyServerError } from '../formErrors';

// Creates the account, then signs in; GuestOnly then sends the user to ?redirect (or home).
export function RegisterPage() {
  const { register: registerAccount } = useAuth();
  const [searchParams] = useSearchParams();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { fullName: '', email: '', password: '', confirmPassword: '' },
  });

  const onSubmit = async ({ fullName, email, password }) => {
    try {
      await registerAccount({ fullName, email, password });
    } catch (error) {
      applyServerError(error, setError, ['fullName', 'email', 'password']);
    }
  };

  const redirect = searchParams.get('redirect');
  const loginHref = redirect ? `/login?redirect=${encodeURIComponent(redirect)}` : '/login';

  return (
    <AuthCard
      title="Create an account"
      text="You need one to book seats. Booking confirmations go to your email."
      error={errors.root?.server}
      footer={
        <>
          Already have an account?{' '}
          <Link
            to={loginHref}
            className="inline-block font-medium text-foreground underline pointer-coarse:py-3"
          >
            Sign in
          </Link>
        </>
      }
    >
      <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <FormField
          id="fullName"
          label="Full name"
          autoComplete="name"
          error={errors.fullName}
          registration={register('fullName')}
        />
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
          autoComplete="new-password"
          hint="At least 8 characters."
          error={errors.password}
          registration={register('password')}
        />
        <FormField
          id="confirmPassword"
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          error={errors.confirmPassword}
          registration={register('confirmPassword')}
        />
        <Button type="submit" className="w-full" disabled={isSubmitting}>
          {isSubmitting ? 'Creating account…' : 'Create account'}
        </Button>
      </form>
    </AuthCard>
  );
}
