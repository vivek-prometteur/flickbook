import { cn } from '@/lib/utils';

/** A line with an icon in front; the words say everything, icon and colour only repeat it. */
export function Notice({ Icon, iconClass, className, children, ...props }) {
  return (
    <p className={cn('flex items-start gap-2', className)} {...props}>
      <Icon aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', iconClass)} />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}
