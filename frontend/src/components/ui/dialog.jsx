import * as React from 'react';
import { AlertDialog as DialogPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';

// For confirming something destructive (A7), so an alert dialog: a click outside does not close
// it. Radix moves the focus in, keeps it there, closes on Escape and gives the focus back.

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
/** The way out without doing anything. Has the focus when the dialog opens. */
const DialogCancel = DialogPrimitive.Cancel;

function DialogContent({ className, ...props }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-overlay transition-opacity duration-200 motion-reduce:transition-none starting:opacity-0" />
      <DialogPrimitive.Content
        data-slot="dialog"
        className={cn(
          'fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-1/2 space-y-4 overflow-y-auto rounded-xl border bg-popover p-6 text-popover-foreground shadow-xl transition-opacity duration-200 motion-reduce:transition-none starting:opacity-0',
          className,
        )}
        {...props}
      />
    </DialogPrimitive.Portal>
  );
}

function DialogTitle({ className, ...props }) {
  return <DialogPrimitive.Title className={cn('type-section', className)} {...props} />;
}

/** What will happen. May hold more than text, hence a div. */
function DialogDescription({ className, children, ...props }) {
  return (
    <DialogPrimitive.Description asChild {...props}>
      <div className={cn('space-y-2 text-sm text-muted-foreground', className)}>{children}</div>
    </DialogPrimitive.Description>
  );
}

/** The buttons: side by side, or stacked on a phone with the last one on top. */
function DialogFooter({ className, ...props }) {
  return (
    <div
      className={cn('flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end', className)}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogTrigger,
  DialogCancel,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
};
