/**
 * What stands out on the first page: at most five findings that the household may want to look at, each a line of
 * the panel Huomiot. A category far over its usual level this month, a bill or a card bill over its usual amount,
 * a new regular payment, a subscription that got dearer, a large purchase. Each finding is read from an
 * answer that already exists (`categorySpikes`, `newCharges`, `openPriceRises`, `largePurchases`, the recurring
 * series), so a finding and the report behind it never disagree. Ranked by what it costs in a month.
 */
// Decision: which few things of the last month to open first, before the household reads a whole list
import { getCategory } from "./categories.ts";
import { spendingLabel } from "./category-names.ts";
import { addDays, daysBetween, monthOf } from "./dates.ts";
import { DEFAULT_LANGUAGE, type Language } from "./locale.ts";
import { fold } from "./merchant.ts";
import { messageIn } from "./messages.ts";
import type { RecurringSeries } from "./recurring.ts";
import { BILL_SEASON_DAYS, BILL_SEASON_SHARE, BILL_UP_SHARE, INSIGHT_DAYS, INSIGHT_RISE_DAYS, INSIGHTS_MAX, INSIGHTS_PER_KIND } from "./thresholds.ts";
import { type IsoDate, NO_INPUTS, type UserInputs } from "./types.ts";
import { isLenderName } from "./wording.ts";
import { type AnalysisContext, type AnalysisTx, netSpend, recurringAt } from "./analysis/context.ts";
import { largePurchases } from "./analysis/large.ts";
import { newCharges } from "./analysis/new-charges.ts";
import { openPriceRises } from "./analysis/price-rises.ts";
import { categorySpikes } from "./analysis/spikes.ts";
import { gateFor } from "./analysis/usual.ts";

type InsightKind = "category_over" | "bill_up" | "card_bill_up" | "new_payment" | "price_rise" | "large_row";

export interface Insight {
  kind: InsightKind;
  /** Two to five words, in the reader's language: what kind of finding it is. */
  title: string;
  /** What it is about: a payee, or a category in the reader's language. */
  subject: string;
  /** The colour of the subject's category (`categoryTints`); null for a category outside the six largest. */
  tint: number | null;
  /** The sum of the finding in positive cents: the category's spending so far, the charge, the new price, the purchase. */
  cents: number;
  /**
   * `more`: the sum is this much over what it is set against (the category's usual level, the bill's usual amount, the old price), drawn as a rise. `yearly`: what the new payment costs in a
   * year, drawn as a plain chip. `against` is the chip's words for a screen reader. null for a single purchase.
   */
  chip: { kind: "more" | "yearly"; cents: number; against: string } | null;
  /** The rows behind it, as the filters of Tapahtumat. */
  link: { merchant?: string; category?: string; from?: IsoDate; to?: IsoDate };
  /** What the finding costs in a month, in cents: the excess over the usual, a new payment's or a rise's yearly cost over twelve, a purchase's sum. The order of the list. */
  impactCents: number;
}

const EMPTY_TINTS: ReadonlyMap<string, number> = new Map();

/** The rows of a series, oldest first. */
function rowsOf(s: RecurringSeries, byId: ReadonlyMap<string, AnalysisTx>): AnalysisTx[] {
  return s.transactionIds.map((id) => byId.get(id)).filter((t): t is AnalysisTx => t !== undefined && t.status === "booked");
}

/**
 * A category far over its usual level in the running month: the spikes of the spending change, set against the same days
 * of the usual month. The chip is the report's change (the figure less the usual level), as the category panel shows it;
 * the rise in ordinary purchases ranks it.
 */
function categoryOver(ctx: AnalysisContext, lang: Language, tints: ReadonlyMap<string, number>): Insight[] {
  const month = monthOf(ctx.today);
  const spiked = categorySpikes(ctx, month);
  if (!spiked) return [];
  const { found, spikes } = spiked;
  return spikes.map((r): Insight => ({
    kind: "category_over",
    title: messageIn(lang, "ins.category_over"),
    subject: spendingLabel(getCategory(r.category), lang),
    tint: tints.get(r.category) ?? null,
    cents: r.nowCents,
    chip: { kind: "more", cents: r.changeCents, against: messageIn(lang, "ins.against_usual") },
    link: { category: r.category, from: `${month}-01`, to: found.through },
    impactCents: r.moreCents,
  }));
}

/**
 * A bill of varying amount, or a card bill, whose latest charge is within `INSIGHT_DAYS` and a quarter over its usual amount
 * (`typicalAmountCents`, the figure the bill pages use) and over the gate of that level, unless the same bill a year before was as high: a winter's
 * electricity is the season.
 */
function billsUp(ctx: AnalysisContext, byId: ReadonlyMap<string, AnalysisTx>, lang: Language, tints: ReadonlyMap<string, number>): Insight[] {
  const since = addDays(ctx.today, -INSIGHT_DAYS);
  const found: Insight[] = [];
  for (const s of recurringAt(ctx, ctx.today)) {
    const card = s.category === "card_bill";
    if (!s.active || s.kind !== "bill" || (!card && (getCategory(s.category).kind !== "expense" || isLenderName(fold(s.merchant))))) continue;
    const rows = rowsOf(s, byId);
    const last = rows.at(-1);
    if (!last || last.bookingDate < since) continue;
    const cents = netSpend(last);
    const usual = s.typicalAmountCents;
    if (usual <= 0 || cents - usual < Math.max(gateFor(usual), BILL_UP_SHARE * usual)) continue;
    const yearAgo = addDays(last.bookingDate, -365);
    if (rows.some((t) => Math.abs(daysBetween(t.bookingDate, yearAgo)) <= BILL_SEASON_DAYS && netSpend(t) >= BILL_SEASON_SHARE * cents)) continue;
    found.push({
      kind: card ? "card_bill_up" : "bill_up",
      title: messageIn(lang, card ? "ins.card_bill_up" : "ins.bill_up"),
      subject: last.merchant,
      tint: tints.get(s.category) ?? null,
      cents,
      chip: { kind: "more", cents: cents - usual, against: messageIn(lang, "ins.against_usual") },
      link: { merchant: last.merchant },
      impactCents: cents - usual,
    });
  }
  return found;
}

/** The new regular payments and the price rises of the last two billing months that the household has not answered. */
function recurringNews(ctx: AnalysisContext, inputs: UserInputs, lang: Language, tints: ReadonlyMap<string, number>): Insight[] {
  const risen = addDays(ctx.today, -INSIGHT_RISE_DAYS);
  const fresh = newCharges(ctx, ctx.today, inputs).map(({ series: s }): Insight => ({
    kind: "new_payment",
    title: messageIn(lang, "ins.new_payment"),
    subject: s.merchant,
    tint: tints.get(s.category) ?? null,
    cents: s.typicalAmountCents,
    chip: { kind: "yearly", cents: s.yearlyCents, against: messageIn(lang, "ins.per_year") },
    link: { merchant: s.merchant },
    impactCents: Math.round(s.yearlyCents / 12),
  }));
  const rises = openPriceRises(ctx, ctx.today, inputs)
    .filter(({ series: s }) => s.priceChange!.date >= risen)
    .map(({ series: s, yearlyCents }): Insight => ({
      kind: "price_rise",
      title: messageIn(lang, "ins.price_rise"),
      subject: s.merchant,
      tint: tints.get(s.category) ?? null,
      cents: s.priceChange!.toCents,
      chip: { kind: "more", cents: s.priceChange!.toCents - s.priceChange!.fromCents, against: messageIn(lang, "ins.against_price") },
      link: { merchant: s.merchant },
      impactCents: Math.round(yearlyCents / 12),
    }));
  return [...fresh, ...rises];
}

/** A purchase of the household's `large` policy booked in the last `INSIGHT_DAYS`. */
function largeRows(ctx: AnalysisContext, byId: ReadonlyMap<string, AnalysisTx>, lang: Language, tints: ReadonlyMap<string, number>): Insight[] {
  const since = addDays(ctx.today, -INSIGHT_DAYS);
  const found: Insight[] = [];
  for (const id of largePurchases(ctx)) {
    const t = byId.get(id);
    if (!t || t.status !== "booked" || t.bookingDate < since || netSpend(t) <= 0) continue;
    found.push({
      kind: "large_row",
      title: messageIn(lang, "ins.large_row"),
      subject: t.merchant,
      tint: tints.get(t.category) ?? null,
      cents: netSpend(t),
      chip: null,
      link: { merchant: t.merchant, from: t.bookingDate, to: t.bookingDate },
      impactCents: netSpend(t),
    });
  }
  return found;
}

/** The first page's findings, the most costly first: at most `INSIGHTS_MAX`, and at most `INSIGHTS_PER_KIND` of one kind. Empty when nothing stands out. */
export function buildInsights(ctx: AnalysisContext, inputs: UserInputs = NO_INPUTS, lang: Language = DEFAULT_LANGUAGE, tints: ReadonlyMap<string, number> = EMPTY_TINTS): Insight[] {
  const byId = new Map(ctx.txs.map((t) => [t.id, t] as const));
  const all = [...categoryOver(ctx, lang, tints), ...billsUp(ctx, byId, lang, tints), ...recurringNews(ctx, inputs, lang, tints), ...largeRows(ctx, byId, lang, tints)].sort((a, b) => b.impactCents - a.impactCents || a.subject.localeCompare(b.subject));
  const perKind = new Map<InsightKind, number>();
  return all.filter((i) => {
    const n = perKind.get(i.kind) ?? 0;
    perKind.set(i.kind, n + 1);
    return n < INSIGHTS_PER_KIND;
  }).slice(0, INSIGHTS_MAX);
}
