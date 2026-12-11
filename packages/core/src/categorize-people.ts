/**
 * People in the category rules: money to and from a person, and money another holder of the user's account moves.
 * What moves between the people of a household and their relatives is neither pay nor shopping, and a person's first
 * name or surname is often a shop's brand too (Elisa, Helen, Silja, Asko, Virta), so a person is told before the shops.
 */
import type { CategorizeInput, CompiledRule } from "./categorize.ts";
import { hasTerminalShape } from "./industry.ts";
import { lexiconCategory } from "./lexicon.ts";
import { dropCardAccountPrefix, fold } from "./merchant.ts";
import { partyKind } from "./party-kind.ts";
import { holdersIn, type Name, nameOf, samePerson, userNameOf } from "./person-names.ts";
import type { Account } from "./types.ts";
import { hasPayeeForm, INVOICE_WORDS, isBusinessPaymentText, isCardCode, isPersonShaped, isRefundText, isRent, MOBILEPAY_SHOP_PREFIX, MOBILEPAY_WORDS, namesBusiness, PERSON_PAYMENT_WORDS, words } from "./wording.ts";
import { isOrganisationName, isPurchaseText, isWorkText } from "./wording-lenders.ts";

export interface Holders {
  /** The user's own name. Null: the accounts do not tell it, and then nobody is told apart. */
  user: Name | null;
  /** Everyone else who holds one of the user's accounts. */
  others: readonly Name[];
}

const NOBODY: Holders = { user: null, others: [] };
const known = new WeakMap<readonly Account[], Holders>();

/**
 * Who holds the accounts, from the holders the bank gives ("A, B"). The user is the one name on the most accounts
 * (`userNameOf`). When the accounts do not tell it, nobody is told apart and every row is read as before.
 */
export function holdersOf(accounts: readonly Account[]): Holders {
  if (!accounts.length) return NOBODY;
  let holders = known.get(accounts);
  if (!holders) {
    const user = userNameOf(accounts);
    holders = user ? { user, others: accounts.flatMap((a) => holdersIn(a.holder).map((h) => h.name)).filter((name) => !samePerson(name, user)) } : NOBODY;
    known.set(accounts, holders);
  }
  return holders;
}

/**
 * Whether a row's payer or payee is one of the holders the bank names for the row's own account, a joint account's: that
 * person moves money on an account of their own. An account with one holder has no such party. Decided once per account and name.
 */
export function holderOfAccountTest(accounts: readonly Account[]): (t: { accountId: string; counterparty: string | null }) => boolean {
  const holders = new Map(accounts.map((a) => [a.id, holdersIn(a.holder).map((h) => h.name)]));
  const decided = new Map<string, boolean>();
  return (t) => {
    const names = holders.get(t.accountId);
    if (!t.counterparty || !names || names.length < 2) return false;
    const key = `${t.accountId}\u0000${t.counterparty}`;
    let held = decided.get(key);
    if (held === undefined) decided.set(key, (held = names.some((name) => samePerson(nameOf(t.counterparty!), name))));
    return held;
  };
}

/** Whether a payee's name is the user's own, with its words in either order. */
export const isUserName = (name: string, holders: Holders): boolean => !!holders.user && samePerson(nameOf(name), holders.user);

const MOBILEPAY_TEXT = words(`${MOBILEPAY_WORDS}|SIIRTO HENKILO(?:LLE|LTA)`);
const SHOP_PREFIX = new RegExp(String.raw`^(?:${MOBILEPAY_SHOP_PREFIX})\s*\*\s*`);
/** The wallet's own word in front of a payee ("MOBILEPAY KORHONEN LIISA"): it is no part of the name, which has the same shape with it and without it. */
const WALLET_PREFIX = new RegExp(String.raw`^(?:${MOBILEPAY_WORDS})\s+`);
const BANK_PERSON_PAYMENT = words(PERSON_PAYMENT_WORDS);

/**
 * Whether a payee names a trade by a stem of the lexicon (a pizzeria, a bakery): a business, however it is paid. Only
 * stems count: the brands of the lexicon are often a person's first name too (Elisa, Helen), so a brand in a name
 * does not make it a business.
 */
export const namesTradeStem = (name: string): boolean => lexiconCategory({ merchant: name, counterparty: name, description: null })?.source === "industry";
/** "LASKU 12": a glued number does not make it another word. */
const INVOICE_TEXT = words(INVOICE_WORDS, true);

/** A reference number written into a message: the word for one, an RF reference (its groups may stand apart), or six digits at least as long as a bank's (single spaces between them: references print in fives). */
const REFERENCE_TEXT = /(?<![A-Z0-9])VIITE[A-Z]*|(?<![A-Z0-9])RF\d{2}(?: ?[A-Z0-9]){4,}|\d(?: ?\d){5}/;

/** The folded payee, without the country and the city a card account writes in front of it ("OSTO FIN KUOPIO MOB.PAY*MATTI MEIKALAINEN"): the merchant's name is read without them too. */
const payeeOf = (input: CategorizeInput) => dropCardAccountPrefix(fold(input.counterparty ?? "").trim());
/**
 * No card in the row: no card code, no code of the bank's for a card, and no text of a card terminal. One bank gives
 * neither code, and there the terminal's number and town are all that tells a purchase. A card pays a shop, whatever
 * the shop is called, also one named like a person or like a lender.
 */
export const noCard = (row: Pick<CategorizeInput, "mcc" | "bankTxnCode" | "counterparty" | "description">) => !row.mcc && !isCardCode(row.bankTxnCode) && !hasTerminalShape(row);

/** The payer or payee is another holder of the user's accounts: a person of the household, whatever the text says. */
function isCoHolder(input: CategorizeInput, holders: Holders): boolean {
  // a company named after its owner is a company
  if (!holders.user || !input.counterparty || hasPayeeForm(payeeOf(input))) return false;
  const name = nameOf(input.counterparty);
  return !samePerson(name, holders.user) && holders.others.some((other) => samePerson(name, other));
}

/** The wallet company as the bank prints it as the payer ("VIPPS MOBILEPAY AS"), the person being in the text. */
const WALLET_WORDS = new RegExp(String.raw`\b(?:${MOBILEPAY_WORDS})\b|\bAS\b`, "g");
const isWalletCompany = (payee: string): boolean => !/[A-Z0-9]/.test(payee.replace(WALLET_WORDS, ""));

/**
 * Whether a row is money between the user and another holder of their accounts, by transfer or MobilePay: money between
 * members of the household. The person is named by the payee, behind a card's MobilePay prefix, or in the text where the
 * wallet company is the payer. Money out with a reference number is a bill she is paid for, not her own move.
 */
export function coHolderMoney(accounts: readonly Account[]): (t: CategorizeInput) => boolean {
  const holders = holdersOf(accounts);
  return (t) => {
    if (!holders.user) return false;
    const payee = payeeOf(t);
    const viaCard = SHOP_PREFIX.test(payee);
    const byText = isWalletCompany(payee) && WALLET_PREFIX.test(fold(t.description ?? "").trim());
    if (!byText && (hasPayeeForm(payee) || !t.counterparty)) return false;
    const named = (byText ? fold(t.description ?? "").trim() : payee).replace(SHOP_PREFIX, "").replace(WALLET_PREFIX, "");
    const name = nameOf(named);
    if (samePerson(name, holders.user) || !holders.others.some((other) => samePerson(name, other))) return false;
    if (viaCard || byText) return true;
    return noCard(t) && (t.amountCents > 0 || !t.reference?.trim());
  };
}

/**
 * The rules about people. `namedLikeBusiness`, `shopMcc` and `namesShopOrService` are the category rules' own knowledge
 * of shops.
 *   first: before every built-in rule. MobilePay to or from a person, a co-holder's money out of an account that is hers too
 *          (`holderOfAccount`: her own money taken out of the joint account, so no saving or spending of the user's), and money in from a co-holder on another account: an own transfer by the bank's words or code
 *          is the sender's own, so from a co-holder it is no saving of the user's drawn.
 *   plain: after the rules that read a purpose (pay, benefits, loans, the bank's codes) and before the shops.
 */
export function peopleRules(
  namedLikeBusiness: (name: string) => boolean,
  shopMcc: (mcc: string | null) => boolean,
  namesShopOrService: (message: string) => boolean,
): { first: CompiledRule[]; plain: CompiledRule[] } {
  // a person has the shape of a name, by the rule that keeps a name from the trade register, no company form at an end or
  // between two words ("BOSTADS AB EXEMPEL"), no word of a school or an association and no trade word, and no company by
  // partyKind (a legal form, a business id in the text, a payee the app knows)
  const person = (name: string, text = "", surnameBank = false) => isPersonShaped(name) && !hasPayeeForm(name) && !namesBusiness(name) && !isOrganisationName(name) && !namedLikeBusiness(name) && partyKind(name, text, surnameBank) !== "company";

  // the name after the wallet's prefix is judged: a trade word in it ("TAIKA PIZZA") makes it a business with the prefix as without
  const walletPerson = (name: string) => person(name) && !namesTradeStem(name);

  const viaMobilePay = (input: CategorizeInput): boolean => {
    const payee = payeeOf(input);
    // booked as a card purchase, MobilePay stands in front of the payee: a person's name behind it is a person, unless the card's code names a shop
    const behind = payee.replace(SHOP_PREFIX, "");
    // the wallet's row cuts the name short ("ESIMERKIN KAUPUN"): the fuller name the payee's other rows gave the merchant
    // is judged too, and a business by it is no person
    const whole = fold(input.merchant);
    const cutBusiness = whole.length > behind.length && whole.startsWith(behind) && !walletPerson(whole);
    if (behind !== payee) return !shopMcc(input.mcc) && walletPerson(behind) && !cutBusiness;
    return MOBILEPAY_TEXT.test(fold([input.counterparty, input.description].filter(Boolean).join(" "))) && walletPerson(payee.replace(WALLET_PREFIX, ""));
  };

  /** A transfer to or from a person: a co-holder, or a name with the bank's own word for a payment between people. */
  const plain = (text: string, input: CategorizeInput, holders: Holders) =>
    noCard(input) && (isCoHolder(input, holders) || (BANK_PERSON_PAYMENT.test(text) && person(payeeOf(input), input.description ?? "")));

  /**
   * Money to or from a person named without the bank's word: a credit transfer, which has the payee's account, with no
   * reference number. With a number the payee may be a sole trader. The absence of card evidence is not enough: a
   * card purchase from a bank that sends no code and no card text is named like a person too (a shop and its town),
   * and has no payee account. The message alone may still name a purchase (a word of a shop's or service's rule, a
   * word of a purchase, or the bank's own text of a card purchase), an invoice or a reference written into the text:
   * the payee is a trade's then and the rules that follow decide. Money in is left alone by the shop words (a friend
   * sends the share of a lunch) but not by rent or pay for work: that is earned. A payee the account pays or is
   * paid the same sum month after month (rent, a childminder, a coach) is no single gift, and the user's own name is
   * no other person: both are read as before, and a steady payee keeps its series. Money out with no payee account is a credit transfer when it has a free-text note. A company the lexicon names (a
   * brand that is the whole name) is no person.
   */
  /** The message names a purpose: an invoice, a reference, a purchase, a shop or service, rent or pay for work, or a payee the lexicon knows. */
  const namesPurpose = (input: CategorizeInput, message: string, out: boolean): boolean =>
    isBusinessPaymentText(message) ||
    INVOICE_TEXT.test(message) ||
    REFERENCE_TEXT.test(message) ||
    isPurchaseText(message) ||
    (out ? namesShopOrService(message) : isRent(message) || isWorkText(message)) ||
    !!lexiconCategory({ merchant: input.merchant, counterparty: input.counterparty, description: input.description, counterpartyIban: input.counterpartyIban });

  const unreferenced = (input: CategorizeInput, holders: Holders): boolean => {
    const out = input.amountCents < 0;
    const message = fold(input.description ?? "");
    // a row built without the field (the kit's, the demo's) says nothing. Money out without the payee's account is a credit transfer only when it carries a free-text note; money in is not asked for the payer's account, which a bank often gives none of
    if (input.reference === undefined || input.reference?.trim() || (out && !input.counterpartyIban?.trim() && !message.trim()) || !noCard(input)) return false;
    if (input.steadyPayee || isUserName(input.counterparty ?? "", holders)) return false;
    if (!out && isRefundText(message)) return false;
    return person(payeeOf(input), message, true) && !namesPurpose(input, message, out);
  };

  const rule = (category: string, direction: "in" | "out", test: CompiledRule["test"]): CompiledRule => ({ category, income: false, field: "any", direction, test });
  // Money to or from the user's own name with no row on another of the user's accounts to pair with: the other account is
  // not connected. It is the user's money moved, either way, unless the row names a purpose (an invoice of a sole
  // trader, rent, a refund) or is a company named after its owner. It is saved like the bank's own code for such a
  // move (`CODE_RULES`), so Tulos adds up and the data quality card sees it (`own_unconnected`); a pair found later
  // makes it a transfer. Money in that names an account which is no account of the household may be a namesake's, unless
  // the user's own name sent money to that account (`fromOwnAccount`): then it is the money coming back. A bank often
  // gives no payer account on money in.
  const ownName: CompiledRule = {
    category: "savings",
    income: false,
    field: "any",
    test: (_text, input, holders) => {
      if (!noCard(input) || hasPayeeForm(payeeOf(input)) || !isUserName(input.counterparty ?? "", holders) || input.reference?.trim() || (input.amountCents > 0 && input.counterpartyIban?.trim() && !input.fromOwnAccount)) return false;
      const message = fold(input.description ?? "");
      return !(input.amountCents > 0 && isRefundText(message)) && !namesPurpose(input, message, input.amountCents < 0);
    },
  };
  return {
    first: [
      rule("p2p_in", "in", (_text, input) => viaMobilePay(input)),
      rule("p2p", "out", (_text, input) => viaMobilePay(input)),
      // money in from her stays money from a person below: who paid into the account is the money trace's to say (ADR 0017).
      // A payment with a reference number is a bill she is paid for, not her own move
      { category: "transfer", income: false, field: "any", direction: "out", test: (_text, input, holders) => !!input.holderOfAccount && !input.reference?.trim() && noCard(input) && isCoHolder(input, holders) },
      rule("p2p_in", "in", (_text, input, holders) => noCard(input) && isCoHolder(input, holders)),
    ],
    // rent paid to a person is rent: a private landlord, or the share paid to the one who pays it
    plain: [ownName, rule("p2p_in", "in", (text, input, holders) => plain(text, input, holders) || unreferenced(input, holders)), rule("housing", "out", (text, input, holders) => isRent(text) && plain(text, input, holders)), rule("p2p", "out", (text, input, holders) => plain(text, input, holders) || unreferenced(input, holders))],
  };
}
