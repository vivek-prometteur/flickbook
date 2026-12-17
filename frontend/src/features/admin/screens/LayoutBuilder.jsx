import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { selectClassName } from '@/components/common/SelectField';
import { SEAT_CATEGORIES } from '@/lib/catalogue';
import { LAYOUT_LIMITS, emptyRow, expandRows, nextRowLabel } from './layout';
import { SeatMap } from './SeatMap';

function CellError({ error }) {
  return error ? <p className="text-xs text-destructive">{error.message}</p> : null;
}

/**
 * Edits `rows` of the surrounding react-hook-form form (FormProvider): one table line per seat
 * row, front (nearest the screen) to back, with a live preview.
 */
export function LayoutBuilder() {
  const {
    control,
    register,
    formState: { errors },
  } = useFormContext();
  const { fields, append, remove, move } = useFieldArray({ control, name: 'rows' });
  const rows = useWatch({ control, name: 'rows' }) ?? [];
  const rowErrors = errors.rows;

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Row 1 is nearest the screen. Seats are numbered from the left. &quot;Aisle after&quot; puts
        a gap after those seat numbers; &quot;Disabled&quot; seats are drawn but never sold.
      </p>
      {/* Array-level errors (duplicate seats total, nothing sellable…). */}
      {(rowErrors?.root ?? rowErrors)?.message && (
        <p role="alert" className="text-sm text-destructive">
          {(rowErrors.root ?? rowErrors).message}
        </p>
      )}
      <table className="text-left text-sm">
        <thead>
          <tr>
            <th className="pr-2">#</th>
            <th className="pr-2">Label</th>
            <th className="pr-2">Category</th>
            <th className="pr-2">Seats</th>
            <th className="pr-2">Aisle after</th>
            <th className="pr-2">Disabled</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {fields.map((field, index) => (
            <tr key={field.id} className="align-top">
              <td className="py-1 pr-2">{index + 1}</td>
              <td className="py-1 pr-2">
                <Input
                  aria-label={`Row ${index + 1} label`}
                  className="w-14"
                  {...register(`rows.${index}.label`)}
                />
                <CellError error={rowErrors?.[index]?.label} />
              </td>
              <td className="py-1 pr-2">
                <select
                  aria-label={`Row ${index + 1} category`}
                  className={`${selectClassName} w-32`}
                  {...register(`rows.${index}.category`)}
                >
                  {SEAT_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </td>
              <td className="py-1 pr-2">
                <Input
                  aria-label={`Row ${index + 1} seats`}
                  type="number"
                  min={1}
                  max={LAYOUT_LIMITS.MAX_SEATS_PER_ROW}
                  className="w-20"
                  {...register(`rows.${index}.seats`)}
                />
                <CellError error={rowErrors?.[index]?.seats} />
              </td>
              <td className="py-1 pr-2">
                <Input
                  aria-label={`Row ${index + 1} aisle after`}
                  placeholder="e.g. 4, 10"
                  className="w-28"
                  {...register(`rows.${index}.aisleAfter`)}
                />
                <CellError error={rowErrors?.[index]?.aisleAfter} />
              </td>
              <td className="py-1 pr-2">
                <Input
                  aria-label={`Row ${index + 1} disabled seats`}
                  placeholder="e.g. 1, 2"
                  className="w-28"
                  {...register(`rows.${index}.disabled`)}
                />
                <CellError error={rowErrors?.[index]?.disabled} />
              </td>
              <td className="space-x-1 py-1 whitespace-nowrap">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={index === 0}
                  onClick={() => move(index, index - 1)}
                  aria-label={`Move row ${index + 1} up`}
                >
                  ↑
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={index === fields.length - 1}
                  onClick={() => move(index, index + 1)}
                  aria-label={`Move row ${index + 1} down`}
                >
                  ↓
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={fields.length === 1}
                  onClick={() => remove(index)}
                  aria-label={`Remove row ${index + 1}`}
                >
                  ✕
                </Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={fields.length >= LAYOUT_LIMITS.MAX_ROWS}
        onClick={() => append(emptyRow(nextRowLabel(rows)))}
      >
        Add row
      </Button>
      <div className="rounded-md border p-4">
        <h3 className="mb-3 font-semibold">Preview</h3>
        <SeatMap seats={expandRows(rows)} />
      </div>
    </div>
  );
}
