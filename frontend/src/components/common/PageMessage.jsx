import { PageTitle } from './PageTitle';

/** A page that is only a message: icon, heading, what it means, and the ways on (`actions`). */
export function PageMessage({ Icon, title, actions, children, ...props }) {
  return (
    <section className="mx-auto max-w-md space-y-6 py-12 text-center sm:py-16" {...props}>
      <Icon aria-hidden="true" className="mx-auto size-12 text-muted-foreground" />
      <div className="space-y-2">
        <PageTitle>{title}</PageTitle>
        <h1 className="type-page">{title}</h1>
        <div className="space-y-2 text-muted-foreground">{children}</div>
      </div>
      <div className="flex flex-wrap justify-center gap-3">{actions}</div>
    </section>
  );
}
