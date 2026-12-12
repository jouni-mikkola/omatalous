/**
 * Tarkistettavat: every question the app cannot settle itself, in one queue ordered by the money at stake. Each source
 * keeps its own answer route (rules, payer roles, marks, loans, account answers); this only gathers and orders, so an
 * answer given here changes what the old card's answer changed.
 */
import { addDays, type AnalysisContext, type AnalysisTx, billCents, billDueSubject, buildHousing, buildQuestions, cancelledSubjects, countingMark, dueConsents, getCategory, type HouseholdMember, householdWords, isCancelled, isBenefitCard, isCashDeposit, isOwnMoneyService, isUnknownMerchant, marksBySubject, memberOfRow, missedOn, netSpend, newCharges, openPriceRises, payeeGuesser, payerRoleOf, type RecurringSeries, seriesMarkSubject, type UserInputs } from "@banking/core";
import type { User } from "../db/rows.ts";
import { extensionQuestions } from "../extensions.ts";
import { connectionView } from "./accounts.ts";
import { requestInputs } from "./analysis.ts";
import { visibleTo } from "./visible-accounts.ts";
import { RequestReads } from "./request-reads.ts";
import type { Services } from "./context.ts";
import { memoOn } from "./context-memo.ts";
import { connectionsOnce } from "./freshness.ts";
import { fetchItems, syncFailingItems } from "./review-fetch.ts";
import { industryMap } from "./enrich.ts";
import { settledTrace } from "./money-trace.ts";
import { reconcileOf } from "./reconcile.ts";
import { loanDriftItems, loanTermsListItems } from "./review-loan-terms.ts";
import { memberMoneyItems, membersOf } from "./review-members.ts";
import { moneyBackItems } from "./review-money-back.ts";
import { setupItems } from "./setup.ts";
import type { OwnView } from "./review-own.ts";
import type { ReviewItem, Source, Sourced, SubscriptionItem } from "./review-types.ts";
import { unresolvedItems } from "./review-unresolved.ts";
import { REVIEW_SEEN } from "./security.ts";
import { temporaryIsLong } from "./users.ts";
import { withoutWrongBills } from "./wrong-bills.ts";

/**
 * A question with money at stake over a year below this waits among the small ones: the page asks it after every
 * other question, and the header's mark and the page's count say it like any other. Only the kinds whose `cents` is a yearly
 * figure can be small; a consent, a balance, a bill, a row or a password never is, and an item with no money in it (cents 0) is not.
 */
const SMALL_QUESTION_CENTS = 10_000;
const CAN_BE_SMALL: ReadonlySet<string> = new Set(["payee_out", "payee_in", "payer", "split", "subscription", "extension"]);

/** The rows an item sends at most: the card shows three and opens the rest. */
const ROWS = 24;
/** What a row of money put into a cash machine is called: the merchant of such a row is the machine's, "Käteisnosto". */
const CASH_DEPOSIT_NAME = "Käteispano";

export interface Review {
  items: ReviewItem[];
}

/**
 * Every question `buildQuestions` asks today, read by the payees' and payers' source and by the rows' one. No proposals:
 * the loans and plans come from their own source with the placed loans too, so nothing is asked twice.
 */
const questionsOf = ({ ctx, inputs, stamp }: OwnView, today: string) => memoOn(ctx, "review:questions", [today, stamp], () => buildQuestions(ctx, { from: today, to: today }, inputs, [], Infinity).items);

/** The questions of the front page's old card (payees, payers), all of them. */
const front: Source = async (s, userId, own) => {
  const { ctx, accounts, stamp } = own;
  const today = s.today();
  const repo = s.finance(userId);
  const [rules, industries] = await Promise.all([repo.listRules(), industryMap(repo)]);
  const household = householdWords([own.viewer.displayName, ...accounts.map((a) => a.holder)]);
  const members = await own.members();
  const memberArgs = members.map((m) => [m.id, m.name ? [...m.name] : null, [...m.ibans]]);
  return memoOn(ctx, "review:front", [today, stamp, rules, [...industries], [...household], memberArgs], () => {
    const byId = new Map(ctx.txs.map((t) => [t.id, t]));
    const rank = payeeGuesser({ rows: ctx.txs, rules, industries, household });
    return questionsOf(own, today).flatMap((q): Sourced[] => {
      if (q.kind === "payer") {
        const { offMedianCents: _off, ...rest } = q;
        // money from another member is never the viewer's own money at another bank, as the member's own question says too
        const ofMember = (q.rowIds ?? []).some((id) => {
          const row = byId.get(id);
          const member = row && memberOfRow(members, row, userId);
          return !!member && member.id !== userId;
        });
        if (!ofMember) return [{ ...rest, id: `payer:${q.key}` }];
        return [{ ...rest, id: `payer:${q.key}`, options: rest.options.filter((r) => r !== "own_money"), proposal: rest.proposal === "own_money" ? null : rest.proposal }];
      }
      if (q.kind === "loan" || q.kind === "plan") return [];
      if (q.kind === "payee_out" && isBenefitCard(q.merchant)) return [{ ...q, id: `${q.kind}:${q.merchant}`, picks: BENEFIT_PICKS, benefit: true }];
      // the picks are the kinds this payee may be, never the household's most used categories, which say nothing of it
      const { candidates, guess, person } = rank(q.merchant, q.kind === "payee_in" ? "in" : "out");
      const picks = person ? [q.kind === "payee_in" ? "p2p_in" : "p2p"] : candidates.map((c) => c.category).slice(0, PICKS);
      return [{ ...q, id: `${q.kind}:${q.merchant}`, picks, ...(guess ? { guess: { category: guess.category, reason: guess.reason } } : {}) }];
    });
  });
};

/** What a benefit wallet's money goes to: lunch, sport, culture. "Muu kategoria…" is the rest. */
const BENEFIT_PICKS = ["restaurants", "fitness", "entertainment"];

/** How many quick picks a payee's question offers before "Muu kategoria…". */
const PICKS = 4;

/**
 * The categories of the household's own booked rows since `from`, the most rows first: spending categories for money
 * out (not Muut menot), income categories for money in (not Muut tulot). Transfers and rows nothing categorised count for none.
 */
function usedMost(txs: readonly Pick<AnalysisTx, "bookingDate" | "status" | "isTransfer" | "category" | "categorySource" | "amountCents">[], from: string): { out: string[]; in: string[] } {
  const counts = { out: new Map<string, number>(), in: new Map<string, number>() };
  for (const t of txs) {
    if (t.bookingDate < from || t.status !== "booked" || t.isTransfer || t.categorySource === "default" || t.categorySource === "fallback") continue;
    const kind = getCategory(t.category)?.kind;
    const side = t.amountCents < 0 && kind === "expense" && t.category !== "other" ? counts.out : t.amountCents > 0 && kind === "income" && t.category !== "income" ? counts.in : null;
    side?.set(t.category, (side.get(t.category) ?? 0) + 1);
  }
  const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, PICKS).map(([id]) => id);
  return { out: top(counts.out), in: top(counts.in) };
}

// the questions of a split go to the member who linked the account, as Asetukset > Tilit shows them
const splits: Source = async (s, userId, { reads, ctx }) => {
  // the viewer's accounts as the view read them: the uses and traces of those and of the shared ones, of which only the own are asked of
  const { own: accounts, traces } = await visibleTo(s, userId, reads);
  const items: Sourced[] = [];
  for (const a of accounts) {
    const facts = traces.get(a.id);
    const t = facts ? await settledTrace(s, facts.key) : null;
    if (!t) continue;
    for (const q of t.questions) {
      // the opening is never asked: it is everyone's until a member says otherwise (core `withOpeningDefault`)
      const label = q.kind === "in" ? t.labels.get(q.key) : undefined;
      if (!label) continue;
      // the rows the question stands for, so the card shows what came in and when
      const rowIds = t.raw.rows.filter((r) => r.cents > 0 && r.parts.some((p) => p.owner === q.key)).flatMap((r) => r.ids);
      const byId = memoOn(ctx, "review:rows-by-id", null, () => new Map(ctx.txs.map((x) => [x.id, x])));
      const seen = rowIds.flatMap((id) => byId.get(id) ?? []);
      const cash = seen.length > 0 && seen.every(isCashDeposit);
      items.push({ kind: "split", id: `split:${a.id}:in:${q.key}`, cents: q.openCents, accountId: a.id, accountName: a.name, question: "in", key: q.key, label, ...(cash ? { cash: true as const } : {}), rowIds });
    }
  }
  return items;
};

// the price rises and new regular charges the overview's Huomioitavaa told (core `openPriceRises`, `newCharges`) and the
// quiet small subscriptions, by series: one that is two of these is one item, so no finding is in the queue twice. The
// money at stake is the year of the charge, or for a rise alone what the rise adds to a year.
const subscriptions: Source = async (_s, _userId, { ctx, inputs, stamp }) => memoOn(ctx, "review:subscriptions", stamp, () => subscriptionItems(ctx, inputs));

function subscriptionItems(ctx: AnalysisContext, inputs: UserInputs): Sourced[] {
  const marks = marksBySubject(inputs.marks);
  const found = new Map<string, { r: RecurringSeries; cents: number; price?: SubscriptionItem["price"]; since?: string; quiet?: true }>();
  const of = (r: RecurringSeries, cents: number) => {
    const f = found.get(r.id) ?? { r, cents: 0 };
    f.cents = Math.max(f.cents, cents);
    found.set(r.id, f);
    return f;
  };
  for (const { series, yearlyCents } of openPriceRises(ctx, ctx.today, inputs)) {
    const { fromCents, toCents, date } = series.priceChange!;
    of(series, yearlyCents).price = { fromCents, toCents, date };
  }
  for (const { series } of newCharges(ctx, ctx.today, inputs)) of(series, series.yearlyCents).since = series.firstDate;
  for (const r of ctx.recurring) if (r.review && !countingMark(marks, r, ctx.today)) of(r, r.yearlyCents).quiet = true;
  return [...found.values()].map(({ r, cents, price, since }): Sourced => ({
    kind: "subscription",
    id: `subscription:${r.id}`,
    cents,
    reason: price ? "price" : since ? "new" : "quiet",
    ...(price && { price }),
    ...(since && { since }),
    seriesId: r.id,
    subject: seriesMarkSubject(r),
    merchant: r.merchant,
    monthlyCents: r.monthlyCents,
    lastDate: r.lastDate,
    rowIds: r.transactionIds,
  }));
}

// no money rides on the answer, so the question comes last; a household with no rows yet is asked nothing
const mortgage: Source = async (_s, _userId, { ctx, balances, inputs, stamp }) => {
  if (!ctx.txs.length) return [];
  return memoOn(ctx, "review:mortgage", stamp, (): Sourced[] => (buildHousing(ctx, balances, inputs)?.ask ? [{ kind: "mortgage", id: "mortgage", cents: 0 }] : []));
};

// the member's own accounts, each by its newest stretch: an older difference with a matched stretch after it is proved over.
// Only a stretch core says differs: one it says nothing of (`unknown`: rows asked from a later day, foreign rows) is no
// item, and two differences that cancel out are one matched stretch there (`mark`), so they are none either.
const balances: Source = async (s, userId, { ctx }) => {
  const accounts = await s.finance(userId).listAccounts();
  const results = await reconcileOf(s, userId, accounts, ctx);
  return accounts.flatMap((a): Sourced[] => {
    const r = results.get(a.id);
    const newest = r?.status === "differs" ? r.intervals[r.intervals.length - 1] : undefined;
    if (!newest || newest.state !== "differs" || newest.diffCents === 0) return [];
    return [{ kind: "balance", id: `balance:${a.id}`, cents: Math.abs(newest.diffCents), accountId: a.id, accountName: a.name, fromDay: newest.fromDay, toDay: newest.toDay, bankCents: newest.deltaCents, rowsCents: newest.sumCents }];
  });
};

// the member's own cards that tell no euro balance: the same cards core `aheadBasis` cannot take a debt off, whether the
// bank told none or told it in another currency
const cardBalances: Source = async (s, _userId, { ctx, balances }) => {
  const from = addDays(s.today(), -365);
  return balances.flatMap((b): Sourced[] => {
    if (b.type !== "credit_card" || b.ownerName || b.balanceCents !== null) return [];
    const cents = ctx.txs.reduce((sum, t) => (t.accountId === b.id && t.status === "booked" && t.bookingDate >= from ? sum + Math.abs(t.amountCents) : sum), 0);
    return [{ kind: "card_balance", id: `card_balance:${b.id}`, cents, accountId: b.id, accountName: b.name, ...(b.foreign ? { currency: b.foreign.currency } : {}) }];
  });
};

// money the member's own cards sent off (a rule took it for a move to the household's own account, and no connected
// account has the other leg: a paired one is `transfer`-sourced), per card and payee, until the household has a rule for the
// payee. A service that holds own money (Revolut, Wise) is not asked of: money topped up there is the household's own still
const movedOff: Source = async (s, userId, { ctx, balances }) => {
  const from = addDays(s.today(), -364);
  const cards = new Map(balances.filter((b) => b.type === "credit_card" && !b.ownerName).map((b) => [b.id, b.name]));
  const sent = ctx.txs.filter((t) => cards.has(t.accountId) && t.bookingDate >= from && t.status === "booked" && t.amountCents < 0 && t.category === "transfer" && t.categorySource === "rule" && !isOwnMoneyService(t.merchant));
  // the rules are read only when a row asks for them: a household with no such row costs the queue no statement
  if (!sent.length) return [];
  const rules = await s.finance(userId).listRules();
  // Omat siirrot first: the rule that moved the rows said so, and the household is asked whether it was right
  const picks = ["transfer", ...usedMost(ctx.txs, addDays(s.today(), -365)).out.slice(0, PICKS - 1)];
  const groups = new Map<string, Sourced & { kind: "moved_off" }>();
  for (const t of sent) {
    const name = cards.get(t.accountId)!;
    if (rules.some((r) => r.field === "merchant_exact" && r.pattern === t.merchant)) continue;
    const id = `moved_off:${t.accountId}:${t.merchant}`;
    const g = groups.get(id) ?? { kind: "moved_off", id, cents: 0, accountId: t.accountId, accountName: name, merchant: t.merchant, count: 0, lastDate: t.bookingDate, picks, rowIds: [] as string[] };
    g.cents -= t.amountCents;
    g.count++;
    if (t.bookingDate > g.lastDate) g.lastDate = t.bookingDate;
    (g.rowIds as string[]).push(t.id);
    groups.set(id, g);
  }
  return [...groups.values()];
};

// every consent that is due, whether or not its bank can be started by id: the round of Asetukset renews those that can
const consents: Source = async (s, userId, { ctx, reads }) => {
  const [{ own: accounts }, connections] = await Promise.all([visibleTo(s, userId, reads), connectionsOnce(s, userId, reads)]);
  const today = s.today();
  const views = connections.map((c) => connectionView(c, today, s.instance.current.timezone, accounts, connections));
  const from = addDays(today, -365);
  return dueConsents(views, (institution) => institution, new Set(views.map((v) => v.institution))).flatMap(({ connection }): Sourced[] => {
    const v = views.find((o) => o.id === connection)!;
    const own = accounts.filter((a) => a.connectionId === v.id);
    const ids = new Set(own.map((a) => a.id));
    const cents = ctx.txs.reduce((sum, t) => (ids.has(t.accountId) && t.status === "booked" && t.bookingDate >= from ? sum + Math.abs(t.amountCents) : sum), 0);
    return [{ kind: "consent", id: `consent:${v.id}`, cents, connection: v.id, institution: v.institution, daysLeft: v.daysLeft, accounts: own.map((a) => a.name) }];
  });
};

// the bills that did not come (core `missedOn`, which Laskut marks too), asked for as long as Laskut names them. An
// answer takes the item away: Lopetettu (`cancelled` on the series) for good, Tulee vielä (`in_use` on core
// `billDueSubject`) for the one due day it names, so a later charge that does not come is asked again once one has
// come between. If none comes, the item stays away until Laskut moves the bill to Päättyneet. A series removed in
// Laskut as no bill is never asked.
const bills: Source = async (_s, _userId, { ctx: all, inputs, stamp }) => memoOn(all, "review:bills", stamp, () => missedBills(all, inputs));

function missedBills(all: AnalysisContext, inputs: UserInputs): Sourced[] {
  const ctx = withoutWrongBills(all, inputs.marks);
  const cancelled = cancelledSubjects(inputs, ctx.today);
  const coming = new Set(inputs.marks.flatMap((m) => (m.mark === "in_use" ? [m.subject] : [])));
  return ctx.recurring.flatMap((r): Sourced[] => {
    const dueDate = missedOn(r, ctx.today);
    if (!dueDate || isCancelled(cancelled, r)) return [];
    const subject = seriesMarkSubject(r);
    const comingSubject = billDueSubject(subject, dueDate);
    if (coming.has(comingSubject)) return [];
    return [{ kind: "bill", id: `bill:${r.id}`, cents: r.typicalAmountCents, seriesId: r.id, subject, comingSubject, merchant: r.merchant, dueDate }];
  });
}

// the rows the payees' questions leave out for having no name (core `buildQuestions`), one row an item, under its
// conditions: its window (365 days, today among them, so from 364 days back; the picks count from 365 back as the
// payees' do in `front`), and for money in no row whose payer has a role, which is the role's to say, nor one a payer's
// question asks of already (a payer known by its IBAN alone). Its income types (unknown, other income) are all a
// default row of Muut tulot can be, so the category says that.
const rows: Source = async (s, _userId, own) => {
  const { ctx, inputs, stamp } = own;
  const { payers } = inputs;
  const today = s.today();
  // the rows a member's question asks of depend on the other members, so they are part of the memo's key
  const ofMembers = (await own.memberMoney()).flatMap((item) => item.rowIds);
  return memoOn(ctx, "review:rows", [today, stamp, ofMembers], () => {
    const asked = new Set([...questionsOf(own, today).flatMap((q) => (q.kind === "payer" ? q.rowIds : [])), ...ofMembers]);
    const from = addDays(today, -364);
    const picks = usedMost(ctx.txs, addDays(today, -365));
    return ctx.txs.flatMap((t): Sourced[] => {
      if (t.bookingDate < from || t.status !== "booked" || t.isTransfer || (t.categorySource !== "default" && t.categorySource !== "fallback") || !isUnknownMerchant(t.merchant)) return [];
      const out = (t.category === "other" || t.categorySource === "fallback") && t.amountCents < 0 && t.spend > 0 ? netSpend(t) : 0;
      const answered = t.amountCents > 0 && payers !== undefined && (asked.has(t.id) || payerRoleOf(payers.roles, t, payers.memberId) !== null);
      const cents = out || ((t.category === "income" || (t.categorySource === "fallback" && t.category !== "p2p_in")) && t.amountCents > 0 && !answered ? t.flows.income : 0);
      if (cents <= 0) return [];
      const side = out ? "out" : "in";
      return [{ kind: "row", id: `row:${t.id}`, cents, rowId: t.id, side, date: t.bookingDate, picks: picks[side], rowIds: [t.id] }];
    });
  });
};

// a temporary password a week old or more is a way into the household's money that nobody has closed: only an admin can change or remove it
const temporaryPasswords = async (s: Services, own: OwnView): Promise<Sourced[]> => {
  const members = (await own.users()).filter((u) => u.mustChangePassword);
  const long = await Promise.all(members.map((u) => temporaryIsLong(s, u.id)));
  return members.flatMap((u, i): Sourced[] => (long[i] ? [{ kind: "temporary_password", id: `temporary_password:${u.id}`, cents: 0, userId: u.id, name: u.displayName || u.username }] : []));
};

// the questions the add-on modules ask; the module words them, so none of its words are here
const extensions = async (s: Services, viewer: { id: string; role: string }): Promise<Sourced[]> =>
  (await extensionQuestions(s, viewer)).map(({ cents, ...q }): Sourced => ({ ...q, kind: "extension", cents: Number.isFinite(cents) ? Math.max(0, cents!) : 0 }));

// what is not about the rows: the user and role are the request's (a service token reads as a member, so no token is asked of passwords), and only an admin is asked of temporary passwords
const outsideRows: Source = async (s, _userId, own) => {
  const { id, role } = own.viewer;
  return [...(role === "admin" ? await temporaryPasswords(s, own) : []), ...(await extensions(s, { id, role }))];
};

/** The member's own view, read once for the queue: what each source would otherwise read for itself. */
async function ownViewOf(s: Services, viewer: User): Promise<OwnView> {
  const userId = viewer.id;
  const reads = new RequestReads();
  const { ctx, accounts } = await s.analysis.get(s, userId, "own", undefined, reads);
  const { balances, inputs, stamp } = await requestInputs(s, userId, accounts);
  let users: Promise<User[]> | undefined;
  let members: Promise<HouseholdMember[]> | undefined;
  let memberMoney: ReturnType<OwnView["memberMoney"]> | undefined;
  const own: OwnView = { ctx, accounts, balances, inputs, stamp, reads, viewer, users: () => (users ??= s.users.list()), members: () => (members ??= own.users().then((all) => membersOf(s, all))), memberMoney: () => (memberMoney ??= memberMoneyItems(s, userId, own)) };
  return own;
}

/** A loan has one question at a time: its terms in Täydennä lainat, and only when none is lacking, its drift. */
const loanQuestions: Source = async (s, userId, own) => {
  const list = await loanTermsListItems(s, userId, own);
  const asked = new Set(list.flatMap((item) => item.debts.flatMap((d) => d.loanId ?? [])));
  return [...list, ...(await loanDriftItems(s, userId, own, asked))];
};

// the unexplained money in from another member: a payer the front's source asked already is kept once (`reviewQueue`)
const SOURCES: readonly Source[] = [front, splits, subscriptions, mortgage, loanQuestions, balances, cardBalances, movedOff, consents, fetchItems, (s, userId) => syncFailingItems(s, userId), bills, rows, (_s, _userId, own) => own.memberMoney(), unresolvedItems, moneyBackItems, outsideRows, (s, userId, own) => setupItems(s, userId, own.reads, own.inputs.marks)];

/** Old bank data first, then Täydennä lainat, as every debt figure waits on it; the small questions after all others; then the most money first. The page caps a sitting. */
const first = (item: ReviewItem): number => (item.kind === "fetch" || item.kind === "sync_failing" ? 2 : item.kind === "loan_terms_list" ? 1 : 0);
const last = (item: ReviewItem): number => (item.small ? 1 : 0);

/** The whole queue in its order; the page caps a sitting. */
export async function reviewQueue(s: Services, viewer: User): Promise<Review> {
  const own = await ownViewOf(s, viewer);
  const lists = await Promise.all(SOURCES.map((source) => source(s, viewer.id, own)));
  const { ctx } = own;
  const byId = memoOn(ctx, "review:rows-by-id", null, () => new Map(ctx.txs.map((t) => [t.id, t])));
  const seen = new Set<string>();
  const items = lists
    .flat()
    .filter((item) => !seen.has(item.id) && !!seen.add(item.id))
    .map(({ rowIds, whole, ...item }): ReviewItem => {
      const small = CAN_BE_SMALL.has(item.kind) && item.cents > 0 && item.cents < SMALL_QUESTION_CENTS;
      if (!rowIds) return small ? { ...item, small: true } : item;
      const rows = rowIds.flatMap((id) => byId.get(id) ?? []).sort((a, b) => (a.bookingDate < b.bookingDate ? 1 : a.bookingDate > b.bookingDate ? -1 : 0));
      return { ...item, ...(small && { small: true as const }), rowCount: rows.length, rows: rows.slice(0, ROWS).map((t) => ({ id: t.id, date: t.bookingDate, cents: whole ? billCents(t) : t.amountCents, name: isCashDeposit(t) ? CASH_DEPOSIT_NAME : t.merchant, text: t.description || t.counterparty || "" })) };
    })
    .sort((a, b) => last(a) - last(b) || first(b) - first(a) || b.cents - a.cents || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { items };
}

/**
 * How many items the tab's mark and the page's title say: every open question, the small ones too, each kind a source
 * sends having its card on the page (apps/web review-items.ts `KINDS`), so the groups of the list add up to the mark.
 */
export async function reviewCount(s: Services, viewer: User): Promise<{ count: number; fresh: number }> {
  const ids = (await reviewQueue(s, viewer)).items.map((i) => i.id);
  const seen = await seenIds(s, viewer.id);
  return { count: ids.length, fresh: ids.filter((id) => !seen.has(id)).length };
}

async function seenIds(s: Services, userId: string): Promise<Set<string>> {
  try {
    const ids: unknown = JSON.parse((await s.settings.get(`${REVIEW_SEEN}${userId}`)) ?? "[]");
    return new Set(Array.isArray(ids) ? ids.filter((i): i is string => typeof i === "string") : []);
  } catch {
    return new Set();
  }
}

/**
 * The queue went to the user's Tarkistettavat: every item in it is seen, and the mark in the header counts only what
 * comes after (`fresh`). An item that is still open and was seen keeps no mark. Only that page reads the queue.
 */
export async function markReviewSeen(s: Services, viewer: User, items: readonly { id: string }[]): Promise<void> {
  await s.settings.set(`${REVIEW_SEEN}${viewer.id}`, JSON.stringify(items.map((i) => i.id)));
}
