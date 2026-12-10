/**
 * The period of the list, picked from a short list of periods or on a calendar of our own (no browser date field,
 * whose look and order of day and month follow the browser and not the page). A period is two dates, both included;
 * an empty one is the whole history.
 */
import { addDays, isRealDay } from "@banking/core";
import { useEffect, useRef, useState } from "react";
import { date, dateRange, mondayFirstWeekdays, monthLong } from "../../format.ts";
import { t } from "../../text.ts";
import { Button } from "../../components/ui/Button.tsx";
import { IconButton } from "../../components/ui/IconButton.tsx";
export interface Period {
  from: string;
  to: string;
}

const realDay = (s: string | null): string => (s !== null && isRealDay(s) ? s : "");

/** The period of the address: a day that is not a real one is dropped, and two days in the wrong order are swapped. */
export function periodOf(params: URLSearchParams): Period {
  const from = realDay(params.get("from"));
  const to = realDay(params.get("to"));
  return from && to && from > to ? { from: to, to: from } : { from, to };
}

const pad = (n: number) => String(n).padStart(2, "0");
const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;

/** The address keys of a limit that a link from another page sets; one without a period means the whole history. A word typed in the search box is not one: it searches the month. */
const LIMIT_KEYS = ["category", "kind", "accountId", "merchant", "card", "chip"];

/** The value of `period` in the address for the whole history, so that the choice is not mistaken for no choice. */
const ALL_HISTORY = "all";

/**
 * The period the list shows. A bare Tapahtumat opens on the running month, as Yhteenveto does. The address keeps the
 * reader's choice: a period of its own days, `period=all` for the whole history, and a link that names a limit (a
 * merchant, an account) without a period keeps meaning all the rows of that limit.
 */
export function listPeriodOf(params: URLSearchParams, today: string): Period {
  const read = periodOf(params);
  if (read.from || read.to || params.get("period") === ALL_HISTORY || LIMIT_KEYS.some((k) => params.get(k))) return read;
  return { from: monthStart(today), to: today };
}

/** The address parameters of a period: its days, or `period=all` for the whole history, which a list without one would read as the month. */
export const periodParams = (p: Period): { from: string; to: string; period: string | undefined } => ({ ...p, period: p.from || p.to ? undefined : ALL_HISTORY });
const shiftMonth = (month: string, by: number): string => {
  const n = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by;
  return `${Math.floor(n / 12)}-${pad((n % 12) + 1)}`;
};
const monthEnd = (month: string) => addDays(`${shiftMonth(month, 1)}-01`, -1);

/** The periods a household asks for most, as of `today`. */
function presets(today: string): { label: string; period: Period }[] {
  const month = today.slice(0, 7);
  const year = today.slice(0, 4);
  const last = shiftMonth(month, -1);
  return [
    { label: t("range.this_month"), period: { from: monthStart(today), to: today } },
    { label: t("range.last_month"), period: { from: `${last}-01`, to: monthEnd(last) } },
    { label: t("range.3_months"), period: { from: `${shiftMonth(month, -2)}-01`, to: today } },
    { label: t("range.this_year"), period: { from: `${year}-01-01`, to: today } },
    { label: t("range.last_year"), period: { from: `${Number(year) - 1}-01-01`, to: `${Number(year) - 1}-12-31` } },
    { label: t("range.all"), period: { from: "", to: "" } },
  ];
}

/** What the period chip says: a named period, else the two days ("1.9.–30.9.2026"). */
export function periodLabel(p: Period, today: string): string {
  const named = presets(today).find((x) => x.period.from === p.from && x.period.to === p.to);
  if (named) return named.label;
  if (p.from && p.to) return dateRange(p.from, p.to);
  return p.from ? t("range.since", { date: date(p.from) }) : t("range.until", { date: date(p.to) });
}

/** The days of a month's calendar, Monday first; null fills the week before the first day. */
function monthGrid(month: string): (string | null)[] {
  const first = new Date(`${month}-01T00:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  const days = Number(monthEnd(month).slice(8, 10));
  return [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${pad(i + 1)}`)];
}

export function DateRange({ value, today, onCommit }: { value: Period; today: string; onCommit: (p: Period) => void }) {
  const [draft, setDraft] = useState<Period>(value);
  const [month, setMonth] = useState((value.to || value.from || today).slice(0, 7));
  const pick = (d: string) => {
    if (!draft.from || draft.to || d < draft.from) setDraft({ from: d, to: "" });
    else setDraft({ from: draft.from, to: d });
  };
  const [cursor, setCursor] = useState("");
  const gridRef = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);
  const cells = monthGrid(month);
  const weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, r) => Array.from({ length: 7 }, (_, i) => cells[r * 7 + i] ?? null));
  const inMonth = (d: string) => d.slice(0, 7) === month && d <= today;
  const stop = [cursor, draft.to, draft.from, today].find((d) => d && inMonth(d)) ?? `${month}-01`;
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${cursor}"]`)?.focus();
  }, [cursor, month]);
  const onKey = (e: React.KeyboardEvent, d: string) => {
    const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 7, ArrowUp: -7 }[e.key];
    if (!by) return;
    e.preventDefault();
    const next = addDays(d, by);
    if (next > today) return;
    refocus.current = true;
    setCursor(next);
    setMonth(next.slice(0, 7));
  };
  const inRange = (d: string) => !!draft.from && d >= draft.from && d <= (draft.to || draft.from);
  return (
    <div className="tx-range">
      <ul className="tx-range-presets" aria-label={t("range.presets")}>
        {presets(today).map((p) => {
          const on = p.period.from === value.from && p.period.to === value.to;
          return (
            <li key={p.label}>
              <button type="button" aria-pressed={on} onClick={() => onCommit(p.period)}>
                {p.label}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="tx-cal">
        <div className="tx-cal-head">
          <IconButton label={t("range.prev_month")} onClick={() => setMonth(shiftMonth(month, -1))}>
            ‹
          </IconButton>
          <span className="tx-cal-month">{monthLong(month)}</span>
          <IconButton label={t("range.next_month")} disabled={month >= today.slice(0, 7)} onClick={() => setMonth(shiftMonth(month, 1))}>
            ›
          </IconButton>
        </div>
        <div className="tx-cal-grid" role="grid" aria-label={monthLong(month)} ref={gridRef}>
          <div className="tx-cal-row" role="row">
            {mondayFirstWeekdays().map((w) => (
              <span key={w} className="tx-cal-wd" role="columnheader">
                {w}
              </span>
            ))}
          </div>
          {weeks.map((week, r) => (
            <div key={r} className="tx-cal-row" role="row">
              {week.map((d, i) =>
                d ? (
                  <div key={d} role="gridcell" className="tx-cal-cell">
                    <button
                      type="button"
                      data-day={d}
                      tabIndex={d === stop ? 0 : -1}
                      className={`tx-cal-day${inRange(d) ? " in" : ""}${d === draft.from || d === draft.to ? " end" : ""}${d === today ? " today" : ""}`}
                      disabled={d > today}
                      aria-pressed={inRange(d)}
                      aria-label={date(d)}
                      onClick={() => {
                        setCursor(d);
                        pick(d);
                      }}
                      onKeyDown={(e) => onKey(e, d)}
                    >
                      {Number(d.slice(8, 10))}
                    </button>
                  </div>
                ) : (
                  <div key={`e${i}`} role="gridcell" className="tx-cal-cell" />
                ),
              )}
            </div>
          ))}
        </div>
        <div className="tx-cal-foot">
          <span className="tx-cal-pick">{draft.from ? periodLabel({ from: draft.from, to: draft.to || draft.from }, today) : t("range.pick_first")}</span>
          <Button variant="primary" disabled={!draft.from} onClick={() => onCommit({ from: draft.from, to: draft.to || draft.from })}>
            {t("range.show")}
          </Button>
        </div>
      </div>
    </div>
  );
}
