// Decision: the year calendar is loaded when a card or a strip shows it, not with the page that may never do so
import { type ComponentProps, lazy, Suspense } from "react";

const Calendar = lazy(async () => ({ default: (await import("./YearCalendar.tsx")).YearCalendar }));

export function YearCalendar(props: ComponentProps<typeof Calendar>) {
  return (
    <Suspense fallback={<div className="yc" aria-hidden="true" />}>
      <Calendar {...props} />
    </Suspense>
  );
}
