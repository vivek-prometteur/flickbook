import { PageTitle } from '@/components/common/PageTitle';
import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router';

/**
 * Top of an admin page.
 * @param {{ title: string, note?: import('react').ReactNode,
 *   back?: { to: string, name: string }, children?: import('react').ReactNode }} props
 *   children: the page's buttons
 */
export function PageHeader({ title, note, back, children }) {
  return (
    <header className="space-y-1">
      {back && (
        <Link
          to={back.to}
          className="inline-flex items-center gap-1.5 py-2 text-sm text-muted-foreground hover:text-foreground hover:underline pointer-coarse:py-3"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {back.name}
        </Link>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <PageTitle>{title}</PageTitle>
          <h1 className="type-page break-words">{title}</h1>
          {note && <p className="text-sm text-muted-foreground">{note}</p>}
        </div>
        {children && <div className="flex flex-wrap gap-2">{children}</div>}
      </div>
    </header>
  );
}
