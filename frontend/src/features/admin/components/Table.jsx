import { cn } from '@/lib/utils';

/**
 * A table that scrolls sideways in its own box when it does not fit.
 * @param {{ label: string, columns: Array<string | { name: string, number: true }>,
 *   children: import('react').ReactNode }} props
 *   A number column has its heading on the right; use NumberCell for its cells.
 */
export function Table({ label, columns, children }) {
  return (
    // Focusable, so that the keyboard can scroll it.
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="relative overflow-x-auto rounded-lg border bg-card"
    >
      <table className="w-full text-left text-sm">
        <thead className="border-b bg-muted">
          <tr>
            {columns.map((column) => (
              <th
                key={column.name ?? column}
                scope="col"
                className={cn(
                  'px-3 py-2 font-semibold whitespace-nowrap',
                  column.number && 'text-right',
                )}
              >
                {column.name ?? column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y align-top [&_td]:px-3 [&_td]:py-2">{children}</tbody>
      </table>
    </div>
  );
}

/** A cell with a number or an amount: right-aligned, so that digits line up. */
export function NumberCell({ children }) {
  return <td className="text-right whitespace-nowrap tabular-nums">{children}</td>;
}
