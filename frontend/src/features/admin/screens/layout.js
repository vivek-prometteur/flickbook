import { z } from 'zod';
import { SEAT_CATEGORIES } from '@/lib/catalogue';

// Seat-layout helpers for the builder. The API owns the real layout; these mirror
// backend screens.schemas.js (limits, checks) and screens.service.js expandLayout (drawing).

export const LAYOUT_LIMITS = Object.freeze({
  MAX_ROWS: 26,
  MAX_SEATS_PER_ROW: 60,
  MAX_SEATS: 1000,
});

/** "4, 10" → [4, 10]; "" → []; anything not a whole number → null. */
export function parseNumberList(text) {
  const parts = String(text ?? '')
    .split(/[\s,]+/)
    .filter(Boolean);
  const numbers = parts.map(Number);
  return numbers.every((n) => Number.isInteger(n) && n >= 1) ? numbers : null;
}

const numberList = z.string().transform((text, ctx) => {
  const numbers = parseNumberList(text);
  if (numbers === null) {
    ctx.addIssue({ code: 'custom', message: 'Seat numbers separated by commas, e.g. 4, 10' });
    return z.NEVER;
  }
  return numbers;
});

function checkPositions(ctx, positions, max, field) {
  if (new Set(positions).size !== positions.length) {
    ctx.addIssue({ code: 'custom', path: [field], message: 'Each seat number only once' });
  }
  if (positions.some((position) => position > max)) {
    ctx.addIssue({ code: 'custom', path: [field], message: `Must be at most ${max}` });
  }
}

const rowSchema = z
  .object({
    label: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{1,2}$/, 'One or two letters'),
    category: z.enum(SEAT_CATEGORIES),
    seats: z.coerce
      .number('Enter a number')
      .int('Whole number')
      .min(1, 'At least 1')
      .max(LAYOUT_LIMITS.MAX_SEATS_PER_ROW, `At most ${LAYOUT_LIMITS.MAX_SEATS_PER_ROW}`),
    aisleAfter: numberList,
    disabled: numberList,
  })
  .superRefine((row, ctx) => {
    checkPositions(ctx, row.aisleAfter, row.seats - 1, 'aisleAfter');
    checkPositions(ctx, row.disabled, row.seats, 'disabled');
    if (row.aisleAfter.length > 10) {
      ctx.addIssue({ code: 'custom', path: ['aisleAfter'], message: 'At most 10 aisles' });
    }
  });

/** Rows front to back (row 1 is nearest the screen). Parsed output is the API's row format. */
export const layoutRowsSchema = z
  .array(rowSchema)
  .min(1, 'Add at least one row')
  .max(LAYOUT_LIMITS.MAX_ROWS, `At most ${LAYOUT_LIMITS.MAX_ROWS} rows`)
  .superRefine((rows, ctx) => {
    const seen = new Set();
    rows.forEach((row, index) => {
      if (seen.has(row.label)) {
        ctx.addIssue({ code: 'custom', path: [index, 'label'], message: 'Duplicate row label' });
      }
      seen.add(row.label);
    });
    const total = rows.reduce((sum, row) => sum + row.seats, 0);
    if (total > LAYOUT_LIMITS.MAX_SEATS) {
      ctx.addIssue({
        code: 'custom',
        message: `A screen can have at most ${LAYOUT_LIMITS.MAX_SEATS} seats (now ${total})`,
      });
    }
    const sellable = rows.reduce((sum, row) => sum + row.seats - row.disabled.length, 0);
    if (sellable === 0)
      ctx.addIssue({ code: 'custom', message: 'At least one seat must be sellable' });
  });

/** Next row label after the given ones: A…Z, then AA. */
export function nextRowLabel(rows) {
  const used = new Set(rows.map((row) => String(row.label).toUpperCase()));
  for (let i = 0; i < 26; i += 1) {
    const label = String.fromCharCode(65 + i);
    if (!used.has(label)) return label;
  }
  return 'AA';
}

export function emptyRow(label) {
  return { label, category: 'STANDARD', seats: '10', aisleAfter: '', disabled: '' };
}

/**
 * Form rows (strings, maybe half-typed) → seats for the preview, like the backend's expandLayout.
 * Rows that cannot be read yet are skipped instead of failing the whole preview.
 */
export function expandRows(rows) {
  return rows.flatMap((row, rowIndex) => {
    const count = Number(row.seats);
    if (!Number.isInteger(count) || count < 1 || count > LAYOUT_LIMITS.MAX_SEATS_PER_ROW) return [];
    const aisles = new Set(parseNumberList(row.aisleAfter) ?? []);
    const disabled = new Set(parseNumberList(row.disabled) ?? []);
    const seats = [];
    let gridCol = 1;
    for (let seatNumber = 1; seatNumber <= count; seatNumber += 1) {
      seats.push({
        rowLabel: String(row.label).toUpperCase(),
        seatNumber,
        gridRow: rowIndex + 1,
        gridCol,
        category: row.category,
        isDisabled: disabled.has(seatNumber),
      });
      gridCol += aisles.has(seatNumber) ? 2 : 1;
    }
    return seats;
  });
}

/**
 * API seats of a layout → form rows, so the current layout can be edited and saved as a new
 * version. A gap of two grid columns between neighbours is an aisle.
 * @param {Array<{ rowLabel: string, seatNumber: number, gridRow: number, gridCol: number,
 *   category: string, isDisabled: boolean }>} seats
 */
export function seatsToRows(seats) {
  const byRow = new Map();
  for (const seat of seats) {
    if (!byRow.has(seat.gridRow)) byRow.set(seat.gridRow, []);
    byRow.get(seat.gridRow).push(seat);
  }
  return [...byRow.keys()]
    .sort((a, b) => a - b)
    .map((gridRow) => {
      const rowSeats = byRow.get(gridRow).sort((a, b) => a.seatNumber - b.seatNumber);
      const aisleAfter = rowSeats
        .filter((seat, i) => i + 1 < rowSeats.length && rowSeats[i + 1].gridCol - seat.gridCol > 1)
        .map((seat) => seat.seatNumber);
      return {
        label: rowSeats[0].rowLabel,
        category: rowSeats[0].category,
        seats: String(rowSeats.length),
        aisleAfter: aisleAfter.join(', '),
        disabled: rowSeats
          .filter((seat) => seat.isDisabled)
          .map((seat) => seat.seatNumber)
          .join(', '),
      };
    });
}
