import { z } from 'zod';
import { SeatCategories } from './screen.model.js';

// Input-size limits (not business rules): keep one request and one INSERT bounded.
export const LayoutLimits = Object.freeze({ MAX_ROWS: 26, MAX_SEATS_PER_ROW: 60, MAX_SEATS: 1000 });

export const theatreIdParamsSchema = z.object({ theatreId: z.uuid() });
export const screenIdParamsSchema = z.object({ screenId: z.uuid() });

const screenName = z.string().trim().min(1).max(100);

/** Seat positions within a row: unique, and each at most `max`. */
function checkPositions(ctx, positions, max, field) {
  if (new Set(positions).size !== positions.length) {
    ctx.addIssue({ code: 'custom', path: [field], message: 'Positions must be unique' });
  }
  positions.forEach((position, index) => {
    if (position > max) {
      ctx.addIssue({ code: 'custom', path: [field, index], message: `Must be at most ${max}` });
    }
  });
}

/**
 * One row of the compact layout. Seats are numbered 1..seats from the left.
 * - aisleAfter: [4] puts a gap after seat 4 (seat 5 is drawn one column further right).
 * - disabled: seat numbers that are drawn but never sold.
 */
const layoutRowSchema = z
  .object({
    label: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{1,2}$/, 'One or two letters'),
    category: z.enum(SeatCategories),
    seats: z.number().int().min(1).max(LayoutLimits.MAX_SEATS_PER_ROW),
    aisleAfter: z.array(z.number().int().min(1)).max(10).default([]),
    disabled: z.array(z.number().int().min(1)).default([]),
  })
  .superRefine((row, ctx) => {
    // An aisle after the last seat would be meaningless.
    checkPositions(ctx, row.aisleAfter, row.seats - 1, 'aisleAfter');
    checkPositions(ctx, row.disabled, row.seats, 'disabled');
  });

/** Rows front to back (row 1 is nearest the screen). */
export const layoutRowsSchema = z
  .array(layoutRowSchema)
  .min(1)
  .max(LayoutLimits.MAX_ROWS)
  .superRefine((rows, ctx) => {
    const seen = new Set();
    rows.forEach((row, index) => {
      if (seen.has(row.label)) {
        ctx.addIssue({ code: 'custom', path: [index, 'label'], message: 'Duplicate row label' });
      }
      seen.add(row.label);
    });
    const total = rows.reduce((sum, row) => sum + row.seats, 0);
    if (total > LayoutLimits.MAX_SEATS) {
      ctx.addIssue({
        code: 'custom',
        message: `A screen can have at most ${LayoutLimits.MAX_SEATS} seats (got ${total})`,
      });
    }
    const sellable = rows.reduce((sum, row) => sum + row.seats - row.disabled.length, 0);
    if (sellable === 0) {
      ctx.addIssue({ code: 'custom', message: 'At least one seat must be sellable' });
    }
  });

export const createScreenBodySchema = z.object({
  name: screenName,
  rows: layoutRowsSchema,
});

export const renameScreenBodySchema = z.object({
  name: screenName,
});

export const replaceLayoutBodySchema = z.object({
  rows: layoutRowsSchema,
  // Stored in audit_logs.reason; a layout change alters what can be sold.
  reason: z.string().trim().min(3).max(500),
});
