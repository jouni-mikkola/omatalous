/**
 * Decision: what a panel's headline says. One pure function per panel returns the sentence the panel's own figures
 * support (a key of the messages and the values that fill it), or null when nothing is notable and the panel shows its
 * plain name.
 *
 * A finding reads the same answer as the figure under it, so headline and figure cannot disagree. The values are raw
 * (cents, `YYYY-MM`, shares 0 to 1, ISO days); `findingText` writes them in the member's language. A value's name ends
 * in its kind (`Cents`, `Month`, `Share`, `Date`) and the hole of the sentence is the name without it: `leftCents` fills
 * `{left}`. Partial months are never picked as the dearest or the cheapest.
 */
import { formatEur, formatFiDayMonth, monthNameIn } from "./analysis/format.ts";
import type { Language } from "./locale.ts";
import type { Home } from "./home.ts";
import type { FI_FINDINGS } from "./messages-findings.ts";
import { messageIn } from "./messages.ts";
import { SAME_UNDER_CENTS } from "./thresholds.ts";

type FindingKey = keyof typeof FI_FINDINGS;

export interface Finding {
  key: FindingKey;
  values: Record<string, string | number>;
  /** The hole of the sentence lit as the headline's key figure. */
  accent: string;
}

/** The share of the month's spending one purchase must be to be told as "one purchase took". */
const ONE_BUY_SHARE = 0.4;
/** The share of the month's spending a category must take to head the panel. */
const TOP_CATEGORY_SHARE = 0.25;
/** The share of the spending the first group must take to head Menot kategorioittain. */
const TOP_GROUP_SHARE = 0.3;
/** Fewer rows than this have nothing to rank: no largest category, group or top three is told. */
const MIN_ROWS_RANKED = 3;
/** Fewer complete months than this name no dearest or cheapest month. */
const MIN_MONTHS_PICKED = 6;
/** A month's pace against the month before is told from this much on; below it the plain name stays. */
const PACE_TOLD_CENTS = Math.max(SAME_UNDER_CENTS, 2000);

const finding = (key: FindingKey, accent: string, values: Finding["values"]): Finding => ({ key, values, accent });

/** The first page's payday panel: do the accounts hold out to the payday. Nothing when the answer is not known. */
export function paydayFinding(runway: Home["runway"]): Finding | null {
  if (!runway?.payday) return null;
  const { verdict, payday, leftOnPayday: left, sum } = runway;
  if (verdict === "enough") return finding("finding.payday_enough", "date", { dateDate: payday.date });
  if (verdict === "tight") return finding("finding.payday_tight", "date", { dateDate: payday.date });
  if (verdict !== "short") return null;
  const missing = left.known && left.leftCents < 0 ? -left.leftCents : sum && sum.freeCents < 0 ? -sum.freeCents : null;
  return missing === null ? null : finding("finding.payday_short", "missing", { dateDate: payday.date, missingCents: missing });
}

/** The running month's spending against the same days of the month before; null when they do not compare or differ by little. */
export function paceFinding(pace: { month: string; currentTotal: number; previous: { toToday: number } | null }): Finding | null {
  if (!pace.previous) return null;
  const diff = pace.currentTotal - pace.previous.toToday;
  if (Math.abs(diff) < PACE_TOLD_CENTS) return null;
  return finding(diff > 0 ? "finding.pace_more" : "finding.pace_less", "sum", { monthMonth: pace.month, sumCents: Math.abs(diff) });
}

/** The categories of the month, largest first: one purchase that took much, else the category that took the most. */
export function categoryFinding(categories: readonly { label: string; cents: number; count: number }[]): Finding | null {
  const total = categories.reduce((sum, c) => sum + c.cents, 0);
  const first = categories.find((c) => c.cents > 0);
  // a month of one or two categories has nothing to rank, and a refund that nets a category below zero can push a share over a whole
  if (!first || total <= 0 || categories.filter((c) => c.cents > 0).length < MIN_ROWS_RANKED) return null;
  const share = first.cents / total;
  if (share > 1) return null;
  if (first.count === 1 && share >= ONE_BUY_SHARE) return finding("finding.category_one_buy", "share", { shareShare: share });
  return share >= TOP_CATEGORY_SHARE ? finding("finding.category_top", "share", { label: first.label, shareShare: share }) : null;
}

/** A month of the cash flow window, as `OverviewMonth` has it. */
interface FlowMonth {
  month: string;
  spendCents: number | null;
  largeCents: number;
  complete: boolean;
}

/** The complete months with a spending sum, the only ones a dearest or cheapest month is picked from. */
function wholeMonths(months: readonly FlowMonth[]) {
  return months.flatMap((m) => (m.complete && m.spendCents !== null ? [{ month: m.month, spendCents: m.spendCents, largeCents: m.largeCents }] : []));
}

/** The dearest complete month, with the large purchases in it when it had any. Null under six complete months. */
export function priciestMonthFinding(months: readonly FlowMonth[]): Finding | null {
  const whole = wholeMonths(months);
  if (whole.length < MIN_MONTHS_PICKED) return null;
  const top = whole.reduce((a, b) => (b.spendCents > a.spendCents ? b : a));
  return top.largeCents > 0
    ? finding("finding.month_priciest_large", "sum", { monthMonth: top.month, sumCents: top.largeCents })
    : finding("finding.month_priciest", "sum", { monthMonth: top.month, sumCents: top.spendCents });
}

/** The cheapest complete month. Null under six complete months. */
export function cheapestMonthFinding(months: readonly FlowMonth[]): Finding | null {
  const whole = wholeMonths(months);
  if (whole.length < MIN_MONTHS_PICKED) return null;
  const low = whole.reduce((a, b) => (b.spendCents < a.spendCents ? b : a));
  return finding("finding.month_cheapest", "sum", { monthMonth: low.month, sumCents: low.spendCents });
}

/** Whether the usual month leaves money or runs short. Null under two complete months. */
export function usualMonthFinding(totals: { months: number; averageRegularNetCents: number } | null): Finding | null {
  if (!totals || totals.months < 2) return null;
  const net = totals.averageRegularNetCents;
  return net < 0 ? finding("finding.usual_deficit", "sum", { sumCents: -net }) : finding("finding.usual_surplus", "sum", { sumCents: net });
}

/** What the bills leave after the pays in the coming months, as the range from the smallest to the largest. Null when no month has a sum. */
export function comingFinding(coming: readonly { afterCents: number | null }[] | null): Finding | null {
  const sums = (coming ?? []).flatMap((m) => (m.afterCents === null ? [] : [m.afterCents]));
  if (sums.length === 0) return null;
  return finding("finding.coming_range", "range", { lowCents: Math.min(...sums), highCents: Math.max(...sums) });
}

/** Menot kategorioittain, first screen: the group that took the most; much debt service is told as its own sentence. */
export function spendGroupFinding(report: { totalCents: number; groups: readonly { group: string; totalCents: number; share: number; categories: readonly { kind: string }[] }[] }): Finding | null {
  const first = report.groups.reduce<(typeof report.groups)[number] | null>((a, g) => (a === null || g.totalCents > a.totalCents ? g : a), null);
  if (!first || report.totalCents <= 0 || report.groups.filter((g) => g.totalCents > 0).length < MIN_ROWS_RANKED) return null;
  if (first.share > 0.5 && first.categories.length > 0 && first.categories.every((c) => c.kind === "debt")) return finding("finding.spend_debt", "share", { shareShare: first.share });
  return first.share >= TOP_GROUP_SHARE ? finding("finding.spend_group", "share", { label: first.group, shareShare: first.share }) : null;
}

/** The three largest category rows as a share of the spending. Null under four rows with spending. */
export function topThreeFinding(report: { totalCents: number; groups: readonly { categories: readonly { totalCents: number }[] }[] }): Finding | null {
  const rows = report.groups.flatMap((g) => g.categories.map((c) => c.totalCents)).filter((c) => c > 0).sort((a, b) => b - a);
  if (rows.length <= MIN_ROWS_RANKED || report.totalCents <= 0) return null;
  const share = rows.slice(0, 3).reduce((sum, c) => sum + c, 0) / report.totalCents;
  return finding("finding.categories_top_three", "share", { shareShare: share });
}

/** Laskut, first screen: how much of this month's bills is paid. Null when the month has no bills. */
export function billsMonthFinding(month: { billsCents: number; paidCents: number } | undefined): Finding | null {
  if (!month) return null;
  if (month.billsCents > 0 && month.paidCents <= 0) return finding("finding.bills_none_paid", "left", { leftCents: month.billsCents });
  if (month.billsCents > 0) return finding("finding.bills_some_paid", "left", { paidCents: month.paidCents, leftCents: month.billsCents });
  return month.paidCents > 0 ? finding("finding.bills_all_paid", "paid", { paidCents: month.paidCents }) : null;
}

/** The months of the year ahead in which the bills exceed the pays, with what they exceed them by in all. Null when no month does. */
export function shortMonthsFinding(months: readonly { afterCents: number | null }[]): Finding | null {
  const short = months.flatMap((m) => (m.afterCents !== null && m.afterCents < 0 ? [-m.afterCents] : []));
  return short.length === 0 ? null : finding("finding.bills_short_months", "sum", { count: short.length, sumCents: short.reduce((sum, c) => sum + c, 0) });
}

/** What the fixed costs take of the income. Null without the share. */
export function fixedShareFinding(fixedShare: number | null): Finding | null {
  return fixedShare === null ? null : finding("finding.fixed_share", "share", { shareShare: fixedShare });
}

/** What to set aside each month for the bills that come seldom. Null without any. */
export function reserveFinding(reserveMonthlyCents: number): Finding | null {
  return reserveMonthlyCents > 0 ? finding("finding.reserve", "sum", { sumCents: reserveMonthlyCents }) : null;
}

/** The text of a value by its kind. */
function shown(name: string, value: string | number, lang: Language): string | number {
  if (name.endsWith("Cents")) return formatEur(Number(value), false, lang);
  if (name.endsWith("Month")) return monthNameIn(String(value), lang).replace(/^./u, (c) => c.toLocaleUpperCase(lang));
  if (name.endsWith("Share")) return `${Math.round(Number(value) * 100)}${lang === "en" ? "%" : " %"}`;
  if (name.endsWith("Date")) return formatFiDayMonth(String(value), lang);
  return value;
}

/** The holes of a finding as they fill its sentence: names without their kind, values written in the language. */
function holes(f: Finding, lang: Language): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(f.values)) out[name.replace(/(Cents|Month|Share|Date)$/, "")] = shown(name, value, lang);
  // a range reads "low–high" under one euro sign, and is one figure of the sentence
  if ("lowCents" in f.values && "highCents" in f.values) out.range = f.values.lowCents === f.values.highCents ? out.low! : `${out.low}–${out.high}`;
  return out;
}

/** The sentence of a finding. */
export function findingText(f: Finding, lang: Language): string {
  return messageIn(lang, f.key, holes(f, lang) as never);
}

/** The part of the sentence that is its key figure, as it stands in `findingText`. */
export function findingAccent(f: Finding, lang: Language): string {
  return String(holes(f, lang)[f.accent] ?? "");
}
