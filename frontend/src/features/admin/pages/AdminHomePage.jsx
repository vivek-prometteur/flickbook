import { Link } from 'react-router';
import { PageHeader } from '../components/PageHeader';
import { ADMIN_GROUPS } from '../sections';

// ADMIN only (guarded by RequireAuth).
export function AdminHomePage() {
  return (
    <section className="space-y-6">
      <PageHeader title="Admin" />
      {ADMIN_GROUPS.map(({ name, sections }) => (
        <section key={name} aria-labelledby={`group-${name}`} className="space-y-2">
          <h2 id={`group-${name}`} className="type-section">
            {name}
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {sections.map(({ to, name: section, text, Icon }) => (
              <li key={to}>
                <Link
                  to={to}
                  className="flex h-full items-start gap-3 rounded-lg border bg-card p-4 hover:bg-accent"
                >
                  <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
                  <span>
                    <span className="block font-semibold">{section}</span>
                    <span className="block text-sm text-muted-foreground">{text}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}
