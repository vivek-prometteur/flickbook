import { SearchX } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { PageMessage } from './PageMessage';

export function NotFoundPage() {
  return (
    <PageMessage
      Icon={SearchX}
      title="Page not found"
      actions={
        <Button asChild>
          <Link to="/">Back to home</Link>
        </Button>
      }
    >
      <p>There is no page at this address. Check it for a typing mistake.</p>
    </PageMessage>
  );
}
