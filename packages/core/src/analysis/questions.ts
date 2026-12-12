import { dayNumber, monthOf } from "../dates.ts";
import { type LoanProposal, loanProposals } from "../loan-detect.ts";
import { isUnknownMerchant } from "../merchant.ts";
import { isUnnamedMobilePay } from "../mobilepay.ts";
import { isOffMedian, isPersonName, payerKeyOf, payerKeysOf, payerRoleOf, rolesOfPayer, sameName, WALLET_PAYER_KEY } from "../payer-role.ts";
import { serviceNamed } from "../payment-services.ts";
import { holdersOf } from "../categorize-people.ts";
import { shopBase } from "../merchant-family.ts";
import { nameOf, samePerson, userNameOf } from "../person-names.ts";
import { steadyBy } from "../returns.ts";
import { proposalWeight } from "../shared.ts";
import { ASK_PAYEE_CENTS, ASK_PAYEE_PAYMENTS, HOUSEHOLD_MEMBER_MONTHS } from "../thresholds.ts";
import { normalizeIban } from "../transfers.ts";
import type { IsoDate, PayerInput, PayerRole, UserInputs } from "../types.ts";
import { type AnalysisContext, type AnalysisTx, netSpend, spendRows } from "./context.ts";
import type { MissingCardPurchases } from "./card-bills.ts";
import { knownSpending } from "./data-quality.ts";
import { type IncomeType, incomeTypeOf } from "./income.ts";
import type { DateRange } from "./period.ts";

/** Money in nothing has told: the bank's default Muut tulot (`unknown`) and money in on another income category left as it came. */
const UNTOLD_IN: ReadonlySet<IncomeType> = new Set(["unknown", "other_income"]);

/** The mark subject of a payee the household set aside: `question:payee:<merchant>`, mark `dismissed`. */
export const QUESTION_PAYEE = "question:payee:";

const WINDOW_DAYS = 365;
const MAX_ITEMS = 5;
/** With payer roles in the inputs a visit asks at most this many questions, of every kind together. */
const MAX_ITEMS_WITH_PAYERS = 3;

/**
 * A payee nothing recognised is asked about only when the answer matters: it came back (`ASK_PAYEE_PAYMENTS` payments in
 * the window) or its money reaches `ASK_PAYEE_CENTS`. Any other stays in Muut menot or Muut tulot, counted once and
 * shown there, and no question is made of it.
 */
const isWorthAsking = (g: Pick<Group, "count" | "cents">): boolean => g.count >= ASK_PAYEE_PAYMENTS || g.cents >= ASK_PAYEE_CENTS;

/** A payee whose money nothing classified: the household picks it a category, or sets it aside. */
interface PayeeQuestion {
  kind: "payee_out" | "payee_in";
  merchant: string;
  /** Every spelling the question covers, `merchant` among them: an answer is written for each. */
  names: string[];
  /** The window's sum for the payee, positive. */
  cents: number;
  count: number;
  /** The rows the question counts, and a refund that took back part of one of them, so Tarkistettavat can show exactly those; the dashboard's answer leaves them out. */
  rowIds?: string[];
  lastDate: IsoDate;
  /** A payment service the rows name alone (Trustly, PayPal): no shop was found behind it, so the household is asked per service. */
  service?: string;
}

/** A monthly payment that looks like a loan the app cannot place: "Mikä laina tämä on?", answered with `LOAN_KIND_ANSWERS`, or marked "Ei ole velan maksu". One a loan's kind is known of is not asked (`LoanProposal.placed`); Lisää laina saves it. */
interface LoanQuestion {
  kind: "loan";
  key: string;
  payee: string;
  paymentCents: number;
  /** What the loan weighs in the order (`proposalWeight`): twelve payments, or with no monthly figure what it owes at least or its latest payment. */
  cents: number;
}

/** An instalment plan of a payment service the household has not said the end of: "Montako maksua on jäljellä?", answered with payments left, the last month or "En tiedä". */
interface PlanQuestion {
  kind: "plan";
  key: string;
  payee: string;
  paymentCents: number;
  /** Twelve payments. */
  cents: number;
  /** The latest payment seen: "N payments left" is counted from it. */
  lastDate: IsoDate;
}

/**
 * A steady payer, or one whose money reaches `ASK_PAYEE_CENTS` in the window, that no role answers: what is this money
 * (`PAYER_ROLES`). The answer moves every row of the payer, so the page says it rewrites the past.
 */
interface PayerQuestion {
  kind: "payer";
  /** The payer: `iban:<IBAN>` or `name:<words>` (`payerKeyOf`); an answer for it goes to the store under this key. */
  key: string;
  /** The payer's name as its largest row writes it. */
  merchant: string;
  /** The window's sum of the money the question is about, positive. */
  cents: number;
  count: number;
  /** The rows the question counts, so Tarkistettavat can show exactly those; the dashboard's answer leaves them out. */
  rowIds?: string[];
  lastDate: IsoDate;
  /** The roles to offer, in order. "Sama kaikille tällaisille" (the household's default) is open to all but own money. */
  options: readonly PayerRole[];
  /** About the same sum in three months or more. */
  steady: boolean;
  /** The role to show as the answer: pay or a benefit, a sale, the member's own money at another bank, a steady share. Never a gift. Null: asked with none. */
  proposal: PayerRole | null;
  /** Sums of the window's rows of a steady payer that are off its usual sum: a role of cost share or gift leaves them out. */
  offMedianCents: number[];
}

type FrontQuestion = PayeeQuestion | LoanQuestion | PlanQuestion | PayerQuestion;

export interface Questions {
  /** "Tunnistettu X % menoista" over the twelve complete months (`knownSpending`), 0 to 1; null when nothing was spent. */
  share: number | null;
  /** The twelve complete months of `share`, for the page to name. */
  window: DateRange;
  /**
   * The card bills of those months whose purchases are not itemised, by issuer and kind: before a connected card's rows
   * begin (nothing to ask), of a card that is not connected (an account to add), and the rest. None is in `share`.
   */
  cardBills: MissingCardPurchases[];
  /** The largest questions: `max` of them, by default five, or three when the inputs carry payer roles. */
  items: FrontQuestion[];
  /** How many questions there are in all. */
  total: number;
}

interface Group {
  cents: number;
  count: number;
  lastDate: IsoDate;
  rowIds: string[];
  /** The names the rows carry, with the money of each: one person's name written both ways is one group, asked under the largest. */
  names: Map<string, number>;
}

/**
 * The key a payee is grouped by: a shop written with a place, a company form or a store number after it (`shopBase`) is
 * one payee, and so is a person written "First Last" or "Last First". Any other payee is its own name.
 */
function payeeKey(merchant: string): string {
  // a shop's name with a place after it is shaped like a person's: the shop is read first
  const base = shopBase(merchant);
  if (base !== null) return `shop:${base}`;
  const words = [...nameOf(merchant)];
  // letters, spaces and hyphens only, so numbered branches of a shop never join
  return words.length >= 2 && /^[\p{L}\s-]+$/u.test(merchant) && isPersonName(merchant) ? `name:${words.sort().join(" ")}` : merchant;
}

/** The name a group is asked under: the one with the most money, the first alphabetically on a tie. */
const groupName = (g: Group): string => [...g.names].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1))[0]![0];

function add(groups: Map<string, Group>, t: AnalysisTx, cents: number): void {
  if (cents === 0 || isUnknownMerchant(t.merchant)) return;
  const key = payeeKey(t.merchant);
  const g: Group = groups.get(key) ?? { cents: 0, count: 0, lastDate: t.bookingDate, rowIds: [], names: new Map() };
  g.names.set(t.merchant, (g.names.get(t.merchant) ?? 0) + cents);
  g.cents += cents;
  g.count += 1;
  g.rowIds.push(t.id);
  if (t.bookingDate > g.lastDate) g.lastDate = t.bookingDate;
  groups.set(key, g);
}

const askedName = (q: FrontQuestion) => (q.kind === "loan" || q.kind === "plan" ? q.payee : q.merchant);
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * A row that settled payments to its payer (`ctx.netted`) still is money from that person and is asked about as it
 * came in: the answer of the household overrides the netting, so it has to be reachable.
 */
const isFromPeople = (t: AnalysisTx, netted: ReadonlySet<string>) => t.category === "p2p_in" || netted.has(t.id);
/** The income of a row before the netting took part or all of it into the payments. */
const incomeAsAsked = (t: AnalysisTx, netted: ReadonlySet<string>) => (netted.has(t.id) ? t.amountCents : t.flows.income);

/** What the household is asked about a payer's money: not decided by hand, a rule, pairing or a role, and read as money from people or as unknown income. */
const isOpenIncome = (t: AnalysisTx, netted: ReadonlySet<string>) =>
  t.amountCents > 0 &&
  incomeAsAsked(t, netted) !== 0 &&
  t.categorySource !== "user" &&
  t.categorySource !== "match" &&
  t.categorySource !== "transfer" &&
  t.categorySource !== "payer" &&
  (isFromPeople(t, netted) || (t.categorySource === "default" && UNTOLD_IN.has(incomeTypeOf(t))) || t.categorySource === "fallback");

/**
 * The role to propose for a payer, by its largest row of the window: pay or a benefit, a sale, the member's own money
 * (the row's name is the member's own and its IBAN is no account of the view, so it is no transfer pair). Never a gift
 * or a share of the common costs: money from a person is read row by row. A steady payer the household pays in months of its own is proposed as a member;
 * the one who passes the member test (`householdMemberTest`) is read as one without a question, so this is the one who fails it.
 */
function roleProposal(t: AnalysisTx, own: ReturnType<typeof userNameOf>, ownIbans: ReadonlySet<string | null>, ofHousehold: boolean): PayerRole | null {
  if (ofHousehold) return "household";
  if (t.category === "salary" || t.category === "benefits") return "pay";
  if (t.category === "sales") return "sales";
  const iban = normalizeIban(t.counterpartyIban);
  if (iban && !ownIbans.has(iban) && own && sameName(own, nameOf(t.counterparty ?? ""))) return "own_money";
  return null;
}

/**
 * One question per payer that no role answers and that is steady or reaches `ASK_PAYEE_CENTS`; `covered`: the merchants
 * whose own question they take over. Wallet money that names no sender (`WALLET_PAYER_KEY`) is never asked about: the row
 * holds nothing to check an answer against, so it stays money from people. Nor is another holder of one of the accounts
 * (`holdersOf`): the bank names that person as one of the household, so who they are is known and their money is a transfer
 * (`coHolderMoney`).
 */
function payerQuestions(ctx: AnalysisContext, rows: readonly AnalysisTx[], payers: PayerInput, dismissed: ReadonlySet<string>): { items: PayerQuestion[]; covered: Set<string> } {
  const money = rows.filter((t) => t.amountCents > 0);
  // one person is one payer, however their rows name them (the same keys Tarkistettavat's member money reads)
  const incoming = ctx.txs.filter((t) => t.amountCents > 0);
  const keyOf = payerKeysOf(incoming, ctx.pooled);
  // the run's median: every row of the member's, not the window's (applyPayerRoles reads the same rows)
  // wallet rows that name no sender are many people's money: they make no payer steady
  const steady = steadyBy(incoming.filter((t) => !isUnnamedMobilePay(t)), keyOf);
  // the keys a payer's rows were known by before they were one: a payer put aside under any of them stays aside
  const rawKeys = new Map<string, Set<string>>();
  for (const t of incoming) {
    const [key, raw] = [keyOf(t), payerKeyOf(t)];
    if (key && raw) rawKeys.set(key, (rawKeys.get(key) ?? new Set()).add(raw));
  }
  const byPayer = new Map<string, AnalysisTx[]>();
  for (const t of money) {
    const key = keyOf(t);
    const list = key ? byPayer.get(key) : undefined;
    if (list) list.push(t);
    else if (key) byPayer.set(key, [t]);
  }
  const ownIbans = new Set(ctx.accounts.map((a) => normalizeIban(a.iban)));
  const own = userNameOf(ctx.accounts);
  const coHolders = holdersOf(ctx.accounts).others;
  // the months the household paid each person: a person paid in three months or more and steadily paying is proposed as one of the household
  const monthsOut = new Map<string, Set<string>>();
  for (const t of ctx.txs) {
    const k = t.amountCents < 0 && !t.isTransfer ? payerKeyOf(t, ctx.pooled) : null;
    if (k) monthsOut.set(k, (monthsOut.get(k) ?? new Set()).add(monthOf(t.bookingDate)));
  }
  const items: PayerQuestion[] = [];
  const covered = new Set<string>();
  for (const [key, all] of byPayer) {
    // a row an answer reaches is the answer's to say; a payer whose rows were answered by account number may have others by name
    // the bank may print the wallet company as the payer: a row that names no sender is not asked about under that name either
    const open = all.filter((t) => isOpenIncome(t, ctx.netted) && !isUnnamedMobilePay(t) && !payerRoleOf(payers.roles, t, payers.memberId));
    if (!open.length) continue;
    const cents = open.reduce((sum, t) => sum + incomeAsAsked(t, ctx.netted), 0);
    const typical = steady.get(key);
    if (key === WALLET_PAYER_KEY || (typical === undefined && cents < ASK_PAYEE_CENTS)) continue;
    if (coHolders.length && open.every((t) => isPersonName(t.counterparty) && coHolders.some((name) => samePerson(nameOf(t.counterparty ?? ""), name)))) continue;
    if ([...(rawKeys.get(key) ?? [key])].some((k) => dismissed.has(k)) || open.some((t) => dismissed.has(t.merchant))) continue;
    // own money is only for a person: a company or a lender (rows read by a rule of their own) is never the member's
    const isPerson = all.every((t) => (isFromPeople(t, ctx.netted) || (t.categorySource === "default" && t.category === "income") || t.categorySource === "fallback") && isPersonName(t.counterparty));
    const largest = all.reduce((a, b) => (b.amountCents > a.amountCents ? b : a));
    const lastDate = open.reduce((d, t) => (t.bookingDate > d ? t.bookingDate : d), open[0]!.bookingDate);
    const offMedianCents = typical === undefined ? [] : open.filter((t) => isOffMedian(t.amountCents, typical)).map((t) => incomeAsAsked(t, ctx.netted));
    const named = all.every((t) => isPersonName(t.counterparty));
    const options = rolesOfPayer(isPerson, named);
    const bothWays = typical !== undefined && [...(rawKeys.get(key) ?? [key])].some((k) => (monthsOut.get(k)?.size ?? 0) >= HOUSEHOLD_MEMBER_MONTHS);
    const proposed = roleProposal(largest, own, ownIbans, named && bothWays);
    // money from a person that reads as neither pay nor a sale is read row by row (`applyPayerRoles`): there is nothing to ask
    if (!proposed && named && open.every((t) => isFromPeople(t, ctx.netted))) continue;
    items.push({ kind: "payer", key, merchant: largest.merchant, cents, count: open.length, rowIds: open.map((t) => t.id), lastDate, options, steady: typical !== undefined, proposal: proposed && options.includes(proposed) ? proposed : null, offMedianCents });
    for (const t of open) covered.add(t.merchant);
  }
  return { items, covered };
}

/**
 * How much of the spending is known (`knownSpending`, the one measure every page reads), the card bills whose purchases
 * are not itemised, and the answers over the last 365 days up to the period's end that would mend the picture most: a
 * payee of Muut menot or Muut tulot, a payer, a loan. Transfers are no money in or out; a refund lowers the spending it
 * took back, as the reports net it. A payee the household set aside keeps its money in the sums and has no question.
 * Tarkistettavat asks them all, one at a time (`max` Infinity).
 */
export function buildQuestions(ctx: AnalysisContext, range: DateRange, inputs: UserInputs, proposals: readonly LoanProposal[] = loanProposals(ctx, inputs), max: number = inputs.payers ? MAX_ITEMS_WITH_PAYERS : MAX_ITEMS): Questions {
  const toDay = dayNumber(range.to);
  const rows = spendRows(ctx, { fromDay: toDay - WINDOW_DAYS + 1, toDay }).filter((t) => t.status === "booked" && !t.isTransfer);
  const dismissed = new Set(inputs.marks.filter((m) => m.mark === "dismissed" && m.subject.startsWith(QUESTION_PAYEE)).map((m) => m.subject.slice(QUESTION_PAYEE.length)));

  const known = knownSpending(ctx, range.to);
  const out = new Map<string, Group>();
  const inn = new Map<string, Group>();
  for (const t of rows) {
    // a row filed by the fallback guess (fallback-guess.ts) is asked about as one nothing recognised: the guess holds until the answer
    if (((t.category === "other" && t.categorySource === "default") || (t.categorySource === "fallback" && t.amountCents < 0)) && t.spend > 0) add(out, t, netSpend(t));
    // a payer that has a role is never asked as a payee: what its role leaves (off the usual sum) is the role's to say
    const answered = inputs.payers !== undefined && t.amountCents > 0 && payerRoleOf(inputs.payers.roles, t, inputs.payers.memberId) !== null;
    if (!answered && t.flows.income !== 0 && ((t.categorySource === "default" && UNTOLD_IN.has(incomeTypeOf(t))) || (t.categorySource === "fallback" && t.category !== "p2p_in"))) {
      add(inn, t, t.flows.income);
    }
  }

  // a refund lowers the payee's sum (`netSpend`), so Tarkistettavat shows its row with the payment it took back part of:
  // the rows add up to the figure. `returns` names a refund's first payment; a refund spread over several payments took
  // that one back whole, so it counts in no group and such a refund is not shown, as before (where its last share fell
  // on a counted payment, those rows miss that share).
  const payeeOf = new Map<string, Group>();
  for (const g of out.values()) for (const id of g.rowIds) payeeOf.set(id, g);
  for (const [refundId, paymentId] of ctx.returns) payeeOf.get(paymentId)?.rowIds.push(refundId);

  // with payer roles the payer's question comes in place of the payee's: one question about the same money
  const asked = inputs.payers ? payerQuestions(ctx, rows, inputs.payers, dismissed) : { items: [], covered: new Set<string>() };
  const items: FrontQuestion[] = [...asked.items];
  for (const [kind, groups] of [["payee_out", out], ["payee_in", inn]] as const) {
    for (const g of groups.values()) {
      const merchant = groupName(g);
      const named = [...g.names.keys()];
      if (g.cents > 0 && !named.some((n) => dismissed.has(n)) && !(kind === "payee_in" && named.some((n) => asked.covered.has(n))) && isWorthAsking(g)) items.push({ kind, merchant, names: named, cents: g.cents, count: g.count, rowIds: g.rowIds, lastDate: g.lastDate, ...(kind === "payee_out" && serviceNamed(merchant) ? { service: serviceNamed(merchant)! } : {}) });
    }
  }
  for (const p of proposals) {
    const asked = { key: p.key, payee: p.payee, paymentCents: p.paymentCents, cents: proposalWeight(p) };
    if (p.plan) {
      if (p.planAnswer === null) items.push({ kind: "plan", ...asked, lastDate: p.lastDate });
    } else if (!p.placed) items.push({ kind: "loan", ...asked });
  }
  items.sort((a, b) => b.cents - a.cents || compare(a.kind, b.kind) || compare(askedName(a), askedName(b)));

  return { share: known.share, window: known.window, cardBills: known.cards.bills, items: items.slice(0, max), total: items.length };
}

/** The questions as the dashboard answers them: the row ids are Tarkistettavat's, not the front page's. */
export function withoutRowIds(q: Questions): Questions {
  return { ...q, items: q.items.map((i) => ("rowIds" in i ? (({ rowIds: _ids, ...rest }) => rest)(i) : i)) };
}
