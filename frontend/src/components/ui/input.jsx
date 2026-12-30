import * as React from 'react';
import { cn } from '@/lib/utils';
import { fieldClassName, fieldHeight } from './fieldStyles';

function Input({ className, type, ...props }) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(fieldClassName, fieldHeight, 'px-3 py-1', className)}
      {...props}
    />
  );
}

export { Input };
