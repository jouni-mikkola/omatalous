/**
 * Bank wording for money that is not spending or pay: a refund from the tax office, a move between the household's own
 * accounts and a cash withdrawal the bank types as a card payment. Folded upper case, as wording.ts.
 */
import { fold } from "./merchant.ts";
import { declinedWords } from "./wording.ts";
import { alternation } from "./wordlists.ts";

/** Money in from the tax office: a refund of tax paid too much, a category of its own and no benefit. */
export const TAX_REFUND_WORDS = alternation("TAX_REFUND_WORDS");

/** Payers of money in that is Muut tulot by name: a co-op's bonus and the marketplaces that pay out the household's own sales. */
export const OTHER_INCOME_PAYER_WORDS = alternation("OTHER_INCOME_PAYER_WORDS");

/** Co-ops of the S group that pay a member's bonus, surplus refund and share interest: money in from them is Bonukset. */
export const BONUS_PAYER_WORDS = alternation("BONUS_PAYER_WORDS");

/** Interest the bank adds to an account or pays into it ("Koron pääomitus"): money in that is investment income, Osingot ja korot. */
export const INTEREST_CREDIT_WORDS = alternation("INTEREST_CREDIT_WORDS");

/**
 * The bank's own words for a move between the household's accounts that the bank gives no account number for ("Siirto
 * tililtä", "Siirto omalle tilille"): neither income nor saving. A savings account named in the text is saving
 * (isSavingsAccountText), and a card's "luoton siirto omalle tilille" is a credit drawn (CARD_ISSUER_WORDS).
 */
export const OWN_ACCOUNT_TRANSFER_WORDS = alternation("OWN_ACCOUNT_TRANSFER_WORDS");

/**
 * Services that hold the household's own money outside its bank (Revolut, Wise): money sent there or back is a move
 * of own money, never spending, and nobody is asked what it was.
 */
export const OWN_MONEY_SERVICE_WORDS = alternation("OWN_MONEY_SERVICE_WORDS");
const OWN_MONEY_SERVICE = declinedWords(OWN_MONEY_SERVICE_WORDS);
/** Whether a payee's name is one of those services. */
export const isOwnMoneyService = (name: string): boolean => OWN_MONEY_SERVICE.test(fold(name));

/** A cash withdrawal the bank types as a card payment ("Korttimaksu/Nosto"): cash, ahead of the card payment fee words. */
export const CARD_CASH_WORDS = alternation("CARD_CASH_WORDS");
