import { DEFAULT_LANGUAGE, type Language } from "../locale.ts";
import { addDays, monthEnd, monthOf } from "../dates.ts";
import { cancelledSubjects } from "../commitments.ts";
import { flagLoanPayment } from "../loan-payment.ts";
import { cardsInFlight } from "./ahead-moves.ts";
import { buildHoldings, type Holdings } from "../holdings.ts";
import { type LoanProposal, loanProposals } from "../loan-detect.ts";
import { type BalanceInput, type IsoDate, NO_INPUTS, type UserInputs } from "../types.ts";
import { type DebtSplit, debtSplit } from "./debt-split.ts";
import { type CategoryTotal, categoryTints, categoryTotals, type TopCategories, topCategories } from "./category-totals.ts";
import { type AheadData, aheadBasis } from "./ahead.ts";
import { AHEAD_DAYS } from "../thresholds.ts";
import { type BalanceTimeline, buildBalanceTimeline } from "./balance-timeline.ts";
import { type AnalysisContext, type AnalysisTx, spendRows, spendTotals } from "./context.ts";
import { spendFigureCents } from "./counted.ts";
import { comparableWith } from "./coverage.ts";
import { fixedSeriesAt } from "./fixed-share.ts";
import { type MatchedPrevious, matchPrevious } from "./matched-fixed.ts";
import { type PeriodTotals, totalsOf } from "./flows.ts";
import { type MonthPace, monthPace } from "./forecast.ts";
import { buildFront, type Front } from "../front.ts";
import { buildOverview, type Overview } from "../overview.ts";
import { type DateRange, previousRange, toDayRange } from "./period.ts";
import { buildQuestions, type Questions, withoutRowIds } from "./questions.ts";

export type { CategoryTotal } from "./category-totals.ts";

/** A category of the month with what this month spent on it on the accounts both periods have, the sum its change is set against. */
type DashboardCategory = CategoryTotal & { comparedCents: number };

// the pace code lives in forecast.ts; these keep the names the package index has always exported


export interface DashboardData {
  range: { from: IsoDate; to: IsoDate; previousFrom: IsoDate };
  /**
   * False when the history does not reach back over the previous period on enough of the accounts (those left out may
   * carry at most a tenth of the period's spending): deltas and swings are hidden. Otherwise the
   * categories' `previousCents` are the sums of the accounts both periods have. In the running month the previous month is
   * read on a matched basis (`matchPrevious`): each monthly fixed series counts as many payments as this month has, and
   * `pace.previous.toToday` reads the same basis. `totals` never changes.
   */
  comparable: boolean;
  /** The range reaches today (from <= today <= to). The previous period is then cut to the same days. */
  running: boolean;
  totals: PeriodTotals;
  /** `totals.debtCents` in interest, repayments and what no evidence splits (ADR 0028): their sum is `totals.debtCents`. The cash figures do not change. */
  split: DebtSplit;
  categories: DashboardCategory[];
  /**
   * What the month has cost so far against the month before on the same days. The running month when the range
   * reaches today (the period can be longer than the month), else the month the range ends in.
   */
  pace: MonthPace;
  /** The days to the next payday, or 30 days when `ahead.reason` says there is none to wait for: pay days, bills and the three figures. null when the selected period does not include today. */
  ahead: AheadData | null;
  /** Nyt: the largest categories of the period as bars, each against the same days of the period before (`topCategories`). */
  top: TopCategories & {
    /** All spending including payments from savings, on the categories' own comparison basis. */
    comparison: { from: IsoDate; to: IsoDate; adjusted: boolean; changeCents: number } | null;
  };
  /** What the household has and owes today: the accounts, the cards with their limit and the loans. The same answer as `BalanceReport.holdings`. */
  holdings: Holdings;
  /** The tiles' figures no other field gives: the month's income against the usual, and the month's change of `holdings.netCents`. */
  overview: Overview;
  /** The tiles, the coming payments and the latest rows of the front page. null when `ahead` is, except for the month of the newest row where the data stops before the running month: its tiles, with nothing coming. */
  front: Front | null;
  /** The checking accounts' balance a day, 90 days back to 30 ahead, for the first page's line. null when the range does not include today or a counted account has no balance. For the month of the newest row where the data stops before the running month, the line ends on that row's day. */
  timeline: BalanceTimeline | null;
  /** How much of the last 365 days' money is classified, and the payees and loan payments that would mend it most. */
  questions: Questions;
}

/**
 * The month before read on the matched basis (`matchPrevious`) when `range` is the running month to date, else as it
 * is: its same-day rows less the dropped payments plus the added ones from the rest of that month. Other running
 * ranges (a year so far, a span of months) count payments a series is ahead by as real differences, so they stay as they are.
 * So does a month whose month before is shorter than today's day of the month (31.10. against September): that month is
 * read whole and its figure is labelled as the whole month, which a dropped payment would make smaller.
 */
function matchedPrevious(ctx: AnalysisContext, range: DateRange, inputs: UserInputs, rows: AnalysisTx[], sameDay: AnalysisTx[], previousTo: IsoDate): { matched: MatchedPrevious | null; previousRows: AnalysisTx[] } {
  const month = monthOf(ctx.today);
  const shorter = Number(previousTo.slice(8, 10)) < Number(ctx.today.slice(8, 10));
  if (range.from !== `${month}-01` || range.to < ctx.today || monthOf(range.to) !== month || shorter) return { matched: null, previousRows: sameDay };
  const later = spendRows(ctx, toDayRange({ from: addDays(previousTo, 1), to: monthEnd(monthOf(previousTo)) }));
  const matched = matchPrevious(fixedSeriesAt(ctx, ctx.today), cancelledSubjects(inputs, ctx.today), rows, sameDay, later);
  return { matched, previousRows: [...sameDay.filter((t) => !matched.dropped.has(t.id)), ...later.filter((t) => matched.added.has(t.id))] };
}

/**
 * What the period before `range` came to, read as the first page reads it for the running month: the same days of the month
 * before with the payments of each monthly fixed cost matched to this month's. null for any other range, which has no matched basis.
 */
export function matchedPreviousTotals(ctx: AnalysisContext, range: DateRange, inputs: UserInputs): PeriodTotals | null {
  const [from, to] = previousRange(range.from, ctx.today);
  const { matched, previousRows: rows } = matchedPrevious(ctx, range, inputs, spendRows(ctx, toDayRange(range)), spendRows(ctx, toDayRange({ from, to })), to);
  return matched ? totalsOf(rows.map((t) => t.flows)) : null;
}

/** How an account's bank balances stand against its rows, the tick beside its balance: they add up, they do not, or it cannot be told. */
export type ReconcileVerdict = "ok" | "diff" | "unknown";

/** One joint pool's running month: what each member paid above (positive) or under (negative) their share. */
export interface RunningPool {
  accountKey: string;
  month: string;
  lines: { owner: string; name: string; overCents: number }[];
}

/** What `GET /api/dashboard` sends: the dashboard with what the server adds (a verdict for each account and card, the joint pools' running month). */
export type DashboardAnswer = Omit<DashboardData, "holdings"> & {
  holdings: Omit<DashboardData["holdings"], "accounts" | "cards"> & {
    accounts: (DashboardData["holdings"]["accounts"][number] & { reconcile?: ReconcileVerdict })[];
    cards: (DashboardData["holdings"]["cards"][number] & { reconcile?: ReconcileVerdict })[];
  };
  settlement: RunningPool[];
};

/**
 * Everything the month page shows (Yhteenveto). Why a past month differed is the spending change report's usual view.
 * `balances` and `inputs` are what the cached context does not hold: the
 * account balances and the user's marks and expected bills, read per request. `proposals` are the member's own and feed
 * the questions; `scopeProposals` are those of the view asked for (a joint loan's whole payment in the household's view)
 * and feed the total of unsaved loans.
 */
export function buildDashboard(ctx: AnalysisContext, range: DateRange, accountBalances: readonly BalanceInput[] = [], inputs: UserInputs = NO_INPUTS, proposals: readonly LoanProposal[] = loanProposals(ctx, inputs), lang: Language = DEFAULT_LANGUAGE, scopeProposals: readonly LoanProposal[] = proposals): DashboardData {
  const balances = cardsInFlight(ctx, flagLoanPayment(ctx, accountBalances));
  // a running period is compared with the same days of the previous one, or the
  // salary on the 15th makes the first nine days look like a loss of income
  const running = range.from <= ctx.today && ctx.today <= range.to;
  const [previousFrom, previousTo] = previousRange(range.from, running ? ctx.today : range.to);
  const span = { from: previousFrom, to: previousTo };
  // the accounts both periods have the whole of: the earlier period is summed on those only, as the summary report does
  const compared = comparableWith(ctx, span, range);
  const shared = compared?.shared ?? null;
  const comparable = shared !== null;
  const onShared = (rows: AnalysisTx[]) => (shared ? rows.filter((t) => shared.has(t.accountId)) : rows);
  const rows = spendRows(ctx, toDayRange(range));
  const previousRows = spendRows(ctx, toDayRange(span));
  const totals = spendTotals(ctx, toDayRange(range));
  // a monthly fixed cost one month booked by now and the other has not is a matter of timing: the month before is read with
  // as many payments of it as this month has, in the two same-day lines alike. This month's own totals never change.
  const { matched, previousRows: previousMatched } = matchedPrevious(ctx, range, inputs, rows, previousRows, previousTo);
  const matchedBefore = onShared(previousMatched);
  const comparedNow = new Map<string, number>();
  for (const t of onShared(rows)) if (t.spend) comparedNow.set(t.category, (comparedNow.get(t.category) ?? 0) + t.spend);
  const categories = categoryTotals(rows, matchedBefore).map((c) => ({ ...c, comparedCents: comparedNow.get(c.category) ?? 0 }));
  // the data stops before the running month and the range is the month of its newest row: that month is the page, as a running one is, with no days ahead
  const newest = ctx.txs.at(-1)?.bookingDate ?? null;
  const ended = !running && newest !== null && range.from <= newest && newest <= range.to;
  const basis = running || ended ? aheadBasis(ctx, balances, inputs) : null;
  const ahead = running && basis ? basis.ahead : null;
  const overview = buildOverview(ctx, range, lang);
  const pace = monthPace(ctx, monthOf(running ? ctx.today : range.to), ctx.today < range.to ? ctx.today : range.to, matched);
  const tints = categoryTints(ctx);
  const top = topCategories(categories, comparable, lang, tints);
  // Include categories seen only in the earlier period. A change of accounts
  // can leave individual bars comparable while the whole is not.
  const comparison = compared && !compared.leftOut ? {
    from: previousFrom, to: previousTo,
    adjusted: !!matched && (matched.dropped.size > 0 || matched.added.size > 0),
    changeCents: top.totalCents - spendFigureCents(matchedBefore),
  } : null;
  const front = buildFront(ctx, ahead, overview, pace, ended ? monthOf(range.to) : null);
  const counted = basis ? balances.filter((b) => basis.checking.some((c) => c.id === b.id)) : [];
  // Tulossa's 30 days, then what the second payday period adds (its rows beyond them and its pay, which Tulossa leaves out), so the line reaches the pay after the next one
  const [firstPeriod, ...laterPeriods] = basis?.coming ?? [];
  const later = laterPeriods.at(-1);
  const beyond = (r: { date: IsoDate; source: string }) => r.date > addDays(ctx.today, AHEAD_DAYS) || (r.source === "income" && !!firstPeriod && r.date > firstPeriod.to);
  const cards = balances.filter((b) => b.type === "credit_card");
  const timeline = !basis || !front || basis.ahead.missing === "balance"
    ? null
    : ahead
      ? buildBalanceTimeline(ctx, counted, cards, [...front.upcoming.rows, ...laterPeriods.flatMap((p) => p.rows).filter(beyond)], ahead.everydayPerDayCents, later?.to ?? ctx.today, undefined, ahead.everydayHighPerDayCents > ahead.everydayLowPerDayCents ? { lowCents: ahead.everydayLowPerDayCents, highCents: ahead.everydayHighPerDayCents } : undefined)
      : buildBalanceTimeline(ctx, counted, cards, [], 0, newest!, newest!);

  return {
    range: { from: range.from, to: range.to, previousFrom },
    comparable,
    running,
    totals,
    split: debtSplit(ctx, range, inputs),
    categories,
    pace,
    ahead,
    top: { ...top, comparison },
    holdings: buildHoldings(ctx, balances, inputs, scopeProposals),
    overview,
    front,
    timeline,
    questions: withoutRowIds(buildQuestions(ctx, range, inputs, proposals)),
  };
}
