/**
 * The bank's own transaction codes (ISO 20022 BankTransactionCode, domain PMNT), as predicates. Part of the bank
 * dialect (ADR 0008).
 */

// Family and sub-family as the external code list names them (version 8.0, November 2025). A row carries its code as
// "PMNT-CCRD-POSD", or as "CCRD-POSD" when the bank leaves the domain out. A code on none of the lists decides
// nothing: a code that could not be confirmed from the list is not here.

import { alternation } from "./wordlists.ts";

const bankTxnCodes =
  (...codes: string[]) =>
  (code: string | null | undefined): boolean =>
    !!code && codes.includes(code.replace(/^PMNT-/, ""));
// A card purchase's codes (CCRD-POSD, POSC, XBCP, SMRT) are on no list, because they decide nothing: the merchant names
// the category. They cannot rule a row out as a leg of a transfer either. At least one bank's table books a card's
// monthly settlement as POSC, and money loaded with a card to an own account at another bank comes as a purchase.
/** Cash taken out: from an ATM with the card (CCRD), abroad too, or over a counter (CNTR), a branch's too. */
export const isCashWithdrawalCode = bankTxnCodes("CCRD-CWDL", "CCRD-XBCW", "CNTR-CWDL", "CNTR-BCWD");
/** Anything booked with a card (the CCRD family): such a row is no transfer to a person, whatever its payee is named. */
export const isCardCode = (code: string | null | undefined): boolean => /(?:^|-)CCRD-/.test(code ?? "");
/** Pay received, as a credit transfer (RCDT) or an instant one (RRCT): payroll, also from abroad. */
export const isSalaryCode = bankTxnCodes("RCDT-SALA", "RCDT-XBSA", "RRCT-SALA", "RRCT-XBSA");
/**
 * Money moved between the holder's own accounts, sent (ICCN) or received (RCCN). BOOK is any transfer inside one
 * bank, to another person too, so it is not on the list.
 */
export const isOwnTransferCode = bankTxnCodes("ICCN-COAT", "RCCN-COAT");

// The bank's own word for the kind of a row, where it sends one beside or instead of a code. Folded text.
const AUTO_PAYMENT = new RegExp(`\\b(?:${alternation("AUTO_PAYMENT_WORDS")})`);
const HAND_PAYMENT = new RegExp(`\\b(?:${alternation("HAND_PAYMENT_WORDS")})`);
/** A payment that goes by itself: an e-invoice, a direct debit, a standing order. */
export const isAutoPaymentWord = (folded: string): boolean => AUTO_PAYMENT.test(folded);
/** A payment made by the customer in the bank's own service. */
export const isHandPaymentWord = (folded: string): boolean => HAND_PAYMENT.test(folded);
/** The word a card account's row begins its payee text with, as a regex alternation. */
export const CARD_ROW_WORDS = alternation("CARD_ROW_WORDS");
