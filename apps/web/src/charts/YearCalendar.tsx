// Decision: which days of the year the money went on, and which days it went on most
import { addDays, type CalendarDay, dayNumber, weekdayOf } from "@banking/core";
import type { KeyboardEvent } from "react";
import { css } from "../css.ts";
import { dayHeading, money, monthTick } from "../format.ts";
import { useWidth } from "../hooks.ts";
import "../styles/year-calendar.css";

/** The room a month's name needs, in pixels: a name whose next one starts nearer than this is left out. */
const NAME_ROOM = 64;

// The days are not buttons: a year of them would be 365 controls on the page. The container takes the taps and keys.
function dateOf(target: EventTarget): string | null {
  return target instanceof HTMLElement ? (target.closest<HTMLElement>("[data-date]")?.dataset.date ?? null) : null;
}

function keyOn(e: KeyboardEvent<HTMLElement>, onPick: (date: string) => void) {
  const date = dateOf(e.target);
  if (!date) return;
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    onPick(date);
    return;
  }
  const step = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7 }[e.key];
  if (step === undefined) return;
  e.preventDefault();
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[data-date]")];
  const at = all.findIndex((el) => el.dataset.date === date);
  // up and down are the day before and after that spent; left and right the first day that spent a week on, or before
  const goal = addDays(date, step);
  const target = Math.abs(step) === 1 ? all[at + step] : step > 0 ? all.find((el) => el.dataset.date! >= goal) : [...all].reverse().find((el) => el.dataset.date! <= goal);
  target?.focus();
  for (const el of all) el.tabIndex = el === target ? 0 : -1;
}

/** Under this width the weeks are laid in two rows, half a year each, so a day stays big enough to tap. */
const NARROW = 560;

/**
 * A span of up to fifty-three weeks as a calendar: a column a week from Monday, a row a weekday, a day that spent money
 * in one of four tints by its size among the days that spent (`calendarDays`, from the server). A day that spent nothing
 * is an empty cell. A tap or Enter on a day sends it to `onPick`; the pointer or the keys on one tell `onAt`.
 * The tints and sums are the server's; this only draws them.
 */
export function YearCalendar({ from, to, days, today, name, onPick, onAt }: { from: string; to: string; days: readonly CalendarDay[]; today: string; name: string; onPick: (date: string) => void; onAt?: (date: string | null) => void }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const byDate = new Map(days.map((d) => [d.date, d]));
  const start = addDays(from, -weekdayOf(from));
  const weeks = Math.floor((dayNumber(to) - dayNumber(start)) / 7) + 1;
  const rows = width > 0 && width < NARROW && weeks > 27 ? 2 : 1;
  const perRow = Math.ceil(weeks / rows);
  // one day takes the Tab key; the arrows move between the days that spent
  const tabbable = days.find((d) => d.date >= from && d.date <= to)?.date;
  return (
    <div className="yc" ref={ref} role="listbox" aria-label={name} onClick={(e) => { const d = dateOf(e.target); if (d) onPick(d); }} onPointerOver={(e) => { const d = dateOf(e.target); if (d) onAt?.(d); }} onPointerOut={(e) => { if (dateOf(e.target)) onAt?.(null); }} onFocus={(e) => { const d = dateOf(e.target); if (d) onAt?.(d); }} onBlur={(e) => { if (dateOf(e.target)) onAt?.(null); }} onKeyDown={(e) => keyOn(e, onPick)}>
      {Array.from({ length: rows }, (_, r) => {
        const first = r * perRow;
        const cols = Math.min(perRow, weeks - first);
        const mondays = Array.from({ length: cols }, (_, c) => addDays(start, (first + c) * 7));
        // a column is of the month of its first day shown, so the week that holds the 1st of the year is not named for the old month
        const monthOfColumn = mondays.map((m) => (m < from ? from : m).slice(5, 7));
        const turns = mondays.flatMap((_, c) => (c === 0 || monthOfColumn[c] !== monthOfColumn[c - 1] ? [c] : []));
        const apart = Math.ceil(NAME_ROOM / Math.max(1, width / cols));
        // a name too near the end of the row is drawn against the right edge, so it starts earlier than its column
        const named: number[] = [];
        for (const c of turns) {
          const last = named[named.length - 1];
          if (last === undefined || c - last >= apart) named.push(c);
        }
        // the final name sits against the right edge, so it must clear the one before it from there
        while (named.length > 1 && named[named.length - 1]! > cols - apart && cols - apart - named[named.length - 2]! < apart) named.pop();
        return (
          <div className="yc-row" key={r} ref={css({ "--cols": cols })}>
            <div className="yc-months" aria-hidden="true">
              {named.map((c) => (
                <span key={mondays[c]} ref={css({ "grid-column": cols - c < apart ? `${c + 1} / ${cols + 1}` : String(c + 1) })} className={cols - c < apart ? "yc-late" : undefined}>
                  {monthTick(Number(monthOfColumn[c]))}
                </span>
              ))}
            </div>
            <div className="yc-grid">
              {mondays.flatMap((m) =>
                Array.from({ length: 7 }, (_, d) => {
                  const date = addDays(m, d);
                  const day = byDate.get(date);
                  if (date < from || date > to) return <i key={date} className="yc-off" />;
                  if (!day) return <i key={date} className="yc-day" />;
                  return (
                    <i key={date} role="option" aria-selected={false} className="yc-day" data-date={date} data-level={day.level} tabIndex={date === tabbable ? 0 : -1} aria-label={`${dayHeading(date, today)}: ${money(day.cents, false)}`} />
                  );
                }),
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
