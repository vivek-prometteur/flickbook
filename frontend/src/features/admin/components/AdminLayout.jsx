import { useState } from 'react';
import { LayoutDashboard, Menu, X } from 'lucide-react';
import { Link, Outlet, useLocation } from 'react-router';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ADMIN_GROUPS, isInSection } from '../sections';

const SECTIONS = ADMIN_GROUPS.flatMap((group) => group.sections);

function SectionLink({ to, Icon, current, onClick, children }) {
  return (
    <Link
      to={to}
      onClick={onClick}
      aria-current={current ? 'page' : undefined}
      className="flex items-center gap-2 rounded-md border-l-4 border-transparent px-3 py-2 text-sm hover:bg-accent aria-[current=page]:border-primary aria-[current=page]:bg-accent aria-[current=page]:font-semibold pointer-coarse:py-3"
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {children}
    </Link>
  );
}

/** The admin area: its sections at the side, or behind a menu button on a small screen. */
export function AdminLayout() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const current = SECTIONS.find((section) => isInSection(section, pathname));
  const MenuIcon = open ? X : Menu;

  return (
    <div className="gap-8 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)]">
      <nav aria-label="Admin" className="mb-6 lg:sticky lg:top-6 lg:mb-0 lg:self-start">
        <Button
          variant="outline"
          aria-expanded={open}
          aria-controls="admin-menu"
          onClick={() => setOpen(!open)}
          className="w-full justify-start bg-card lg:hidden"
        >
          <MenuIcon aria-hidden="true" />
          Admin menu
          <span className="ml-auto font-normal text-muted-foreground">
            {current?.name ?? 'Overview'}
          </span>
        </Button>
        <div
          id="admin-menu"
          className={cn(
            'space-y-4 max-lg:mt-2 max-lg:rounded-lg max-lg:border max-lg:bg-card max-lg:p-2',
            !open && 'max-lg:hidden',
          )}
        >
          <SectionLink to="/admin" Icon={LayoutDashboard} current={!current} onClick={close}>
            Overview
          </SectionLink>
          {ADMIN_GROUPS.map(({ name, sections }) => (
            <div key={name} role="group" aria-label={name}>
              <p aria-hidden="true" className="px-3 pb-1 text-xs font-medium text-muted-foreground">
                {name}
              </p>
              {sections.map((section) => (
                <SectionLink
                  key={section.to}
                  to={section.to}
                  Icon={section.Icon}
                  current={section === current}
                  onClick={close}
                >
                  {section.name}
                </SectionLink>
              ))}
            </div>
          ))}
        </div>
      </nav>
      <div className="min-w-0">
        <Outlet />
      </div>
    </div>
  );
}
