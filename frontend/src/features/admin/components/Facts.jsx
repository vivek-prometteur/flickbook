/** Label and value pairs. @param {{ rows: Array<[string, import('react').ReactNode] | false> }} p */
export function Facts({ rows }) {
  return (
    <dl className="grid max-w-3xl grid-cols-1 gap-x-6 gap-y-2 rounded-lg border bg-card p-4 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
      {rows.filter(Boolean).map(([label, value]) => (
        <div key={label} className="sm:contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words">{value ?? '–'}</dd>
        </div>
      ))}
    </dl>
  );
}
