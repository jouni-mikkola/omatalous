import { type AccountType, foreignCurrencyOf, type RawTransaction } from "@banking/core";
import { businessIdOf } from "@banking/core/register-ids";
import type { AccountDetails, BalanceReading, BankAccountFields, RefusalReason } from "../types.ts";
import type { EbAccount, EbBalance, EbPartyAccount, EbTransaction } from "./types.ts";

/**
 * "12.50", "-12.5", "12,50" → cents, read from the digits so no float error creeps in. Null when the text is
 * not a plain decimal number: a made-up amount is worse than a missing row.
 */
function amountToCents(amount: string): number | null {
  if (typeof amount !== "string" && typeof amount !== "number") return null;
  const m = /^\s*([+-])?(\d{1,13})(?:[.,](\d+))?\s*$/.exec(String(amount));
  if (!m) return null;
  const fraction = (m[3] ?? "").padEnd(3, "0");
  const cents = Number(m[2]) * 100 + Number(fraction.slice(0, 2)) + (Number(fraction[2]) >= 5 ? 1 : 0);
  return m[1] === "-" ? -cents : cents;
}

// Only keep the last zone. A history fetch usually reads every row in the same one.
let calendar: { zone: string; formatter: Intl.DateTimeFormat } | undefined;

// These fields come straight from the wire. Keep valid identifiers exactly as sent.
function identifier(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function textField(value: unknown): string {
  return typeof value === "string" ? value : "";
}

const PLAIN_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

function realDate(y: number, mo: number, d: number): boolean {
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/**
 * A bank's date as YYYY-MM-DD in the household's time zone. A plain date is the bank's own calendar day and
 * stays as it is. A time with an offset or Z is moved to the zone (22:30 UTC is the next day in Helsinki); a
 * time without an offset is already local. Anything else is not a date.
 */
function bankDate(value: string | null | undefined, timeZone = "Europe/Helsinki"): string | null {
  const s = textField(value).trim();
  if (!s) return null;
  const plain = PLAIN_DATE.exec(s);
  if (plain) return realDate(Number(plain[1]), Number(plain[2]), Number(plain[3])) ? s : null;
  const dt = DATE_TIME.exec(s);
  if (!dt) return null;
  const day = PLAIN_DATE.exec(dt[1]!)!;
  if (!realDate(Number(day[1]), Number(day[2]), Number(day[3]))) return null;
  if (!dt[3]) return dt[1]!;
  const offset = /^[+-]\d{2}$/.test(dt[3]) ? `${dt[3]}:00` : dt[3]!.replace(/^([+-]\d{2})(\d{2})$/, "$1:$2");
  const at = new Date(`${dt[1]}T${dt[2]!.length === 5 ? `${dt[2]}:00` : dt[2]}${offset.toUpperCase()}`);
  if (Number.isNaN(at.getTime())) return null;
  try {
    if (calendar?.zone !== timeZone) {
      calendar = { zone: timeZone, formatter: new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }) };
    }
    return calendar.formatter.format(at);
  } catch {
    return dt[1]!;
  }
}

/**
 * The bank's own transaction code as ISO 20022 names it, the parts joined in order: "PMNT-CCRD-POSD", or "CCRD-POSD"
 * from a bank that leaves the domain out. Banks split the parts over `code` and `sub_code` in their own ways, so both
 * are read. A code is two or three parts of four characters each: free text in these fields, a bank's own numbering
 * or a family without its sub-family is no code, and gives null.
 */
export function bankTxnCode(c: EbTransaction["bank_transaction_code"]): string | null {
  const parts = [c?.code, c?.sub_code].flatMap((x) => (typeof x === "string" ? x.toUpperCase().split(/[^\p{L}\p{N}]+/u) : [])).filter(Boolean);
  return (parts.length === 2 || parts.length === 3) && parts.every((p) => /^[A-Z0-9]{4}$/.test(p)) ? parts.join("-") : null;
}

/** Whether an IBAN's check digits hold (ISO 13616, mod 97). */
function validIban(iban: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  return BigInt(digits) % 97n === 1n;
}

/**
 * A Finnish account number as its IBAN: "123456-785" (zeros go after the seventh digit for the banks whose numbers
 * start with 4 or 5, else after the sixth) or the 14 digits, held to its Luhn check digit. Null for anything else.
 */
function finnishIban(bban: string): string | null {
  const m = /^(\d{6})-(\d{2,8})$/.exec(bban);
  const digits = m ? (/^[45]/.test(m[1]!) ? m[1]! + m[2]![0] + m[2]!.slice(1).padStart(7, "0") : m[1]! + m[2]!.padStart(8, "0")) : /^\d{14}$/.test(bban) ? bban : null;
  if (!digits) return null;
  const sum = [...digits].reverse().reduce((acc, d, i) => {
    const n = Number(d) * (i % 2 ? 2 : 1);
    return acc + (n > 9 ? n - 9 : n);
  }, 0);
  if (sum % 10) return null;
  const check = 98 - Number(BigInt(`${digits}151800`) % 97n);
  return `FI${String(check).padStart(2, "0")}${digits}`;
}

/**
 * The IBAN of the other party's account: its `iban`, else an IBAN or a Finnish account number the bank gave as another
 * identification. A bank that names the payee that way would otherwise leave the payment to an own account unknown.
 * An `iban` that fails its check digits gives null; the other identification is then not tried.
 */
function partyIban(account: EbPartyAccount | null | undefined): string | null {
  if (account?.iban) {
    const iban = textField(account.iban).replace(/\s+/g, "").toUpperCase();
    return validIban(iban) ? iban : null;
  }
  const id = textField(account?.other?.identification).trim().toUpperCase();
  if (!id) return null;
  const compact = id.replace(/\s+/g, "");
  if (validIban(compact)) return compact;
  const scheme = textField(account?.other?.scheme_name).trim().toUpperCase();
  return !scheme || scheme === "BBAN" ? finnishIban(compact) : null;
}

// The bank's own direction decides. A sign on the amount counts only when the direction is missing.
function outgoing(t: EbTransaction, signed: number | null): boolean {
  return t.credit_debit_indicator === "DBIT" ? true : t.credit_debit_indicator === "CRDT" ? false : (signed ?? 0) < 0;
}

/** Read the three dates once. A garbled booking date may still leave a readable day on the row. */
function essentials(t: EbTransaction, timeZone?: string) {
  const status = t?.status === "BOOK" ? ("booked" as const) : t?.status === "PDNG" ? ("pending" as const) : null;
  const purchased = bankDate(t?.transaction_date, timeZone);
  const valueDate = bankDate(t?.value_date, timeZone);
  const bookingDate = bankDate(t?.booking_date, timeZone) ?? purchased ?? valueDate;
  const signed = amountToCents(t?.transaction_amount?.amount);
  // An explicit but unrecognised code on a booking belongs to the separate unknown-currency list.
  // A missing field or an unreadable hold could hide an existing reservation and its note.
  const sent = t?.transaction_amount?.currency;
  const code = foreignCurrencyOf(sent);
  const currency = typeof sent === "string" && (status === "booked" || code !== "XXX") ? code : null;
  const out = !!t && outgoing(t, signed);
  return { status, bookingDate, purchased, valueDate, signed, currency, out };
}

const DESCRIPTION_MAX = 2000;
const COUNTERPARTY_MAX = 500;
const BANK_TYPE_MAX = 60;
/** How long before its booking a purchase may be dated: a day further back, or after the booking, is not kept as the purchase day. */
const PURCHASE_BEFORE_BOOKING_DAYS = 60;

const UNWANTED = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;

/**
 * Bank text as stored. Text with no control, zero-width or line-separator character and within `max` is only trimmed,
 * as before, so its signature does not move. Otherwise those characters become a space, blank runs one, cut at `max`
 * characters (whole characters, never half of one).
 */
function cleanBankText(text: string, max: number): string {
  const plain = textField(text).trim();
  if (!UNWANTED.test(plain) && plain.length <= max) return plain;
  const spaced = plain.replace(new RegExp(UNWANTED.source, "gu"), " ").replace(/\s+/g, " ").trim();
  return [...spaced].slice(0, max).join("").trim();
}

/**
 * The fields of a row that only some banks send, each null when this bank sends none or sends something unreadable:
 * the day of the purchase (`transaction_date`, kept when it is the booking day or up to 60 days before it), the bank's
 * running balance after the row (in the row's currency; a bank that leaves the currency out or writes XXX means the
 * account's), the bank's own words for the kind of row and the last four digits of the card the row names (scheme
 * CPAN, on the account's own side or, as on a cash deposit, on the other: a card number on an account's row is the card
 * used on that account). The upgrade reads the same fields from the stored payload of rows fetched before they were kept.
 */
export function bankRowFields(t: EbTransaction, timeZone?: string): Required<Pick<RawTransaction, "purchaseDate" | "balanceAfterCents" | "bankType" | "payingCard">> {
  return optionalFields(t, essentials(t, timeZone));
}

function optionalFields(t: EbTransaction, { purchased, bookingDate, currency, out }: ReturnType<typeof essentials>) {
  const before = purchased && bookingDate ? (Date.parse(bookingDate) - Date.parse(purchased)) / 86_400_000 : null;
  const balance = t.balance_after_transaction;
  const balanceCurrency = balance?.currency ?? "";
  const code = typeof balanceCurrency === "string" ? balanceCurrency.trim().toUpperCase() || "XXX" : null;
  const sameCurrency = code === "XXX" || (code !== null && code === currency);
  const sides = out ? [t.debtor_account, t.creditor_account] : [t.creditor_account, t.debtor_account];
  const card = sides.map((side) => {
    if (textField(side?.other?.scheme_name).trim().toUpperCase() !== "CPAN") return undefined;
    return /(\d{4})\s*$/.exec(textField(side?.other?.identification))?.[1];
  }).find(Boolean);
  return {
    purchaseDate: before !== null && before >= 0 && before <= PURCHASE_BEFORE_BOOKING_DAYS ? purchased : null,
    balanceAfterCents: t.status === "BOOK" && balance && sameCurrency ? amountToCents(balance.amount) : null,
    bankType: cleanBankText(t.bank_transaction_code?.description ?? "", BANK_TYPE_MAX) || null,
    payingCard: card ?? null,
  };
}

/** The scheme or issuer of an `organisation_id` that says the id is Finnish. */
const FINNISH_ID = /(?<![A-Z])(?:FI|FIN|FINLAND|FINNISH|SUOMI|Y-?TUNNUS)(?![A-Z])/i;

/**
 * The business id of the row's other party (the creditor of money out, the debtor of money in), when the bank sends one
 * in `organisation_id` and it is a business id by shape and check digit (core `businessIdOf`; an id without a dash only when
 * the scheme or issuer says Finnish). The bank's direction
 * decides, as in `mapTransaction`; the upgrade reads the same field from stored payloads.
 */
export function counterpartyBusinessId(t: EbTransaction): string | null {
  return businessId(t, outgoing(t, amountToCents(t.transaction_amount?.amount)));
}

function businessId(t: EbTransaction, out: boolean): string | null {
  const id = (out ? t.creditor : t.debtor)?.organisation_id;
  if (typeof id === "string") return businessIdOf(id);
  return businessIdOf(textField(id?.identification), FINNISH_ID.test(`${textField(id?.issuer)} ${textField(id?.scheme_name)}`));
}

/** Older readers joined a single string one character at a time. Preserve that text for the row id alone. */
function previousMessage(info: string, note: string | null | undefined): string {
  const joined = [...info, note].filter((x): x is string => typeof x === "string" && !!x.trim()).join(" ");
  return cleanBankText(joined, DESCRIPTION_MAX);
}

export function mapTransaction(t: EbTransaction, timeZone?: string, refuse?: (why: RefusalReason | "currency") => void): RawTransaction | null {
  const fields = essentials(t, timeZone);
  const { status, bookingDate, signed, currency, valueDate, out } = fields;
  if (!status || !bookingDate || signed === null || !currency) {
    refuse?.(!status ? "status" : !currency ? "currency" : signed === null ? "amount" : "date");
    return null;
  }
  const cents = Math.abs(signed);
  const party = out ? t.creditor : t.debtor;
  const partyAccount = out ? t.creditor_account : t.debtor_account;
  const info: unknown = t.remittance_information;
  const description = [...(Array.isArray(info) ? info : [info]), t.note]
    .filter((x): x is string => typeof x === "string" && !!x.trim())
    .join(" ");
  const mcc = typeof t.merchant_category_code === "number" ? String(t.merchant_category_code) : textField(t.merchant_category_code).trim();
  const cleanDescription = cleanBankText(description, DESCRIPTION_MAX);
  const fallback = textField(t.bank_transaction_code?.description);
  const message = cleanDescription || cleanBankText(fallback, DESCRIPTION_MAX) || null;
  const alternate = Array.isArray(info) && info.length === 1 && typeof info[0] === "string" ? previousMessage(info[0], t.note) : null;
  const previous = (typeof info === "string" ? previousMessage(info, t.note) : cleanDescription) || fallback || null;
  return {
    externalId: identifier(t.entry_reference) ?? identifier(t.transaction_id),
    bookingDate,
    valueDate,
    amountCents: out ? -cents : cents,
    currency,
    status,
    counterparty: cleanBankText(party?.name ?? "", COUNTERPARTY_MAX) || null,
    counterpartyIban: partyIban(partyAccount),
    description: message,
    ...(previous && previous !== message ? { identityDescription: previous } : {}),
    ...(alternate && alternate !== message ? { alternateDescription: alternate } : {}),
    reference: typeof t.reference_number === "string" ? t.reference_number : null,
    mcc: /^\d{4}$/.test(mcc) ? mcc : null,
    bankTxnCode: bankTxnCode(t.bank_transaction_code),
    ...optionalFields(t, fields),
    counterpartyBusinessId: businessId(t, out),
    raw: t,
  };
}

/** What a bank calls a savings account: Säästötili, Pikasäästö, ASP-tili, Tuottotili, Sijoitustili. */
const SAVINGS_PRODUCT = /säästö|saasto|savings|\basp\b|tuotto|sijoitus/i;

export function accountType(a: EbAccount): AccountType {
  const code = bankCode(a.cash_account_type);
  // the bank's own type code wins: a current account's product text can mention a card
  // ("tili ja kortti"), and calling it a card account would turn its income into transfers
  if (code === "LOAN") return "loan";
  // cards are identified by a masked card number (scheme CPAN) instead of an IBAN
  if (code === "CARD" || a.account_id?.other?.scheme_name === "CPAN") return "credit_card";
  if (code === "SVGS") return "savings";
  // the product and the description only, never `name`: that is the holder, and "Sloane" holds "loan", "Ricardo" "card"
  const text = `${a.product ?? ""} ${a.details ?? ""}`;
  if (code === "CACC" || code === "TRAN") {
    // Nordea sends CACC for every account, so a savings product says what the code does not
    return SAVINGS_PRODUCT.test(text) ? "savings" : "checking";
  }
  // "Asuntolainatili": before the card words, a loan account name may also contain "luotto"
  if (/laina|loan|mortgage|asuntoluotto/i.test(text)) return "loan";
  if (/luotto|credit|kortti|card/i.test(text)) return "credit_card";
  if (SAVINGS_PRODUCT.test(text)) return "savings";
  // with no code and no word for it, an account with an IBAN is one money goes in and out of: a loan or a card needs evidence
  return a.account_id?.iban ? "checking" : "other";
}

/**
 * The type 0.64.0 worked out, kept for the upgrade only: an account stored before migration 0023 whose type differs from
 * what this gives for the same answer had its type set by hand in Asetukset > Tilit, and no link or fetch may undo that.
 */
export function earlierType(a: EbAccount): AccountType {
  if (a.cash_account_type === "LOAN") return "loan";
  if (a.cash_account_type === "CARD" || a.account_id?.other?.scheme_name === "CPAN") return "credit_card";
  if (a.cash_account_type === "SVGS") return "savings";
  if (a.cash_account_type === "CACC" || a.cash_account_type === "TRAN") return SAVINGS_PRODUCT.test(`${a.product ?? ""} ${a.details ?? ""}`) ? "savings" : "checking";
  const text = `${a.name ?? ""} ${a.product ?? ""} ${a.details ?? ""}`;
  if (/laina|loan|mortgage|asuntoluotto/i.test(text)) return "loan";
  if (/luotto|credit|kortti|card/i.test(text)) return "credit_card";
  if (/säästö|saasto|savings/i.test(text)) return "savings";
  return "other";
}

/** A code as the bank sent it, upper case, or "" when it sent none or something that is no code. */
function bankCode(v: string | null | undefined): string {
  const code = (v ?? "").trim().toUpperCase();
  return /^[A-Z]{1,8}$/.test(code) ? code : "";
}

/** A free text of the bank's, trimmed and cut, or null. */
function bankText(v: string | null | undefined, max: number): string | null {
  return accountText(v, max) || null;
}

/** Account text: as before (trimmed, cut) when it has no control, zero-width or line-separator character, else cleaned as a row's. */
function accountText(v: string | null | undefined, max: number): string {
  const plain = (v ?? "").trim();
  return UNWANTED.test(plain) ? cleanBankText(plain, max) : plain.slice(0, max);
}

/** What the bank says the account is, kept as sent so a wrong guess of the type can be seen (migration 0023). */
export function bankAccountFields(a: EbAccount): BankAccountFields {
  return { bankTypeCode: bankCode(a.cash_account_type), bankUsage: bankText(a.usage, 8)?.toUpperCase() ?? null, bankProduct: bankText(a.product, 120), psuStatus: bankText(a.psu_status, 40) };
}

/**
 * Who holds the account. The bank's `name` is the holder ("A;B" for two), not a name for the account, so it is kept
 * as a line of its own ("A, B").
 */
export function accountHolder(a: EbAccount): string | null {
  const names = (a.name ?? "")
    .split(";")
    .map((n) => accountText(n, Infinity))
    .filter(Boolean);
  return names.length ? accountText(names.join(", "), 120) : null;
}

/** The bank's product name when it gives one, else what it gave before product names were read: the holder, then the description. */
function nameOf(a: EbAccount): string | null {
  return accountText(a.product, 120) || accountHolder(a) || accountText(a.details, 120) || a.account_id?.iban?.slice(0, 120) || null;
}

export function accountName(a: EbAccount): string {
  return nameOf(a) ?? "Tili";
}

/** A card's last four digits. Whatever else the bank sends of the number is not stored. */
export function cardMask(a: EbAccount): string | null {
  const ids = [a.account_id?.other, ...(a.all_account_ids ?? [])];
  const card = ids.find((id) => id?.scheme_name === "CPAN" && id.identification);
  const last4 = card?.identification?.replace(/\D/g, "").slice(-4) ?? "";
  return last4.length === 4 ? `•••• ${last4}` : null;
}

/** The credit limit in cents, when the bank gives a positive one in euros. */
export function creditLimitCents(a: EbAccount): number | null {
  const limit = a.credit_limit;
  if (!limit || (limit.currency && limit.currency.trim().toUpperCase() !== "EUR")) return null;
  const cents = amountToCents(limit.amount);
  return cents !== null && cents > 0 ? cents : null;
}

/**
 * What an account resource says about the account itself: the name, the holder, a card's number, a limit and its type.
 * The type is null when the answer says nothing of what kind the account is (no code, product, description, IBAN or
 * card number): a guess from nothing must not replace the type the link worked out.
 */
export function accountDetails(a: EbAccount): AccountDetails {
  const fields = bankAccountFields(a);
  const evidence = fields.bankTypeCode || fields.bankProduct || a.details?.trim() || a.account_id?.iban || cardMask(a);
  return { name: nameOf(a), holder: accountHolder(a), cardMask: cardMask(a), creditLimitCents: creditLimitCents(a), type: evidence ? accountType(a) : null, earlierType: earlierType(a), ...fields };
}

/**
 * A balance with what says what it is: its code as sent, the day the bank says it stands for (null when it sends none or
 * something that is no date) and its currency in upper case. Null when the amount is no number.
 */
export function balanceReading(b: EbBalance): BalanceReading | null {
  const cents = amountToCents(b.balance_amount.amount);
  if (cents === null) return null;
  return {
    cents,
    type: b.balance_type?.trim() || null,
    referenceDay: bankDate(b.reference_date),
    currency: b.balance_amount.currency?.trim().toUpperCase() || null,
  };
}

/** Prefers booked/closing balance types, falls back to whatever the bank gives. */
export function pickBalance(balances: EbBalance[]): EbBalance | null {
  const order = ["CLBD", "ITBD", "XPCD", "CLAV", "ITAV", "OPBD"];
  const readable = balances.filter((b) => balanceReading(b) !== null);
  return readable.sort((a, b) => rank(a.balance_type) - rank(b.balance_type))[0] ?? null;
  function rank(t: string | undefined) {
    const i = order.indexOf(t?.trim().toUpperCase() ?? "");
    return i === -1 ? order.length : i;
  }
}
