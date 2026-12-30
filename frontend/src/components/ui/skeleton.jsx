import * as React from 'react';
import { cn } from '@/lib/utils';

/** A grey shape in place of content that is loading. Give it the size of the real thing. */
function Skeleton({ className, ...props }) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn('animate-pulse rounded-md bg-muted motion-reduce:animate-none', className)}
      {...props}
    />
  );
}

export { Skeleton };
