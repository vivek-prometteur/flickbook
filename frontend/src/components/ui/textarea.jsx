import * as React from 'react';
import { cn } from '@/lib/utils';
import { fieldClassName } from './fieldStyles';

function Textarea({ className, ...props }) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(fieldClassName, 'px-3 py-2', className)}
      {...props}
    />
  );
}

export { Textarea };
