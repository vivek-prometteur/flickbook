import * as React from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fieldClassName, fieldHeight } from './fieldStyles';

/** A native <select>: phones show their own picker. `className` sizes the whole control. */
function Select({ className, children, ...props }) {
  return (
    <span className={cn('relative block w-full', className)}>
      <select
        data-slot="select"
        className={cn(fieldClassName, fieldHeight, 'appearance-none truncate py-1 pr-9 pl-3')}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
    </span>
  );
}

export { Select };
