/**
 * The answer of `GET /api/transactions`: the rows of the accounts in view as the bank booked them, in both views. In the
 * own view a row of a joint account carries the viewer's part beside its amount (`partCents`). The sums are the flows
 * of the rows as the front page adds them up, and null while the context is older than the rows. A row has the category
 * and the transfer mark the view counts it by, so the list, its sums and the front page say the same of it. A payment
 * that arrived short carries its fee as its part.
 */
import { addMonths, type AnalysisContext, type AnalysisTx, calendarDays, calendarFits, cardRowText, categoryTints, regionOf, cumulativeOut, type Flows, homeCountryOf, monthEnd, loweredRows, matchedPreviousTotals, moneyBins, partCents, partRowId, totalsOf } from "@banking/core";
import { extensionRowFields } from "../extensions.ts";
import { parseDateRange } from "../platform/validate.ts";
import { parseScope, requestInputs, rowsInView } from "./analysis.ts";
import type { Services } from "./context.ts";
import { withoutWrongBills } from "./wrong-bills.ts";
import { memoOn } from "./context-memo.ts";
import { builtinWordsOfRows, ownRulesOfRows, publicTx } from "./rules.ts";

// the strip's histogram bins at most the last hundred years of a span (1 201 month bins, about 70 kB): no household's bank
// rows reach that far, and a span of 1900 to 2199 would be 3 600 bins (210 kB) on every load of the list
const HISTOGRAM_YEARS = 100;
const histogramFrom = (span: { from: string; to: string }): string => {
  const first = `${String(Number(span.to.slice(0, 4)) - HISTOGRAM_YEARS).padStart(4, "0")}-${span.to.slice(5, 7)}-01`;
  return span.from > first ? span.from : first;
};

// the rows of the context by id, built once for the context and shared with the review queue, which keeps the same map under this name
const rowsOf = (ctx: AnalysisContext) => memoOn(ctx, "review:rows-by-id", null, () => new Map(ctx.txs.map((t) => [t.id, t])));

/** The country each card account of the view is at home in (core `homeCountryOf`), from the rows that name one. */
const cardHomes = (ctx: AnalysisContext) =>
  memoOn(ctx, "card-homes", null, () => {
    const named = new Map<string, string[]>();
    for (const t of ctx.txs) {
      const country = cardRowText(t.counterparty)?.country;
      if (country) named.set(t.accountId, [...(named.get(t.accountId) ?? []), country]);
    }
    return new Map([...named].map(([id, countries]) => [id, homeCountryOf(countries)]));
  });

/** What a card row's text says of itself: the country of a purchase made away from the card's home, and the sum in the currency it was paid in. */
function cardFacts(t: { accountId: string; counterparty: string | null }, homes: ReadonlyMap<string, string | null>) {
  const row = cardRowText(t.counterparty);
  if (!row) return {};
  const home = homes.get(t.accountId);
  const region = regionOf(row.country);
  const abroad = home && row.country !== home ? { country: row.country, ...(region ? { region } : {}) } : null;
  return abroad || row.original ? { cardRow: { ...abroad, ...(row.original ? { original: row.original } : {}) } } : {};
}

/** The query of the list, as the route reads it: strings by name, and `limit` and `offset` already read as numbers. */
export interface TransactionsQuery {
  from?: string;
  to?: string;
  accountId?: string;
  category?: string;
  kind?: string;
  /** "1" leaves the rows that moved money between own accounts out of the list; the sums still count them as they always do. */
  hideTransfers?: string;
  merchant?: string;
  /** The last four digits of a paying card: only the rows it paid. */
  card?: string;
  q?: string;
  scope?: string;
  limit?: number;
  offset?: number;
  /** The days the strip's figures are set against: with both, the answer has `against`, the change of each sum from those days to the listed ones. */
  againstFrom?: string;
  againstTo?: string;
  /** "1" asks for `cumulative`, the running money out of a period that is one calendar month from its first day. */
  cumulative?: string;
}

interface DayOuts {
  date: string;
  count: number;
  outCents: number;
}

/** One month's running money out, a figure per day; the month before and the same month a year before only when they have rows. */
interface CumulativeLines {
  month: string;
  now: number[] | null;
  before: { month: string; cents: number[] } | null;
  yearAgo: { month: string; cents: number[] } | null;
}

/**
 * The period's spending as a running sum beside the same filter over the month before and the month a year before, each
 * from the day sums of `listed`, so the line's end is the strip's Menot to the cent. Null unless the period starts on the
 * first of a month and ends in it. The running month stops at today.
 */
async function cumulativeLines(s: Services, userId: string, q: TransactionsQuery, nowDays: DayOuts[]): Promise<CumulativeLines | null> {
  const range = parseDateRange(q.from || undefined, q.to || undefined);
  if (!range.from || !range.to || range.from.slice(0, 7) !== range.to.slice(0, 7) || range.from.slice(8) !== "01") return null;
  const month = range.from.slice(0, 7);
  const through = range.to < s.today() ? range.to : s.today();
  const other = async (m: string) => {
    const { days } = await listed(s, userId, { ...q, from: `${m}-01`, to: monthEnd(m), limit: 1, offset: undefined });
    const cents = cumulativeOut(days, m, monthEnd(m));
    return cents && { month: m, cents };
  };
  return { month, now: cumulativeOut(nowDays, month, through), before: await other(addMonths(month, -1)), yearAgo: await other(addMonths(month, -12)) };
}

export async function transactionsView(s: Services, userId: string, q: TransactionsQuery) {
  const { againstFrom, againstTo, cumulative, ...base } = q;
  const first = await listed(s, userId, base);
  const now = first.answer;
  const lines = cumulative === "1" ? { cumulative: await cumulativeLines(s, userId, base, first.days) } : {};
  const range = againstFrom && againstTo ? parseDateRange(againstFrom, againstTo) : null;
  if (!range || now.inCents === null || now.outCents === null) return { ...now, ...lines, against: null };
  const change = (a: number | null, b: number | null): number | null => (a !== null && b !== null ? a - b : null);
  // the whole running month is read as the first page reads it: the month before with its fixed costs matched up (`matchedPreviousTotals`)
  const own = parseDateRange(base.from || undefined, base.to || undefined);
  const matched = !narrowsList(base) && own.from && own.to ? await matchedBefore(s, userId, base.scope, { from: own.from, to: own.to }) : null;
  if (matched) return { ...now, ...lines, against: { inCents: now.inCents - matched.incomeCents, outCents: now.outCents - matched.expenseCents, netCents: change(now.netCents, matched.incomeCents - matched.expenseCents), leftCents: change(now.leftCents, matched.leftCents) } };
  // any other period: the same filter over the days before, one row asked for, so only its sums count
  const then = await listedView(s, userId, { ...base, ...range, limit: 1, offset: undefined });
  if (then.inCents === null || then.outCents === null) return { ...now, ...lines, against: null };
  return { ...now, ...lines, against: { inCents: now.inCents - then.inCents, outCents: now.outCents - then.outCents, netCents: change(now.netCents, then.netCents), leftCents: change(now.leftCents, then.leftCents) } };
}

/** A filter narrows the list to the rows it names, so the front page's figures are not its figures. Hiding transfers narrows no sum, so the change stays the front page's. */
const narrowsList = (q: TransactionsQuery): boolean => !!(q.accountId || q.category || q.kind === "income" || q.merchant || cardOf(q) || q.q?.trim());
/** The card a query names: four digits, anything else names none. */
const cardOf = (q: Pick<TransactionsQuery, "card">): string | undefined => (/^\d{4}$/.test(q.card ?? "") ? q.card : undefined);

async function matchedBefore(s: Services, userId: string, scope: string | undefined, range: { from: string; to: string }) {
  const { ctx, accounts } = await s.analysis.get(s, userId, parseScope(scope));
  const { inputs } = await requestInputs(s, userId, accounts);
  return matchedPreviousTotals(withoutWrongBills(ctx, inputs.marks), range, inputs);
}

const listedView = async (s: Services, userId: string, q: TransactionsQuery) => (await listed(s, userId, q)).answer;

async function listed(s: Services, userId: string, q: TransactionsQuery) {
  const repo = s.finance(userId);
  const range = parseDateRange(q.from || undefined, q.to || undefined);
  const { shared, own, ctx } = await rowsInView(s, userId, parseScope(q.scope));
  const filter = {
    from: range.from,
    to: range.to,
    accountId: q.accountId,
    category: q.category,
    kind: q.kind === "income" ? ("income" as const) : undefined,
    merchant: q.merchant,
    card: cardOf(q),
    hideTransfers: q.hideTransfers === "1",
    q: q.q?.slice(0, 100),
    limit: q.limit,
    offset: q.offset,
    own,
  };
  const { total, hidden, ids, days: counts, items: stored } = await repo.listTransactions(filter, shared.map((a) => a.id));
  // the strip's figures, the histogram's bars and each day's sums are the flows of the matching rows, as the front page adds
  // them up: a refund lowers Menot, a loan account's row and a move between own accounts are neutral, what lands on savings
  // is saved, a short payment's fee is spent, and a card bill whose statement is read stands at what its rows leave of it
  // beside those rows on their own days (`spendRows`; the rows stand beside it only when no filter narrows the list)
  const rowsById = rowsOf(ctx);
  const listed: AnalysisTx[] = [];
  // a split row is in the context as its parts (ADR 0032): the list keeps the one row and the sums count the parts; a row whose parts no longer add up is in the context whole
  const partsOfRow = new Map<string, { amountCents: number; category: string; seq: number }[]>();
  for (const p of await repo.allTransactionParts()) partsOfRow.set(p.transactionId, [...(partsOfRow.get(p.transactionId) ?? []), p]);
  const splits = new Map<string, { amountCents: number; category: string }[]>();
  // a row the view cuts to nothing has no row in the context and counts nothing; any other row missing belongs to a newer read
  // than the context the sums come from, and no figure is told then
  let updating = false;
  for (const id of ids) {
    const row = rowsById.get(id);
    const parts = partsOfRow.get(id)?.map((p) => rowsById.get(partRowId(id, p.seq)));
    if (row) listed.push(row);
    else if (parts?.length && parts.every((r) => r)) {
      // a category filter counts the parts in that category, as the row is listed for them; the row shows all its parts
      listed.push(...(parts as AnalysisTx[]).filter((r) => !q.category || r.category === q.category));
      splits.set(id, (parts as AnalysisTx[]).map((r) => ({ amountCents: r.amountCents, category: r.category })));
    } else if (own.shares?.get(id)?.cents !== 0) updating = true;
  }
  const narrowed = !!(q.accountId || q.category || q.kind === "income" || q.merchant || cardOf(q) || q.q?.trim());
  const explained = narrowed ? [] : ctx.explained.filter((t) => (!range.from || t.bookingDate >= range.from) && (!range.to || t.bookingDate <= range.to));
  // a narrowed list holds only the rows it names: its bill stays whole, as its row says, and the purchases it paid are not its rows
  const counted = narrowed ? listed : [...loweredRows(ctx, listed), ...explained];
  const flowsOfDay = new Map<string, Flows[]>();
  for (const t of counted) flowsOfDay.set(t.bookingDate, [...(flowsOfDay.get(t.bookingDate) ?? []), t.flows]);
  const countOfDay = new Map(counts.map((d) => [d.date, d.count]));
  const days = [...new Set([...countOfDay.keys(), ...flowsOfDay.keys()])].sort().map((date) => {
    const { incomeCents, expenseCents, savedCents } = totalsOf(flowsOfDay.get(date) ?? []);
    // the rows that moved money each way: the chart names the count of the direction it draws, as the lead above the list does
    const dayFlows = flowsOfDay.get(date) ?? [];
    const outCount = dayFlows.filter((f) => totalsOf([f]).expenseCents > 0).length;
    const inCount = dayFlows.filter((f) => totalsOf([f]).incomeCents > 0).length;
    return { date, count: countOfDay.get(date) ?? 0, outCount, inCount, inCents: incomeCents, outCents: expenseCents, netCents: incomeCents - expenseCents - savedCents };
  });
  const { incomeCents: inCents, expenseCents: outCents, savedCents, leftCents } = totalsOf(counted.map((t) => t.flows));
  const items = stored.map((t) => ({ ...t, ...own.told.get(t.id) }));
  // the colour of a category is the same on every page and under every filter (`categoryTints`)
  const tints = categoryTints(ctx);
  // which company and industry an "industry" category came from, shown on hover; a shared row's category came from its
  // owner's lookups, so the owners' requests count too. The extensions' fields and the viewer's own rule a row's category
  // came from (named by the row's detail) read the rows only, so the three run together.
  const [industry, extra, ownRules, notes] = await Promise.all([
    repo.industryDetails(
      items.filter((t) => t.categorySource === "industry").map((t) => t.merchant),
      shared.map((a) => a.userId),
    ),
    extensionRowFields(s, userId, items.filter((t) => t.userId === userId)),
    ownRulesOfRows(s, ctx, userId, items),
    repo.notesOf(items.filter((t) => t.userId === userId).map((t) => t.id)),
  ]);
  const builtinWords = await builtinWordsOfRows(s, ctx, userId, items, ownRules);
  const homes = cardHomes(ctx);
  // the period the sums cover: the filter's, or from the first to the last matching row
  const span = days.length ? { from: range.from ?? days[0]!.date, to: range.to ?? days[days.length - 1]!.date } : null;
  const onPage = new Set(items.map((t) => t.bookingDate));
  const answer = {
    total,
    hidden,
    tints: Object.fromEntries(tints),
    inCents: updating ? null : inCents,
    outCents: updating ? null : outCents,
    netCents: updating ? null : inCents - outCents,
    // what the rows move onto savings accounts or into savings categories (negative: taken out); Tulos is netCents less this
    // (and plus the credit the rows draw, which no row of an ordinary month holds)
    savedCents: updating ? null : savedCents,
    leftCents: updating ? null : leftCents,
    span,
    // the totals strip's histogram and each listed day's whole sums
    histogram: span && !updating ? moneyBins(days, histogramFrom(span), span.to) : null,
    // a span of over three months and up to a year: the money out of each day, for the calendar that stands for the bars
    ...(span && !updating && calendarFits(span.from, span.to) ? { calendar: calendarDays(days.map((d) => ({ date: d.date, cents: d.outCents }))) } : {}),
    // the row count of a day only feeds the histogram's bins; the day's sums are the answer
    daySums: updating ? [] : days.filter((d) => onPage.has(d.date)).map(({ count: _count, outCount: _outCount, inCount: _inCount, ...sums }) => sums),
    items: items.map((t) => {
      const part = own.parts.get(t.accountId);
      const share = own.shares?.get(t.id);
      const fee = own.fees?.get(t.id);
      return {
        ...publicTx(t),
        own: t.userId === userId,
        tint: tints.get(t.category) ?? null,
        // a payment that arrived short is listed whole, as a transfer, and counts as its fee: the figure the row's part shows
        ...(fee ? { partCents: -fee } : share ? { partCents: share.cents, ...(share.openCents !== 0 ? { openCents: share.openCents } : {}) } : part ? { partCents: partCents(t.amountCents, part) } : {}),
        ...(industry.has(t.merchant) && t.categorySource === "industry" ? { industry: industry.get(t.merchant) } : {}),
        ...(splits.has(t.id) ? { split: splits.get(t.id) } : {}),
        ...(notes.has(t.id) ? { note: notes.get(t.id) } : {}),
        ...(ownRules.has(t.id) ? { ownRule: ownRules.get(t.id) } : {}),
        ...(builtinWords.has(t.id) ? { builtinWord: builtinWords.get(t.id) } : {}),
        ...cardFacts(t, homes),
        ...extra.get(t.id),
      };
    }),
  };
  return { answer, days };
}
