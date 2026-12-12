/** The parts of the Enable Banking API (https://enablebanking.com/docs/api/reference/) this app reads. */

interface EbAmount {
  currency: string;
  amount: string;
}

export interface EbAccount {
  uid: string;
  /** Stable across sessions, unlike `uid`. Used to recognise an account after a new consent. */
  identification_hash?: string | null;
  account_id?: { iban?: string | null; other?: { identification?: string; scheme_name?: string } | null } | null;
  /** Every identifier the bank gives; a card's masked number (scheme CPAN) may be here instead of in `account_id`. */
  all_account_ids?: { identification?: string | null; scheme_name?: string | null }[] | null;
  /** The account holder or holders ("A;B"), not a name for the account. */
  name?: string | null;
  /** A description set by the user or the bank. */
  details?: string | null;
  /** The bank's product name (Käyttötili, ASP-tili, Nordea Gold). */
  product?: string | null;
  /** ISO 20022: CACC, CARD, CASH, LOAN, OTHR or SVGS. */
  cash_account_type?: string | null;
  /** PRIV or ORGA. */
  usage?: string | null;
  /** What the user is to the account: holder, co-holder, attorney and so on. */
  psu_status?: string | null;
  currency?: string | null;
  /** The credit or overdraft the account may use. */
  credit_limit?: EbAmount | null;
}

export interface EbSession {
  session_id: string;
  accounts: (EbAccount | string)[];
  aspsp: { name: string; country: string };
  access: { valid_until: string };
}

/** A party's account: an IBAN, or another identification with its scheme ("BBAN" for a domestic account number). */
export interface EbPartyAccount {
  iban?: string | null;
  other?: { identification?: string | null; scheme_name?: string | null } | null;
}

/** `organisation_id` is the party's company id as the bank writes it: `identification` is a Finnish business id where a bank sends one. */
interface EbParty {
  name?: string | null;
  organisation_id?: { identification?: string | null; scheme_name?: string | null; issuer?: string | null } | null;
}

export interface EbTransaction {
  entry_reference?: string | null;
  transaction_id?: string | null;
  merchant_category_code?: string | null;
  transaction_amount: EbAmount;
  creditor?: EbParty | null;
  creditor_account?: EbPartyAccount | null;
  debtor?: EbParty | null;
  debtor_account?: EbPartyAccount | null;
  /** ISO 20022: `code` and `sub_code` hold the domain, family and sub-family codes, split as the bank likes. */
  bank_transaction_code?: { description?: string | null; code?: string | null; sub_code?: string | null } | null;
  credit_debit_indicator: "CRDT" | "DBIT";
  status: "BOOK" | "PDNG" | "CNCL" | "HOLD" | "OTHR" | "RJCT" | "SCHD";
  booking_date?: string | null;
  value_date?: string | null;
  transaction_date?: string | null;
  /** The account's balance after the row, from a bank that keeps a running balance. Some leave the currency as "XXX". */
  balance_after_transaction?: { amount: string; currency?: string | null } | null;
  reference_number?: string | null;
  remittance_information?: string[] | null;
  note?: string | null;
}

export interface EbTransactionsPage {
  transactions: EbTransaction[];
  continuation_key?: string | null;
}

export interface EbBalance {
  name?: string;
  balance_amount: EbAmount;
  balance_type: string;
  reference_date?: string | null;
}

/** GET /application: the application the signing key belongs to. `active` is false until accounts are linked in the Control Panel. */
export interface EbApplication {
  active?: boolean;
}

export interface EbAspsp {
  name: string;
  country: string;
  /** Seconds a consent may last. */
  maximum_consent_validity?: number;
  psu_types?: string[];
  /** The Psu-* headers the bank requires on a fetch made with the user present. Absent when the answer does not say. */
  required_psu_headers?: string[];
  /** Where the bank's logo is. It comes from an API answer: only `logoAddress` (logos.ts) decides whether it is used. */
  logo?: string;
}
