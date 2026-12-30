import { useRef, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/common/FormField';
import { errorMessage } from '@/lib/formErrors';
import { useAuth } from '../hooks/useAuth';

const focusOnce = (heading) => heading?.focus();

const messages = { INVALID_CREDENTIALS: 'That is not your password.' };

/** Deletes the customer's own account after the password is entered again (S11-07, D14). */
export function DeleteAccount() {
  const { deleteAccount } = useAuth();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const cameBack = useRef(false);
  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({ defaultValues: { password: '' } });

  const onSubmit = async ({ password }) => {
    try {
      await deleteAccount(password);
      navigate('/', { replace: true });
    } catch (error) {
      setError('password', { message: errorMessage(error, messages) }, { shouldFocus: true });
    }
  };

  const keep = () => {
    reset(); // do not leave the password behind
    cameBack.current = true;
    setAsking(false);
  };

  if (!asking) {
    return (
      <section className="space-y-3">
        <h2 className="type-section">Delete your account</h2>
        <p className="text-sm text-muted-foreground">
          You see what happens to your bookings first, and confirm with your password.
        </p>
        <Button
          variant="outline"
          ref={(button) => {
            if (cameBack.current) button?.focus();
          }}
          onClick={() => setAsking(true)}
        >
          Delete account
        </Button>
      </section>
    );
  }
  return (
    <form
      noValidate
      onSubmit={handleSubmit(onSubmit)}
      className="space-y-4 rounded-lg border border-destructive bg-card p-5"
    >
      {/* Takes the focus from the button it replaces, so that the warning is read out first. */}
      <h2
        ref={focusOnce}
        tabIndex={-1}
        className="type-section flex items-center gap-2 outline-none"
      >
        <TriangleAlert aria-hidden="true" className="size-5 shrink-0 text-destructive" />
        Delete your account?
      </h2>
      <ul className="list-disc space-y-2 pl-5 text-sm">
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
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="destructive" disabled={isSubmitting}>
          {isSubmitting ? 'Deleting…' : 'Delete my account'}
        </Button>
        <Button type="button" variant="outline" disabled={isSubmitting} onClick={keep}>
          Keep it
        </Button>
      </div>
    </form>
  );
}
