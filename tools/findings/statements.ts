/**
 * Every statement the product makes about money, as stable text: what the alerts say, Mikä muuttui (income) and the
 * spending change sentences. One block
 * per statement with its number and its calc, so a reviewer reads a change in what the product says as a text diff.
 * Last, the rows the product holds apart as large (`large`), what goes where by theme over the last twelve complete
 * months and the split bill questions (`behaviour`): no sentence of a page yet, so every one of them is quiet.
 */
import { buildAlerts } from "../../packages/core/src/analysis/alerts.ts";
import { type AnalysisContext, netSpend } from "../../packages/core/src/analysis/context.ts";
import { incomeBase, incomeChanges } from "../../packages/core/src/analysis/income-changes.ts";
import { largeIncome, largePurchases } from "../../packages/core/src/analysis/large.ts";
import type { DateRange } from "../../packages/core/src/analysis/period.ts";
import { splitCandidates } from "../../packages/core/src/behaviour/split.ts";
import { spendingChangeReport } from "../../packages/core/src/reports/spending-change.ts";
import { contextOf, type Household } from "./households.ts";

export const SOURCE_IDS = ["alerts", "income", "change", "large", "behaviour"] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export interface Statement {
  source: SourceId;
  household: string;
  /**
   * The product's own id: an alert, finding or income change id; `change:<view>:<months>`, `outcome:<finding id>`,
   * `large:<day>:<row id>`, and
   * `behaviour:split:<purchase id>` here.
   */
  id: string;
  /** The detector that made it: an alert's kind, `<area>:<kind>`, an income change kind, a change view. */
  kind: string;
  title: string;
  /** The number it stands on, "" when it has none (an alert). */
  figure: string;
  calc: string[];
  /** Rows behind it; null when the source names none. */
  rows: number | null;
  /** It says something moved or is worth acting on. A change sentence under its gate and a follow-up that waits are quiet. */
  loud: boolean;
}

/** Finnish formatting puts no-break spaces in numbers; a golden file reads better and diffs the same with plain ones. */
const plain = (s: string) => s.replace(/[  ]/g, " ");
const eur = (cents: number) => `${cents < 0 ? "-" : ""}${(Math.abs(cents) / 100).toFixed(2)} €`;

/** The period the overview opens on: the running month up to today (`parseRange` without a query). */
export function monthToDate(today: string): DateRange {
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

interface Run {
  h: Household;
  ctx: AnalysisContext;
  range: DateRange;
}

type Maker = (r: Run) => Omit<Statement, "source" | "household">[];

const MAKERS: Record<SourceId, Maker> = {
  alerts: ({ h, ctx, range }) =>
    buildAlerts(ctx, range, h.inputs).map((a) => ({ id: a.id, kind: a.kind, title: a.title, figure: "", calc: [a.detail, `tone ${a.tone}`], rows: null, loud: true })),
  income: ({ ctx, range }) => {
    const end = range.to < ctx.today ? range.to : ctx.today;
    return incomeChanges(incomeBase(ctx, end), end === ctx.today).map((c) => ({
      id: c.id,
      kind: c.kind,
      title: c.title,
      figure: `${eur(c.monthlyCents)} a month, ${eur(c.yearlyCents)} a year`,
      calc: [c.detail, ...(c.payer ? [`payer ${c.payer}`] : [])],
      rows: c.txIds.length,
      loud: true,
    }));
  },
  change: ({ ctx, range }) =>
    spendingChangeReport(ctx, range).views.map(({ view, sentence, quiet, bars, change: c }) => ({
      id: `change:${view}:${c.target.months[0]}..${c.target.months[c.target.months.length - 1]}`,
      kind: view,
      title: sentence,
      figure: `${eur(c.changeCents)} (now ${eur(c.nowCents)}, base ${eur(c.baseCents)}, gate ${eur(c.gateCents)})`,
      calc: bars.map((b) => `${b.label}: ${eur(b.cents)}${b.cause ? ` (${b.cause})` : ""}${b.season ? " season" : ""}`),
      rows: null,
      loud: !quiet,
    })),
  large: ({ ctx }) => {
    const purchases = largePurchases(ctx);
    const income = largeIncome(ctx);
    return ctx.txs
      .filter((t) => purchases.has(t.id) || income.has(t.id))
      .map((t) => {
        const bought = purchases.has(t.id);
        return { id: `large:${t.bookingDate}:${t.id}`, kind: bought ? "purchase" : "income", title: t.merchant, figure: eur(bought ? netSpend(t) : t.flows.income), calc: [`category ${t.category}`], rows: 1, loud: false };
      });
  },
  behaviour: ({ ctx }) => {
    const split = splitCandidates(ctx);
    return [
      ...split.questions.map((q) => ({
        id: `behaviour:split:${q.purchaseId}`,
        kind: "question",
        title: `${q.payee} ${q.day}: ${q.shares.value.map(eur).join(" + ")} back (${q.shares.confidence})`,
        figure: eur(q.purchaseCents),
        calc: [`left to the household ${eur(q.leftCents)}`],
        rows: q.shares.evidence.length,
        loud: false,
      })),
      ...split.busyPayers.map((b) => ({ id: `behaviour:busy:${b.key}`, kind: "question", title: `a payer of ${b.rows} payments in 90 days, ${b.busyDays} busy days`, figure: "", calc: [], rows: b.rows, loud: false })),
    ];
  },
};

/** Every statement of the given sources about one household, sorted by source and id. */
export function statements(h: Household, sources: readonly SourceId[] = SOURCE_IDS): Statement[] {
  const ctx = contextOf(h);
  const run: Run = {
    h,
    ctx,
    range: monthToDate(h.today),
  };
  return SOURCE_IDS.filter((s) => sources.includes(s)).flatMap((source) =>
    MAKERS[source](run)
      .map((s) => ({ source, household: h.name, ...s, title: plain(s.title), figure: plain(s.figure), calc: s.calc.map(plain) }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  );
}

/** One block: a header line, then the title, the figure, each calc line and the row count, indented. */
export function formatStatement(s: Statement): string {
  const lines = [`${s.source} · ${s.household} · ${s.id}${s.loud ? "" : " (quiet)"}`, `  ${s.title}`];
  if (s.figure) lines.push(`  = ${s.figure}`);
  for (const c of s.calc) lines.push(`  | ${c}`);
  if (s.rows !== null) lines.push(`  rows ${s.rows}`);
  return lines.join("\n");
}

export function formatStatements(list: readonly Statement[]): string {
  return list.map(formatStatement).join("\n\n");
}
