import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/common/FormField';
import { errorMessage } from '@/lib/formErrors';
import { useAuth } from '../hooks/useAuth';

const messages = { INVALID_CREDENTIALS: 'That is not your password.' };

/** Deletes the customer's own account after the password is entered again (S11-07, D14). */
export function DeleteAccount() {
  const { deleteAccount } = useAuth();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm({ defaultValues: { password: '' } });

  const onSubmit = async ({ password }) => {
    try {
      await deleteAccount(password);
      navigate('/', { replace: true });
    } catch (error) {
      setError('password', { message: errorMessage(error, messages) });
    }
  };

  if (!asking) {
    return (
      <Button variant="outline" onClick={() => setAsking(true)}>
        Delete account
      </Button>
    );
  }
  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="max-w-md space-y-4">
      <h2 className="text-xl font-semibold">Delete your account?</h2>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        <li>Your name and email are removed. This cannot be undone.</li>
        <li>
          Your bookings stay valid, but you can no longer see their tickets or cancel them, and you
          get no more emails about them. Save the tickets, or cancel the bookings first.
        </li>
        <li>Refunds under way are still paid out.</li>
      </ul>
      <FormField
        id="delete-password"
        label="Your password"
        type="password"
        autoComplete="current-password"
        error={errors.password}
        registration={register('password', { required: 'Enter your password' })}
      />
      <div className="flex gap-2">
        <Button type="submit" variant="destructive" disabled={isSubmitting}>
          {isSubmitting ? 'Deleting…' : 'Delete my account'}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={isSubmitting}
          onClick={() => setAsking(false)}
        >
          Keep it
        </Button>
      </div>
    </form>
  );
}
