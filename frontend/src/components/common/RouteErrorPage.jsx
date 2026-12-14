import { Link, useRouteError } from 'react-router';
import { Button } from '@/components/ui/button';

/** Shown when a route throws while rendering. Never displays the raw error to the user. */
export function RouteErrorPage() {
  const error = useRouteError();
  if (import.meta.env.DEV) console.error(error);

  return (
    <section
      role="alert"
      className="flex min-h-screen flex-col items-center justify-center gap-4 p-8 text-center"
    >
      <h1 className="text-2xl font-bold tracking-tight">Something went wrong</h1>
      <p className="text-muted-foreground">
        Please try again. If the problem continues, come back later.
      </p>
      <Button asChild variant="outline">
        <Link to="/">Back to home</Link>
      </Button>
    </section>
  );
}
