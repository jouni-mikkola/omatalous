/** The bank fields ingestion and file imports compare against stored payments. */
import { type Row, str } from "../rows.ts";

/** What ingestion compares a stored row on: when, how much, where it came from and who it was with. */
export interface StoredParty {
  id: string;
  bookingDate: string;
  amountCents: number;
  source: string;
  merchant: string;
  counterparty: string | null;
  description: string | null;
  reference: string | null;
  counterpartyIban: string | null;
  bankReferenceKey: string | null;
  payingCard: string | null;
  purchaseDate: string | null;
  counterpartyBusinessId: string | null;
  valueDate: string | null;
  mcc: string | null;
  bankTxnCode: string | null;
  bankType: string | null;
  balanceAfterCents: number | null;
  /** Comparison without derived merchant spelling. */
  readonly inputSignature: string;
  /** The bank-provided fields as `rowSignature` sums them up: equal to a fresh row's when nothing changed. */
  signature: string;
}

/**
 * The bank-provided fields of a transaction that its categories, flows and reports depend on. The raw payload
 * is left out: nothing derives from it, so a change in it alone is no reason to process the history again.
 */
export function bankSignature(t: {
  bookingDate: string;
  valueDate: string | null;
  amountCents: number;
  status: string;
  counterparty: string | null;
  counterpartyIban: string | null;
  description: string | null;
  reference: string | null;
  mcc: string | null;
  bankTxnCode?: string | null;
  merchant: string;
}): string {
  return JSON.stringify([t.bookingDate, t.valueDate, t.amountCents, t.status, t.counterparty, t.counterpartyIban, t.description, t.reference, t.mcc, t.merchant, t.bankTxnCode ?? null]);
}

export type BankRowFields = { purchaseDate?: string | null; balanceAfterCents?: number | null; bankType?: string | null; payingCard?: string | null; counterpartyBusinessId?: string | null };

/**
 * What ingestion compares a stored row with a fetched one on: `bankSignature` and the fields of migration 0039. They
 * are kept out of `bankSignature` itself, which an import of the user's own export also compares on, and a file
 * exported before the fields were stored must still meet its rows.
 */
export function rowSignature(t: Parameters<typeof bankSignature>[0] & BankRowFields): string {
  return `${bankSignature(t)}${JSON.stringify([t.purchaseDate ?? null, t.balanceAfterCents ?? null, t.bankType ?? null, t.payingCard ?? null, t.counterpartyBusinessId ?? null])}`;
}

/** The columns `fieldsOf` reads. */
export const SIGNATURE_COLUMNS = "booking_date, value_date, amount_cents, status, counterparty, counterparty_iban, description, reference, mcc, bank_txn_code, merchant, purchase_date, balance_after_cents, bank_type, paying_card, counterparty_business_id";

const fieldsOf = (r: Row) => ({
  purchaseDate: str(r.purchase_date),
  balanceAfterCents: r.balance_after_cents == null ? null : Number(r.balance_after_cents),
  bankType: str(r.bank_type),
  payingCard: str(r.paying_card),
  counterpartyBusinessId: str(r.counterparty_business_id),
  bookingDate: String(r.booking_date),
  valueDate: str(r.value_date),
  amountCents: Number(r.amount_cents),
  status: String(r.status),
  counterparty: str(r.counterparty),
  counterpartyIban: str(r.counterparty_iban),
  description: str(r.description),
  reference: str(r.reference),
  mcc: str(r.mcc),
  bankTxnCode: str(r.bank_txn_code),
  merchant: String(r.merchant),
});

export const storedParty = (r: Row): StoredParty => {
  const fields = fieldsOf(r);
  return {
    id: String(r.id), source: String(r.source), bankReferenceKey: str(r.bank_reference_key),
    ...fields, signature: rowSignature(fields),
    get inputSignature() { return rowSignature({ ...fields, merchant: "" }); },
  };
};
