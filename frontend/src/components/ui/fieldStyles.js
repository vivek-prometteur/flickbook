/**
 * The shared look of inputs, selects and text areas (design system A7). 44px high on touch
 * screens. The text stays at 16px there, because iOS zooms in on anything smaller.
 */
export const fieldClassName =
  'w-full min-w-0 rounded-md border border-input bg-card text-base text-foreground transition-[border-color] pointer-fine:md:text-sm ' +
  'placeholder:text-muted-foreground hover:border-foreground/60 ' +
  'aria-invalid:border-destructive disabled:cursor-not-allowed disabled:border-border disabled:bg-muted disabled:text-muted-foreground';

/** Height of the controls that take one line. */
export const fieldHeight = 'h-10 pointer-coarse:h-11';
