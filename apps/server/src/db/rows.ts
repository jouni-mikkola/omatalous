/** Row types and SQL row → object mappers shared by the repositories. */
import { cardName, DEFAULT_LANGUAGE, isLanguage, type Account, type AccountType, type CategorySource, type Language, type Transaction, type TransactionStatus } from "@banking/core";
import type { SqlValue } from "./types.ts";

export type Row = Record<string, SqlValue>;

export const str = (v: SqlValue | undefined) => (v == null ? null : String(v));
export const num = (v: SqlValue | undefined) => (v == null ? null : Number(v));

/**
 * `name` is the name the household sees: the user's own when they gave one, else the bank's. The bank's stays in
 * `bankName` (a link rewrites it, never `customName`).
 */
export interface StoredAccount extends Account {
  userId: string;
  bankName: string;
  customName: string | null;
  /** Who holds the account, as the bank gives it ("A, B"). Null: not read yet. "": read, and the bank gave none. */
  holder: string | null;
  /** A card's last four digits ("•••• 1234"). */
  cardMask: string | null;
  creditLimitCents: number | null;
  /** The bank's type code (CACC, CARD, LOAN, SVGS ...) as sent. Null: not asked yet. "": asked, and the bank sent none. */
  bankTypeCode: string | null;
  /** PRIV or ORGA, as the bank sends it. */
  bankUsage: string | null;
  /** The bank's product name, kept apart from `bankName`, which falls back to the holder. */
  bankProduct: string | null;
  /** What the user is to the account (holder, co-holder ...), as the bank sends it. */
  psuStatus: string | null;
  /**
   * Who set `type`: the user in Asetukset > Tilit (no link changes it) or the app from what the bank sent. Null: stored
   * before migration 0023, so the next link or fetch tells which (`earlierType` in the bank's mapper).
   */
  typeSource: "bank" | "user" | null;
  connectionId: string | null;
  provider: string;
  externalId: string | null;
  identity: string | null;
  balanceCents: number | null;
  balanceAt: string | null;
  lastSyncedAt: string | null;
}

export interface Connection {
  id: string;
  userId: string;
  provider: string;
  institution: string;
  country: string;
  status: "active" | "expired" | "revoked";
  validUntil: string | null;
  createdAt: string;
  lastSyncedAt: string | null;
}

export interface StoredTransaction extends Transaction {
  /** Internal lookup key supplied at ingest only. No account data or export needs it. */
  bankReferenceKey?: string | null;
  /** A pending payment that keeps its id through a refresh keeps the inputs that generated it. */
  importOrigin?: { account: string | null; payment: string | null; hint: string | null; ordinal: number | null; first: string | null };
  bankOrdinal?: number;
  bankFirstId?: string;
  userId: string;
  valueDate: string | null;
  reference: string | null;
  source: string;
  /** The account's balance after the row as the bank's running balance says it (migration 0039); null from a source that keeps none. */
  balanceAfterCents?: number | null;
  raw: string | null;
}

export interface SyncRun {
  id: number;
  trigger: string;
  startedAt: string;
  finishedAt: string | null;
  status: "running" | "ok" | "partial" | "failed";
  fetched: number;
  inserted: number;
  message: string | null;
}

export type Role = "admin" | "member";

export interface User {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  mustChangePassword: boolean;
  /** The language the member reads the app in (core `LANGUAGES`). */
  language: Language;
  createdAt: string;
}

/**
 * A select column: the bank the account's connection was made with (`connections.institution`), null for an account
 * without a connection. `a` is the name or alias of the accounts table in the query.
 */
export const accountBank = (a: string) => `(SELECT c.institution FROM connections c WHERE c.id = ${a}.connection_id AND c.user_id = ${a}.user_id) AS bank`;

export function toAccount(r: Row): StoredAccount {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    connectionId: str(r.connection_id),
    provider: String(r.provider),
    externalId: str(r.external_id),
    identity: str(r.identity),
    // the name shown in settings and sync messages: the bank's without the card type it adds in brackets
    name: str(r.custom_name) ?? cardName(String(r.name)),
    bankName: String(r.name),
    // selected with accountBank(); a query without it leaves the bank unknown
    bank: str(r.bank),
    customName: str(r.custom_name),
    holder: str(r.holder),
    cardMask: str(r.card_mask),
    creditLimitCents: num(r.credit_limit_cents),
    bankTypeCode: str(r.bank_type_code),
    bankUsage: str(r.bank_usage),
    bankProduct: str(r.bank_product),
    psuStatus: str(r.psu_status),
    typeSource: r.type_source === "user" || r.type_source === "bank" ? r.type_source : null,
    iban: str(r.iban),
    currency: String(r.currency),
    type: String(r.type) as AccountType,
    balanceCents: num(r.balance_cents),
    balanceAt: str(r.balance_at),
    lastSyncedAt: str(r.last_synced_at),
  };
}

export function toConnection(r: Row): Connection {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    provider: String(r.provider),
    institution: String(r.institution),
    country: String(r.country),
    status: String(r.status) as Connection["status"],
    validUntil: str(r.valid_until),
    createdAt: String(r.created_at),
    lastSyncedAt: str(r.last_synced_at),
  };
}

export const TX_COLUMNS =
  "id, user_id, account_id, booking_date, value_date, amount_cents, currency, status, counterparty, counterparty_iban, description, reference, mcc, bank_txn_code, merchant, category, category_source, is_transfer, source, purchase_date, balance_after_cents, bank_type, paying_card, counterparty_business_id, raw";
/** For loading whole histories: everything but the bank's raw JSON, which nothing reads back. */
export const TX_COLUMNS_LIGHT = TX_COLUMNS.replace(", raw", "");

export function toTransaction(r: Row): StoredTransaction {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    accountId: String(r.account_id),
    bookingDate: String(r.booking_date),
    valueDate: str(r.value_date),
    amountCents: Number(r.amount_cents),
    currency: String(r.currency),
    status: String(r.status) as TransactionStatus,
    counterparty: str(r.counterparty),
    counterpartyIban: str(r.counterparty_iban),
    description: str(r.description),
    reference: str(r.reference),
    mcc: str(r.mcc),
    bankTxnCode: str(r.bank_txn_code),
    merchant: String(r.merchant),
    category: String(r.category),
    categorySource: String(r.category_source) as CategorySource,
    isTransfer: Number(r.is_transfer) === 1,
    source: String(r.source),
    purchaseDate: str(r.purchase_date),
    balanceAfterCents: r.balance_after_cents == null ? null : Number(r.balance_after_cents),
    bankType: str(r.bank_type),
    payingCard: str(r.paying_card),
    counterpartyBusinessId: str(r.counterparty_business_id),
    raw: str(r.raw),
  };
}

export function toSyncRun(r: Row): SyncRun {
  return {
    id: Number(r.id),
    trigger: String(r.trigger),
    startedAt: String(r.started_at),
    finishedAt: str(r.finished_at),
    status: String(r.status) as SyncRun["status"],
    fetched: Number(r.fetched),
    inserted: Number(r.inserted),
    message: str(r.message),
  };
}

export function toUser(r: Row): User {
  return {
    id: String(r.id),
    username: String(r.username),
    displayName: String(r.display_name),
    role: String(r.role) as Role,
    mustChangePassword: Number(r.must_change_password) === 1,
    // a value this build does not know (a newer version stored it) reads as the default
    language: isLanguage(r.language) ? r.language : DEFAULT_LANGUAGE,
    createdAt: String(r.created_at),
  };
}

/** A row in another currency to keep: the bank's own figure in its own currency, as `parseForeignAmount` read it. */
export interface ForeignRowInput {
  rawKey: string;
  bookingDate: string;
  amountMinor: number;
  scale: number;
  currency: string;
  text: string | null;
}
