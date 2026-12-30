import { CircleAlert } from 'lucide-react';
import { Notice } from '@/components/common/Notice';

/** The card around sign-in and register: heading, form-level error, form, link to the other page. */
export function AuthCard({ title, text, error, footer, children }) {
  return (
    <section className="mx-auto w-full max-w-md sm:py-8">
      <div className="space-y-6 rounded-lg border bg-card p-5 sm:p-8">
        <header className="space-y-2">
          <h1 className="type-page">{title}</h1>
          <p className="text-sm text-muted-foreground">{text}</p>
        </header>
        {error && (
          <Notice
            role="alert"
            Icon={CircleAlert}
            className="rounded-md border border-destructive p-3 text-sm text-destructive"
          >
            {error.message}
          </Notice>
        )}
        {children}
        <p className="border-t pt-4 text-sm text-muted-foreground">{footer}</p>
      </div>
    </section>
  );
}
