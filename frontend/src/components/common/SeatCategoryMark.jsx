// Lines along the bottom edge of a seat (design system A4). None for STANDARD.
const CATEGORY_LINES = { PREMIUM: 1, RECLINER: 2 };

/** The mark of a seat's category, in the seat's text colour. Its parent is `relative`. */
export function SeatCategoryMark({ category }) {
  const lines = CATEGORY_LINES[category];
  if (!lines) return null;
  return (
    <span aria-hidden="true" className="absolute inset-x-1.5 bottom-[3px] space-y-[2px]">
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} className="block h-[2px] rounded-full bg-current" />
      ))}
    </span>
  );
}
