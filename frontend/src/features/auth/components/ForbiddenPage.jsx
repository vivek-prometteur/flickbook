import { Lock } from 'lucide-react';
import { Link } from 'react-router';
import { PageMessage } from '@/components/common/PageMessage';
import { Button } from '@/components/ui/button';
import { useAuth } from '../hooks/useAuth';

/** For signed-in users whose role may not open the page. */
export function ForbiddenPage() {
  const { user } = useAuth();
  return (
    <PageMessage
      Icon={Lock}
      title="Access denied"
      actions={
        <Button asChild>
          <Link to="/">Back to home</Link>
        </Button>
      }
    >
      <p>Your account does not have access to this page.</p>
      <p className="text-sm">
        You are signed in as{' '}
        <span className="font-medium break-words text-foreground">{user.email}</span>. To use
        another account, sign out first.
      </p>
    </PageMessage>
  );
}
