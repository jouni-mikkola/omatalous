// Decision: which kind of eating out to cut and which places the money goes to
import { type AnalysisContext, spendRows } from "../analysis/context.ts";
import { type DateRange, toDayRange } from "../analysis/period.ts";
import { fromMonthIndex } from "../dates.ts";
import { EATING_OUT_KINDS, type EatingOutKind, eatingOutKind } from "../eating-out.ts";
import type { IsoDate } from "../types.ts";
import { knownMonths, rangeMonthIndexes, whereKnown } from "./shared.ts";

interface EatingOutKindRow {
  kind: EatingOutKind;
  /** One per month of `months`; null in a month the data does not reach (`knownMonths`). */
  values: (number | null)[];
  totalCents: number;
  visits: number;
}

interface EatingOutPlace {
  /** The merchant, as Tapahtumat filters on it. */
  name: string;
  kind: EatingOutKind;
  /** The purchases; money back is in `cents` and is no visit. */
  visits: number;
  cents: number;
  /** `cents` over `visits`, in whole cents; null without a visit. */
  perVisitCents: number | null;
  lastDate: IsoDate;
}

export interface EatingOutReport {
  /** The months shown (`YYYY-MM`), oldest first. */
  months: string[];
  /** The first and last day the rows are counted from: what a link to the rows opens. */
  from: IsoDate;
  to: IsoDate;
  /** The kinds with a row, in the order of `EATING_OUT_KINDS`. In every month their values add up to the month's total. */
  kinds: EatingOutKindRow[];
  totals: (number | null)[];
  totalCents: number;
  visits: number;
  /** The merchants among `places`: a place with rows of two kinds is two of `places` and one of these. */
  placeCount: number;
  /** A row per place and kind, the largest sum first. They add up to `totalCents`. */
  places: EatingOutPlace[];
}

/**
 * Eating out over the months of the range: the rows of Ravintolat ja kahvilat and Ruoan kotiinkuljetus by kind
 * (`eatingOutKind`) and by place. Every row of the months shown counts, the running month too, so the chart, the
 * figures and the list are one sum, and the same as the rows Tapahtumat lists for the two categories over those days.
 */
export function eatingOutReport(ctx: AnalysisContext, range: DateRange): EatingOutReport {
  const indexes = rangeMonthIndexes(range, 24, ctx);
  const first = indexes[0]!;
  const months = indexes.map(fromMonthIndex);
  const shown = { from: range.from > `${months[0]}-01` ? range.from : `${months[0]}-01`, to: range.to };
  const known = knownMonths(ctx, months);
  const totals = indexes.map(() => 0);
  const byKind = new Map<EatingOutKind, { values: number[]; visits: number }>();
  const byPlace = new Map<string, EatingOutPlace>();
  for (const t of spendRows(ctx, toDayRange(shown))) {
    if (!t.spend || t.month < first) continue;
    const kind = eatingOutKind(t);
    if (!kind) continue;
    const i = t.month - first;
    const visit = t.spend > 0 ? 1 : 0;
    totals[i]! += t.spend;
    const k = byKind.get(kind) ?? { values: indexes.map(() => 0), visits: 0 };
    k.values[i]! += t.spend;
    k.visits += visit;
    byKind.set(kind, k);
    const key = `${kind}\u0000${t.merchant}`;
    const p = byPlace.get(key) ?? { name: t.merchant, kind, visits: 0, cents: 0, perVisitCents: null, lastDate: t.bookingDate };
    p.cents += t.spend;
    p.visits += visit;
    if (t.bookingDate > p.lastDate) p.lastDate = t.bookingDate;
    byPlace.set(key, p);
  }
  const places = [...byPlace.values()]
    .map((p) => ({ ...p, perVisitCents: p.visits ? Math.round(p.cents / p.visits) : null }))
    .sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name) || a.kind.localeCompare(b.kind));
  const kinds = EATING_OUT_KINDS.flatMap((kind) => {
    const k = byKind.get(kind);
    return k ? [{ kind, values: whereKnown(k.values, known), totalCents: k.values.reduce((s, v) => s + v, 0), visits: k.visits }] : [];
  });
  return {
    months,
    from: shown.from,
    to: shown.to,
    kinds,
    totals: whereKnown(totals, known),
    totalCents: totals.reduce((s, v) => s + v, 0),
    visits: kinds.reduce((s, k) => s + k.visits, 0),
    placeCount: new Set(places.map((p) => p.name)).size,
    places,
  };
}
