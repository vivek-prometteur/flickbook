import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { FormError } from '@/components/common/FormError';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { SEAT_CATEGORIES, seatCategoryName } from '@/lib/catalogue';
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
      {(rowErrors?.root ?? rowErrors)?.message && <FormError error={rowErrors.root ?? rowErrors} />}
      {/* Focusable, so that the keyboard can scroll it. */}
      <div
        role="region"
        aria-label="Seat rows"
        tabIndex={0}
        className="relative overflow-x-auto rounded-lg border bg-card p-4"
      >
        <table className="text-left text-sm">
          <thead>
            <tr>
              <th scope="col" className="pr-2 pb-1 font-semibold whitespace-nowrap">
                #
              </th>
              <th scope="col" className="pr-2 pb-1 font-semibold whitespace-nowrap">
                Label
              </th>
              <th scope="col" className="pr-2 pb-1 font-semibold whitespace-nowrap">
                Category
              </th>
              <th scope="col" className="pr-2 pb-1 font-semibold whitespace-nowrap">
                Seats
              </th>
              <th scope="col" className="pr-2 pb-1 font-semibold whitespace-nowrap">
                Aisle after
              </th>
              <th scope="col" className="pr-2 pb-1 font-semibold whitespace-nowrap">
                Disabled
              </th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {fields.map((field, index) => (
              <tr key={field.id} className="align-top">
                <td className="py-3 pr-2 tabular-nums">{index + 1}</td>
                <td className="py-1 pr-2">
                  <Input
                    aria-label={`Row ${index + 1} label`}
                    aria-invalid={rowErrors?.[index]?.label ? true : undefined}
                    className="w-14"
                    {...register(`rows.${index}.label`)}
                  />
                  <CellError error={rowErrors?.[index]?.label} />
                </td>
                <td className="py-1 pr-2">
                  <Select
                    aria-label={`Row ${index + 1} category`}
                    className="w-32"
                    {...register(`rows.${index}.category`)}
                  >
                    {SEAT_CATEGORIES.map((category) => (
                      <option key={category} value={category}>
                        {seatCategoryName(category)}
                      </option>
                    ))}
                  </Select>
                </td>
                <td className="py-1 pr-2">
                  <Input
                    aria-label={`Row ${index + 1} seats`}
                    type="number"
                    min={1}
                    max={LAYOUT_LIMITS.MAX_SEATS_PER_ROW}
                    aria-invalid={rowErrors?.[index]?.seats ? true : undefined}
                    className="w-20"
                    {...register(`rows.${index}.seats`)}
                  />
                  <CellError error={rowErrors?.[index]?.seats} />
                </td>
                <td className="py-1 pr-2">
                  <Input
                    aria-label={`Row ${index + 1} aisle after`}
                    aria-invalid={rowErrors?.[index]?.aisleAfter ? true : undefined}
                    placeholder="e.g. 4, 10"
                    className="w-28"
                    {...register(`rows.${index}.aisleAfter`)}
                  />
                  <CellError error={rowErrors?.[index]?.aisleAfter} />
                </td>
                <td className="py-1 pr-2">
                  <Input
                    aria-label={`Row ${index + 1} disabled seats`}
                    aria-invalid={rowErrors?.[index]?.disabled ? true : undefined}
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
                    <ArrowUp aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={index === fields.length - 1}
                    onClick={() => move(index, index + 1)}
                    aria-label={`Move row ${index + 1} down`}
                  >
                    <ArrowDown aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={fields.length === 1}
                    onClick={() => remove(index)}
                    aria-label={`Remove row ${index + 1}`}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={fields.length >= LAYOUT_LIMITS.MAX_ROWS}
        onClick={() => append(emptyRow(nextRowLabel(rows)))}
      >
        Add row
      </Button>
      <div className="space-y-2">
        <h2 className="font-semibold">Preview</h2>
        <SeatMap seats={expandRows(rows)} />
      </div>
    </div>
  );
}
