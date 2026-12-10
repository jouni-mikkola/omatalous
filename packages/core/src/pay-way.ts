/**
 * How a bill gets paid, read from what the bank says of its payments: by itself (an e-invoice the bank pays on its due
 * day, a direct debit, a standing order) or by hand (a payment the household types or accepts in the bank each time).
 *
 * Decision: which of the bills that are coming the household has to pay itself.
 *
 * A bank says it in two ways. One is its own word for the kind of row (`bankType`: "e-lasku", "Itsepalvelu"), the other
 * the ISO 20022 code of the row (`bankTxnCode`). Both are tables: a bank whose words are not here, or that sends
 * neither, gives no answer, and a bill with no answer carries no mark.
 */
import { fold } from "./merchant.ts";
import type { Transaction } from "./types.ts";

export type PayWay = "auto" | "hand";

/** The banks' words for a payment that goes by itself, folded: an e-invoice, a direct debit, a standing order. */
const AUTO_WORDS = /\bE-?(?:LASKU|FAKTURA|INVOICE)|\bSUORA(?:MAKSU|VELOITUS)|\bDIRECT DEBIT|\bAUTOGIRO|\bSTANDING ORDER|\bTOISTUVA (?:MAKSU|TILISIIRTO)|\bSTAENDE OVERFORING/;
/** The banks' words for a payment made by the customer in the bank's own service. */
const HAND_WORDS = /\bITSEPALVELU|\bVERKKOPANKKI|\bMOBIILIPANKKI|\bSELF.?SERVICE|\bSJALVBETJANING|\bNATBANK|\bONLINE BANK/;

/**
 * The ISO families and sub-families of a payment that goes by itself: any direct debit (issued or received, as banks
 * book the payer's side under either), and a credit transfer that is a standing order (STDO).
 */
const AUTO_CODE = /(?:^|-)(?:[IR]DDT-[A-Z]{4}|ICDT-STDO)$/;

/** How one payment was made, null when the bank's words and code do not say. */
export function payWayOf(row: Pick<Transaction, "bankType" | "bankTxnCode" | "amountCents">): PayWay | null {
  if (row.amountCents >= 0) return null;
  if (row.bankTxnCode && AUTO_CODE.test(row.bankTxnCode)) return "auto";
  const words = row.bankType ? fold(row.bankType) : "";
  if (!words) return null;
  if (AUTO_WORDS.test(words)) return "auto";
  return HAND_WORDS.test(words) ? "hand" : null;
}

/** How many of a bill's newest payments are read: a bill moved to an e-invoice is read as one from its next payment. */
const NEWEST = 3;

/**
 * How a bill is paid now: the way of the newest of its last three payments that says one. `rows` are the bill's own
 * payments in any order.
 */
export function billPayWay(rows: readonly Pick<Transaction, "bankType" | "bankTxnCode" | "amountCents" | "bookingDate">[]): PayWay | null {
  const newest = [...rows].sort((a, b) => (a.bookingDate < b.bookingDate ? 1 : a.bookingDate > b.bookingDate ? -1 : 0)).slice(0, NEWEST);
  for (const row of newest) {
    const way = payWayOf(row);
    if (way) return way;
  }
  return null;
}
