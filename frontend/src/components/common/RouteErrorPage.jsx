import { TriangleAlert } from 'lucide-react';
import { Link, useRouteError } from 'react-router';
import { Button } from '@/components/ui/button';
import { PageMessage } from './PageMessage';

/** Shown when a route throws while rendering. Never displays the raw error to the user. */
export function RouteErrorPage() {
  const error = useRouteError();
  if (import.meta.env.DEV) console.error(error);

  // It replaces the whole layout, so it brings its own <main>.
  return (
    <main className="flex min-h-screen items-center px-4">
      <PageMessage
        role="alert"
        Icon={TriangleAlert}
        title="Something went wrong"
        actions={
          <>
            <Button onClick={() => window.location.reload()}>Reload the page</Button>
            <Button asChild variant="outline">
              <Link to="/">Back to home</Link>
            </Button>
          </>
        }
      >
        <p>This page could not be shown. Reload it, or try again later.</p>
      </PageMessage>
    </main>
  );
}
