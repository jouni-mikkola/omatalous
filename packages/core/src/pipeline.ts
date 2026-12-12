import { applyDeclaredCards, applyDeclaredLenders, applyDeclaredMortgages, applyLeases } from "./declared-loans.ts";
import { loanPaymentAccounts } from "./loan-payment.ts";
import { getCategory } from "./categories.ts";
import { applyCardBills } from "./card-bills.ts";
import { isLenderPayout, referenceOf, settleTransfers } from "./card-channel.ts";
import { type CategorizeResult, compileRules } from "./categorize.ts";
import { categorizeInDirection } from "./categorize-direction.ts";
import { dealerCategory } from "./wording-car.ts";
import { lenderEvidence } from "./categorize-bank-rows.ts";
import { coHolderMoney, holderOfAccountTest, holdersOf, isUserName, noCard } from "./categorize-people.ts";
import { businessMerchants, CAR_HIRE, hireCategory, isBusinessRow, isMobilePay, ledgerOf, ledgersWithPayeeAccounts } from "./industry.ts";
import { lexiconCategory } from "./lexicon.ts";
import { SHARE_DAYS, takesWalletShares } from "./mobilepay.ts";
import { applyPassThrough, matchPassThrough, type MovedSum, passThroughReachesBeyond } from "./pass-through.ts";
import { applyPayeeContracts, contractsReachBeyond } from "./payee-contract.ts";
import { UNKNOWN_MERCHANT } from "./merchant.ts";
import { dayNumber } from "./dates.ts";
import { applyFallbackGuess, readsOtherPayees } from "./fallback-guess.ts";
import { applyGamblingServices } from "./gambling-services.ts";
import { applyMerchantKnowledge } from "./merchant-knowledge.ts";
import { applyPayerConsistency } from "./payer-consistency.ts";
import { applyPeopleGuess, peopleGuessReachesBeyond } from "./people-guess.ts";
import { answeredWalletRows, applyPayerRoles, householdMoneyOf, isPayerAnswered, payerHistoryOf, WALLET_PAYER_KEY } from "./payer-role.ts";
import { matchReturns, monthlyRunRows, partyKey, returnClassOf, SHARE_WINDOW_DAYS, steadyParties } from "./returns.ts";
import { mayBeTransferLeg } from "./pairing.ts";
import { normalizeIban } from "./transfers.ts";
import type { Account, CategoryRule, IsoDate, Loan, PayerInput, Transaction } from "./types.ts";

/**
 * Re-derives category and transfer flags for every transaction. Categories
 * the user set by hand are never touched. Returns only the transactions
 * whose enrichment changed, so callers write as little as possible.
 *
 * Order of evidence: the user's rules, built-in rules, the card's merchant
 * code (MCC), the same merchant's other purchases, and last the merchant's
 * industry from the trade register (`industries`: merchant → category).
 * Money that comes back (see matchReturns) takes its payment's category. Last, the member's payer roles (`payers`)
 * move the rows of the payers they name (`applyPayerRoles`). `household` holds the IBANs of the accounts of the
 * household's other members: money to or from one of them is a transfer in every view, though the rows of the
 * other account are not among these. `loans` are the member's saved loans: the rows of a series a home loan is linked to are the mortgage, those of a card's the card's bills.
 * `leaseKeys` are the series the household told are leases: their rows are `leasing`.
 * `guessOpen` files the rows nothing recognised as guesses (`applyFallbackGuess`), the last step; the server's runs say yes.
 */
export function enrichTransactions(
  txs: readonly Transaction[],
  accounts: readonly Account[],
  userRules: readonly CategoryRule[],
  industries: ReadonlyMap<string, string> = new Map(),
  payers?: PayerInput,
  today?: IsoDate,
  household?: ReadonlySet<string>,
  loans?: readonly Loan[],
  guessOpen = false,
  leaseKeys?: readonly string[],
): Transaction[] {
  const steps = enrichSteps(txs, accounts, userRules, industries, payers, today, household, loans, guessOpen, leaseKeys);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

/**
 * The same enrichment for a caller that must not hold the event loop for the whole run: `pause` is awaited between
 * the stages and every few thousand rows inside them. Core stays free of timers, the caller says how to give way.
 */
export async function enrichTransactionsPausing(
  txs: readonly Transaction[],
  accounts: readonly Account[],
  userRules: readonly CategoryRule[],
  industries: ReadonlyMap<string, string>,
  pause: () => Promise<void>,
  payers?: PayerInput,
  today?: IsoDate,
  household?: ReadonlySet<string>,
  loans?: readonly Loan[],
  guessOpen = false,
  leaseKeys?: readonly string[],
): Promise<Transaction[]> {
  const steps = enrichSteps(txs, accounts, userRules, industries, payers, today, household, loans, guessOpen, leaseKeys);
  let step = steps.next();
  while (!step.done) {
    await pause();
    step = steps.next();
  }
  return step.value;
}

/** Rows between two pauses. A stage over this many rows takes tens of milliseconds. */
const CHUNK = 4000;

/**
 * What a rule says depends on the row's names, its card code, the bank's transaction code, whether it has a reference
 * number (or carries none), the payee's account, money in on a card or a loan account and a payee who holds the row's
 * account too, each as a yes or no and never as a value (a number of its own would make every row its own key), whether the account pays the payee steadily, the
 * direction of the money and whether the sum is a car's (`dealerCategory`). A long history repeats the same shop, text
 * and codes thousands of times: each distinct combination is decided once.
 */
function* classify(txs: readonly Transaction[], userRules: readonly CategoryRule[], accounts: readonly Account[]): Generator<void, { next: Transaction[]; byUserRule: Set<string> }, void> {
  const rules = compileRules(userRules);
  const byUserRule = new Set<string>();
  const decided = new Map<string, CategorizeResult>();
  const next: Transaction[] = new Array(txs.length);
  // payees the account pays about the same sum in three or more months: not a single gift to a person
  const steady = steadyParties(txs.filter((t) => t.amountCents < 0 && t.merchant !== UNKNOWN_MERCHANT));
  const steadyIn = steadyParties(txs.filter((t) => t.amountCents > 0 && t.merchant !== UNKNOWN_MERCHANT));
  // the accounts the user's own name sent money to: money in from one of them is the user's own money coming back
  const holders = holdersOf(accounts);
  const debts = new Set(accounts.filter((a) => a.type === "credit_card" || a.type === "loan").map((a) => a.id));
  // only a payment the own-name rule itself would take: no reference, no card code, and no other category from the user
  const sentToOwnName = new Set(txs.filter((t) => t.amountCents < 0 && isUserName(t.counterparty ?? "", holders) && !t.reference?.trim() && noCard(t) && (t.categorySource !== "user" || t.category === "savings" || t.category === "transfer")).map((t) => normalizeIban(t.counterpartyIban)).filter((iban): iban is string => !!iban));
  const isHolderOfAccount = holderOfAccountTest(accounts);
  for (let i = 0; i < txs.length; i++) {
    if (i % CHUNK === CHUNK - 1) yield;
    const t = txs[i]!;
    if (t.categorySource === "user") {
      next[i] = { ...t, isTransfer: t.category === "transfer" };
      continue;
    }
    if (isHold(t)) {
      next[i] = { ...t, category: HOLD_CATEGORY, categorySource: "rule", isTransfer: false };
      continue;
    }
    const steadyPayee = (t.amountCents < 0 ? steady : steadyIn).has(partyKey(t));
    const fromOwnAccount = t.amountCents > 0 && sentToOwnName.has(normalizeIban(t.counterpartyIban) ?? "");
    const onDebtAccount = t.amountCents > 0 && debts.has(t.accountId);
    const holderOfAccount = isHolderOfAccount(t);
    const key = `${holderOfAccount ? "1" : "0"}\u0000${t.amountCents >= 0 ? "+" : "-"}\u0000${t.merchant}\u0000${t.counterparty ?? "\u0001"}\u0000${t.description ?? "\u0001"}\u0000${t.mcc ?? "\u0001"}\u0000${t.bankTxnCode ?? "\u0001"}\u0000${t.reference === undefined ? "\u0001" : t.reference?.trim() ? "1" : "0"}\u0000${t.counterpartyIban?.trim() ? "1" : "0"}\u0000${steadyPayee ? "1" : "0"}\u0000${fromOwnAccount ? "1" : "0"}\u0000${onDebtAccount ? "1" : "0"}\u0000${dealerCategory(t.amountCents)}`;
    let result = decided.get(key);
    if (!result) decided.set(key, (result = categorizeInDirection(steadyPayee || fromOwnAccount || onDebtAccount || holderOfAccount ? { ...t, steadyPayee, fromOwnAccount, onDebtAccount, holderOfAccount } : t, rules, accounts)));
    const { category, source, byUser } = result;
    if (byUser) byUserRule.add(t.id);
    // a rule may say "this is a transfer" too (e.g. a user rule for "OMA SIIRTO")
    next[i] = { ...t, category, categorySource: source, isTransfer: category === "transfer" };
  }
  return { next, byUserRule };
}

const HOLD_CATEGORY = "hold";

/**
 * A payment the bank has reserved and not booked carries no text, code, card class or counterparty account: a hold,
 * until its booking names the payee and the row is sorted again. A reserved transfer names its account, so it is no hold
 * and may still pair with its other leg.
 */
const isHold = (t: Transaction): boolean =>
  t.status === "pending" && t.amountCents < 0 && t.merchant === UNKNOWN_MERCHANT && !t.counterparty?.trim() && !t.description?.trim() && !t.mcc?.trim() && !t.counterpartyIban?.trim() && !t.bankTxnCode?.trim();

/** Money out that the people rules read as a person by the shape of a credit transfer alone: no reference, no card and no word of the bank's for a payment between people (categorize-people.ts, `unreferenced`). */
const isGuessedPerson = (t: Transaction): boolean => t.category === "p2p" && t.categorySource === "rule" && !!t.counterpartyIban?.trim() && referenceOf(t) === "" && !isMobilePay(t);

/** Rows nothing recognised take their merchant's other purchases' category, else the lexicon's company rows (lexicon.ts), else the merchant's found register industry, else the lexicon's stems. After transfer detection, which treats such rows as possible own transfers. */
function* applyMerchantEvidence(
  next: readonly Transaction[],
  accounts: readonly Account[],
  industries: ReadonlyMap<string, string>,
  payeeLedgers: ReadonlySet<string> = ledgersWithPayeeAccounts(next),
): Generator<void, void, void> {
  const likeOthers = merchantCategories(next);
  const cards = new Set(accounts.filter((a) => a.type === "credit_card").map((a) => a.id));
  const shops = businessMerchants(next, payeeLedgers);
  const lender = lenderEvidence(next, cards, holdersOf(accounts), accounts);
  // for a register class of rental and leasing: the rows in a monthly run of equal sums are a lease's
  const leased = [...industries.values()].includes(CAR_HIRE) ? monthlyRunRows(next.filter((t) => t.amountCents < 0 && t.merchant !== UNKNOWN_MERCHANT)) : null;
  for (let i = 0; i < next.length; i++) {
    if (i % CHUNK === CHUNK - 1) yield;
    const t = next[i]!;
    // a person guessed from a transfer's shape alone gives way to a register entry of its merchant: the name is a business's
    const guessed = isGuessedPerson(t);
    if ((t.categorySource !== "default" && !guessed) || t.amountCents >= 0) continue;
    const same = guessed ? undefined : lender.paid(t) ? "loans" : likeOthers.get(t.merchant);
    const registered = lender.industry(t, industries.get(t.merchant));
    // the register's class for the sale of motor vehicles names a dealer: the sum tells the car from its upkeep.
    // The class of car rental and leasing: a payment in a monthly run of equal sums is a lease, any other a rental
    const industry = registered === "vehicle_purchase" ? dealerCategory(t.amountCents) : registered === CAR_HIRE ? hireCategory(!!leased?.has(t.id)) : registered;
    // debt too: a collection agency's industry means debt service
    const kind = industry ? getCategory(industry).kind : null;
    // the lexicon of Finnish brands and trade words stands between the merchant's other purchases and the register; only a stem of it (a guess) gives way to a found register entry
    const business = guessed || isBusinessRow(t, cards, shops);
    const listed = same ? null : business ? lexiconCategory(t) : null;
    // only on business rows: a person who shares a company's name stays a person
    const registeredCategory = industry && (kind === "expense" || kind === "debt") && business ? industry : null;
    if (same) Object.assign(t, { category: same, categorySource: "merchant" });
    // a found register entry that gives a category beats a stem of the lexicon (a guess too); a company row of it beats the register
    else if (listed && !(listed.source === "industry" && registeredCategory)) Object.assign(t, { category: listed.category, categorySource: listed.source });
    else if (registeredCategory) Object.assign(t, { category: registeredCategory, categorySource: "industry" });
  }
}

/** Last, so a refund takes the category the payment finally got (rule, card code, industry). */
function applyReturns(next: readonly Transaction[], returns: ReadonlyMap<string, string>): void {
  const byId = new Map(next.map((t) => [t.id, t]));
  for (const [id, purchaseId] of returns) {
    const refund = byId.get(id)!;
    const purchase = byId.get(purchaseId)!;
    const kind = getCategory(purchase.category).kind;
    if (!purchase.isTransfer && (kind === "expense" || kind === "debt")) Object.assign(refund, { category: purchase.category, categorySource: "match", isTransfer: false });
  }
}

/** The IBANs of the accounts and of the household's other members' (`household`): a payer or payee with one of them is not a stranger. */
const ownIbansOf = (accounts: readonly Account[], household?: ReadonlySet<string>) => new Set([...accounts.map((a) => normalizeIban(a.iban)).filter((x): x is string => !!x), ...(household ?? [])]);

const changedRows = (next: readonly Transaction[], txs: readonly Transaction[]) =>
  next.filter((t, i) => {
    const before = txs[i]!;
    return t.category !== before.category || t.categorySource !== before.categorySource || t.isTransfer !== before.isTransfer;
  });

function* enrichSteps(
  txs: readonly Transaction[],
  accounts: readonly Account[],
  userRules: readonly CategoryRule[],
  industries: ReadonlyMap<string, string>,
  payers?: PayerInput,
  today?: IsoDate,
  household?: ReadonlySet<string>,
  loans?: readonly Loan[],
  guessOpen = false,
  leaseKeys?: readonly string[],
): Generator<void, Transaction[], void> {
  const { next, byUserRule } = yield* classify(txs, userRules, accounts);
  yield;
  applyCardBills(next, byUserRule, accounts);
  // before the returns: an instalment of a debt is no purchase a friend's share is set against
  applyPayeeContracts(next, byUserRule);
  yield;

  // money that comes back (refund, repaid person, shared bill) cancels its payment; both rows stay out of transfer pairing
  const ownIbans = ownIbansOf(accounts, household);
  const returns = matchReturns(next, ownIbans, new Set([...byUserRule, ...answeredWalletRows(next, payers)]), today, householdMoneyOf(next, payers, coHolderMoney(accounts)));
  yield;
  const { transfers, cardBills } = settleTransfers(next, accounts, new Set([...returns.keys(), ...returns.values()]), household);
  for (const t of next) {
    if (t.categorySource === "user") continue;
    if (transfers.has(t.id)) {
      t.category = "transfer";
      t.categorySource = "transfer";
      t.isTransfer = true;
    } else if (cardBills.has(t.id)) {
      // a rule's verdict, so the merchant's other rows and its industry do not overrule it
      t.category = "card_bill";
      t.categorySource = "rule";
    }
  }
  // money into a loan payment account is the household's own transfer, as is its leg on the paying account
  const paying = loanPaymentAccounts(accounts, next, today ?? next.reduce((day, t) => (t.bookingDate > day ? t.bookingDate : day), "0000-00-00"));
  for (const t of next) {
    if (t.categorySource !== "user" && paying.legs.has(t.id)) Object.assign(t, { category: "transfer", categorySource: "transfer", isTransfer: true });
  }
  // money that only passes through: a sum in and the same sum out between two parties outside the household
  const passed = matchPassThrough(next, ownIbans, holdersOf(accounts), new Set([...byUserRule, ...returns.keys(), ...returns.values()]));
  applyPassThrough(next, passed);
  yield;

  yield* applyMerchantEvidence(next, accounts, industries);
  // before the returns, so a refund and a friend's share take the category the purchase got here
  applyMerchantKnowledge(next);
  applyReturns(next, returns);
  const locked = new Set([...byUserRule, ...returns.keys(), ...returns.values(), ...passed.keys(), ...passed.values()]);
  applyPayerConsistency(next, locked);
  // a person paid back whole is one pair: the payment stays with its return, whatever role the person has
  applyPayerRoles(next, locked, payers, undefined, coHolderMoney(accounts));
  applyPeopleGuess(next, locked);
  applyGamblingServices(next, locked);
  applyDeclaredLenders(next, locked, loans);
  applyDeclaredMortgages(next, locked, loans);
  applyDeclaredCards(next, locked, loans);
  applyLeases(next, locked, leaseKeys);
  // last: what nothing recognised is filed as a guess, and a refund takes the category of the purchase it came back from
  if (guessOpen && applyFallbackGuess(next, new Set([...byUserRule, ...returns.keys(), ...passed.keys(), ...passed.values()]), returns)) applyReturns(next, returns);
  return changedRows(next, txs);
}

// ── one merchant's rows ──────────────────────────────────

export interface IslandInput {
  /**
   * The day the full run is given (the server's today): a contract's closing refund is paired when the contract has ended
   * by it. Without one the run reads the newest booked row of `rows`, which for one merchant's rows is not the history's.
   */
  today?: IsoDate;
  /** The IBANs of the accounts of the household's other members (`enrichTransactions`). */
  household?: ReadonlySet<string>;
  /**
   * Every row of the merchants concerned (and no others), as stored after the change, in the order the full run
   * gets them: date, then id.
   */
  rows: readonly Transaction[];
  /** What rows the change touched were before it (a category the user had set); other rows were as stored. */
  before: ReadonlyMap<string, Pick<Transaction, "category" | "categorySource">>;
  accounts: readonly Account[];
  rules: readonly CategoryRule[];
  /** The user's rules before the change. */
  oldRules: readonly CategoryRule[];
  industries: ReadonlyMap<string, string>;
  /** Rows outside the island that returns matched (stored source "match"): a friend's share carries its purchase's category. */
  outsideMatches: readonly (Pick<Transaction, "accountId" | "bookingDate" | "amountCents"> & { wallet?: boolean })[];
  /** The sum and day of every row outside the island that is no own transfer: money passes through between merchants (pass-through.ts). None given: no rows outside. */
  outsideSums?: readonly MovedSum[];
  /** The member's payer roles. */
  payers?: PayerInput;
  loans?: readonly Loan[]; // a home loan's payments are the mortgage row by row, so they stay inside the merchant
  /**
   * Every row of the history that is money in, as far as a payer is told from it (payer, sum, day): a payer's median reads
   * rows outside the island. Needed when `payers` has a role; without it the full run answers.
   */
  payerRows?: readonly Pick<Transaction, "counterparty" | "counterpartyIban" | "description" | "amountCents" | "bookingDate">[];
  /** As `enrichTransactions`: the rows nothing recognised are filed as guesses. */
  guessOpen?: boolean;
  /** The series keys the household told are leases (lease.ts). */
  leaseKeys?: readonly string[];
}

export type IslandResult = { ok: true; changed: Transaction[] } | { ok: false; reason: string };

/**
 * The enrichment after a single change (one category set by hand, one merchant rule) for the rows of the merchants
 * concerned, without reading the rest of the history. The result is what `enrichTransactions` over the whole
 * history would give for those rows, and nothing outside them changes. Every cross-row stage is checked and the
 * answer is `ok: false` when one of them might reach beyond the island, so the caller runs the full enrichment:
 *
 * - votes, card bills, industry and refunds of one merchant stay inside its rows;
 * - transfer pairing is unchanged when no row of the island pairs (none was paired) and each row either keeps its
 *   part in it or leaves it for good (a row that was never paired leaving the candidates changes nobody's pairing);
 * - a card's payment channel (card-channel.ts) is knowledge about the whole history, and the island is not handed it.
 *   A channel is learned from pairs only, so an island with a pair has answered already. A row that a channel learned
 *   elsewhere decides can pair, and is stored as a transfer or as a card bill the steps here do not give, so the
 *   stored rows are not reproduced; a row that starts to be one takes a part in pairing. Each ends in the full run;
 * - a lender is a merchant with a credit payout among its own rows, so a payout that comes or goes is checked;
 * - returns are unchanged when each row keeps its part, and a friend's share outside the island that follows an
 *   island purchase is looked for;
 * - payer roles act on one row from the row and the payer's median, and the median is read from `payerRows`, so a
 *   merchant's roles stay inside the island;
 * - money that passes through (pass-through.ts) and a lender's account under another payee name (payee-contract.ts) read
 *   other merchants: a row either moved is not reproduced here, and an island whose rows change what they offer either ends in the full run;
 * - a person's money is filed by whether that person has sent money (people-guess.ts) and is a member of the household by
 *   their steady money in and the months paid to them (payer-role.ts), which the island does not see: an island with
 *   such a row ends in the full run;
 * - the old inputs run through the same steps must give the stored rows back, which also catches a stored state that
 *   an earlier version derived differently.
 */
export function enrichIsland(input: IslandInput): IslandResult {
  const { rows, accounts, industries } = input;
  // MobilePay money answered as shares of purchases reads the rows of other merchants: its purchase
  if (input.payers?.roles.some((r) => r.role === "cost_share" && r.counterpartyKey === WALLET_PAYER_KEY)) return { ok: false, reason: "answered MobilePay shares read the purchases of other merchants" };
  if (input.payers?.roles.length && !input.payerRows) return { ok: false, reason: "payer roles read the payer's rows outside the merchant" };
  // the guess of an intermediary's payment reads a person's repayment, a row of another payee
  if (input.guessOpen && readsOtherPayees(rows)) return { ok: false, reason: "the guess of an intermediary's payment reads other payees' rows" };
  const history = input.payerRows && input.payers?.roles.length ? payerHistoryOf(input.payerRows) : undefined;
  if (rows.some((t) => t.categorySource === "transfer")) return { ok: false, reason: "a row of the merchant is paired as a transfer" };
  const ownIbans = ownIbansOf(accounts, input.household);
  const holders = holdersOf(accounts);
  const run = (txs: readonly Transaction[], userRules: readonly CategoryRule[]) => {
    const steps = classify(txs, userRules, accounts);
    let step = steps.next();
    while (!step.done) step = steps.next();
    const { next, byUserRule } = step.value;
    applyCardBills(next, byUserRule, accounts);
    applyPayeeContracts(next, byUserRule);
    return { next, byUserRule, returns: matchReturns(next, ownIbans, byUserRule, input.today, householdMoneyOf(next, input.payers, coHolderMoney(accounts), history)) };
  };
  const finishWith = (staged: ReturnType<typeof run>, payeeLedgers: ReadonlySet<string>) => {
    // no row of the island pairs: the transfer stage adds nothing to it
    const next = staged.next.map((t) => ({ ...t }));
    const evidence = applyMerchantEvidence(next, accounts, industries, payeeLedgers);
    while (!evidence.next().done);
    applyMerchantKnowledge(next);
    applyReturns(next, staged.returns);
    // as in the full run: the member's rules and both rows of every return are the roles' to leave
    const locked = new Set([...staged.byUserRule, ...staged.returns.keys(), ...staged.returns.values()]);
    applyPayerConsistency(next, locked);
    applyPayerRoles(next, locked, input.payers, history, coHolderMoney(accounts));
    applyGamblingServices(next, locked);
    applyDeclaredLenders(next, locked, input.loans);
    applyDeclaredMortgages(next, locked, input.loans);
    applyDeclaredCards(next, locked, input.loans);
    applyLeases(next, locked, input.leaseKeys);
    if (input.guessOpen && applyFallbackGuess(next, new Set([...staged.byUserRule, ...staged.returns.keys()]), staged.returns)) applyReturns(next, staged.returns);
    return next;
  };
  // Whether a ledger (an account's rows of one source) carries payee accounts is known from the island's rows as far
  // as they show one; rows outside may show one too. The industry shops depend on it, so the answer must be the same
  // with and without them.
  const seen = ledgersWithPayeeAccounts(rows);
  const possible = new Set(rows.map(ledgerOf));
  const finish = (staged: ReturnType<typeof run>) => {
    const low = finishWith(staged, seen);
    if (seen.size === possible.size) return low;
    const high = finishWith(staged, possible);
    return low.every((t, i) => t.category === high[i]!.category && t.categorySource === high[i]!.categorySource && t.isTransfer === high[i]!.isTransfer) ? low : null;
  };

  const was = rows.map((t) => ({ ...t, ...input.before.get(t.id) }));
  const old = run(was, input.oldRules);
  // the old inputs must reproduce what is stored, or the stored state is not what a full run left
  const oldFinal = finish(old);
  if (!oldFinal) return { ok: false, reason: "industry shops depend on payee accounts outside the merchant" };
  for (let i = 0; i < rows.length; i++) {
    const stored = was[i]!;
    const f = oldFinal[i]!;
    if (f.category !== stored.category || f.categorySource !== stored.categorySource || f.isTransfer !== stored.isTransfer) {
      return { ok: false, reason: "the stored rows are not what the old rules give" };
    }
  }

  const now = run(rows, input.rules);
  for (let i = 0; i < rows.length; i++) {
    const o = old.next[i]!;
    const n = now.next[i]!;
    // pairing: the same part in it, or no part any more
    const oldKey = transferKey(o);
    const newKey = transferKey(n);
    if (oldKey !== newKey && newKey !== INERT) return { ok: false, reason: "a row may take part in transfer pairing" };
    // a payout makes its merchant a lender, and the issuer fallback spares the payments of its contract, also the ones stored as card bills here
    if (isLenderPayout(o, holders) !== isLenderPayout(n, holders)) return { ok: false, reason: "a lender's payout came or went" };
    // friends' MobilePay shares are set against purchases that are no bill, cash or person: crossing that line moves them
    if (o.amountCents < 0 && takesWalletShares(o) !== takesWalletShares(n)) return { ok: false, reason: "a purchase became one MobilePay shares may be set against, or stopped being one" };
    const oldReturn = returnKey(o, ownIbans, old.byUserRule.has(o.id));
    const newReturn = returnKey(n, ownIbans, now.byUserRule.has(n.id));
    if (oldReturn === "share" || newReturn === "share") return { ok: false, reason: "a row may be a friend's share of a bill" };
    if (oldReturn !== newReturn) {
      // an incoming row that matched nothing can leave the candidates; anything else changes who is matched
      const leaves = o.amountCents >= 0 && oldReturn === "plain" && newReturn === "none" && !old.returns.has(o.id);
      if (!leaves) return { ok: false, reason: "a row's part in returns changed" };
    }
  }
  // the pairs found in the island are the pairs of the full run
  if (old.returns.size !== now.returns.size || [...old.returns].some(([k, v]) => now.returns.get(k) !== v)) return { ok: false, reason: "returns match differently" };
  // a purchase in the island must not have a matched row outside it: a friend's share carries its category
  const next = finish(now);
  if (!next) return { ok: false, reason: "industry shops depend on payee accounts outside the merchant" };
  if (passThroughReachesBeyond({ rows: old.next, settled: old.byUserRule }, { rows: now.next, settled: now.byUserRule }, ownIbans, input.outsideSums ?? [])) return { ok: false, reason: "a row began or stopped being one that money may pass through" };
  if (contractsReachBeyond({ rows: old.next, settled: old.byUserRule }, { rows: now.next, settled: now.byUserRule })) return { ok: false, reason: "a lender's account is read from the invoices of other payee names" };
  if (peopleGuessReachesBeyond(oldFinal, next, (t) => isPayerAnswered(t, input.payers))) return { ok: false, reason: "a person's money is read with their other rows, outside the merchant" };
  const changed = changedRows(next, rows);
  if (input.outsideMatches.length) {
    for (const [i, t] of next.entries()) {
      // a purchase whose category differs from the one the share outside took from it
      if (t.amountCents >= 0 || t.category === oldFinal[i]!.category) continue;
      const day = dayNumber(t.bookingDate);
      for (const m of input.outsideMatches) {
        const gap = dayNumber(m.bookingDate) - day;
        if (gap < 0 || gap > SHARE_WINDOW_DAYS) continue;
        // a MobilePay share names no one and may be any part of the purchase, on any account: a match in its days may be this one's
        if (m.wallet && gap <= SHARE_DAYS) return { ok: false, reason: "a share outside the merchant follows one of its purchases" };
        if (m.accountId !== t.accountId) continue;
        // a share is one part of the bill: the whole bill is one to eight times its amount (see matchReturns)
        const total = -t.amountCents;
        const parts = Math.round(total / m.amountCents);
        if (parts === 1 ? total === m.amountCents : parts >= 2 && parts <= 8 && Math.abs(total - parts * m.amountCents) < parts) {
          return { ok: false, reason: "a share outside the merchant follows one of its purchases" };
        }
      }
    }
  }
  return { ok: true, changed };
}

/** A row that takes no part in pairing: the user's own choice, or neither a leg nor a card bill. */
const INERT = "inert";
const transferKey = (t: Transaction): string => {
  if (t.categorySource === "user") return INERT;
  const pairs = mayBeTransferLeg(t);
  return !pairs && t.category !== "card_bill" ? INERT : `${pairs ? "leg" : ""}${t.category === "card_bill" ? "bill" : ""}`;
};

/** What returns look at in a row's state (the rest of what they read is in the bank's fields, which a change does not touch). */
const returnKey = (t: Transaction, ownIbans: ReadonlySet<string>, locked: boolean) => returnClassOf(t, ownIbans, locked);

/** Categories whose rows say nothing about what a merchant sells. */
const NO_VOTE = new Set(["p2p", "p2p_in", "card_bill", "cash", "fees"]);

/**
 * The category most of a merchant's purchases got from a rule or a card
 * code, for its rows that nothing recognised (e.g. the same shop without an
 * MCC). Hand-set rows do not count: "apply to this merchant" is a rule.
 * Payments to people, card bills, cash and fees do not vote: a café paid
 * once with MobilePay is still a café.
 */
function merchantCategories(txs: readonly Transaction[]): Map<string, string> {
  const votes = new Map<string, Map<string, number>>();
  for (const t of txs) {
    if (t.amountCents >= 0 || (t.categorySource !== "rule" && t.categorySource !== "mcc") || t.merchant === UNKNOWN_MERCHANT) continue;
    if (getCategory(t.category).kind !== "expense" || NO_VOTE.has(t.category)) continue;
    const m = votes.get(t.merchant) ?? new Map<string, number>();
    m.set(t.category, (m.get(t.category) ?? 0) + 1);
    votes.set(t.merchant, m);
  }
  const out = new Map<string, string>();
  for (const [merchant, m] of votes) {
    const total = [...m.values()].reduce((a, b) => a + b, 0);
    const [category, count] = [...m.entries()].sort((a, b) => b[1] - a[1])[0]!;
    if (count / total >= 0.6) out.set(merchant, category);
  }
  return out;
}
