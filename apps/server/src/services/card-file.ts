/**
 * The rows of a card statement file, which the browser read (ADR 0025). The request holds rows and no file: a day, a sum and a
 * text each, and the card's name or one of the household's statement cards. The rows go in through `ingestTransactions` like
 * any fetch, so the same statement sent twice stores each row once.
 */
import { CARD_FILE_MAX_CENTS, CARD_FILE_MAX_ROWS, fold, isRealDay, mentionsAccount, normalizeMerchant, STATEMENT_TEXT_MAX, UNKNOWN_MERCHANT, type RawTransaction } from "@banking/core";
import { bankFile } from "../connectors/bank-file/index.ts";
import { cardFile } from "../connectors/card-file/index.ts";
import type { Connector } from "../connectors/types.ts";
import { UserError } from "../platform/errors.ts";
import { stableId } from "../platform/ids.ts";
import { strictObject } from "../platform/validate.ts";
import type { Services } from "./context.ts";
import { reprocess } from "./enrich.ts";
import { startLookup } from "./industry.ts";
import { type IngestResult, ingestTransactions } from "./ingest.ts";

const MAX_NAME = 80;

interface CardFileInput {
  accountId: string | null;
  name: string | null;
  last4: string | null;
  rows: { day: string; cents: number; text: string; message: string | null }[];
}

/** The request body, shaped. Anything else is refused. */
export function parseCardFile(body: unknown): CardFileInput {
  const { accountId, name, last4, rows } = strictObject(body, ["accountId", "name", "last4", "rows"] as const);
  const text = (v: unknown, max: number): string | null => {
    if (v === undefined || v === null) return null;
    if (typeof v !== "string" || Array.from(v).length > max) throw UserError.of("check.field_bad");
    return v.trim() || null;
  };
  if (last4 !== undefined && last4 !== null && !(typeof last4 === "string" && /^\d{4}$/.test(last4))) throw UserError.of("check.field_bad");
  if (!Array.isArray(rows) || !rows.length) throw UserError.of("card_file.bad_rows");
  if (rows.length > CARD_FILE_MAX_ROWS) throw UserError.of("card_file.too_many", { max: CARD_FILE_MAX_ROWS });
  const out = rows.map((r: unknown) => {
    const { day, cents, text: t, message } = strictObject(r, ["day", "cents", "text", "message"] as const);
    if (typeof day !== "string" || !isRealDay(day) || typeof cents !== "number" || !Number.isSafeInteger(cents) || cents === 0 || Math.abs(cents) > CARD_FILE_MAX_CENTS || typeof t !== "string") throw UserError.of("card_file.bad_rows");
    const clean = t.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").trim();
    if (!clean || Array.from(clean).length > STATEMENT_TEXT_MAX) throw UserError.of("card_file.bad_rows");
    // the payment message of a bank's row: optional, cleaned like the text, never longer than it may be
    if (message !== undefined && message !== null && typeof message !== "string") throw UserError.of("card_file.bad_rows");
    const note = (message ?? "").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "").trim();
    if (Array.from(note).length > STATEMENT_TEXT_MAX) throw UserError.of("card_file.bad_rows");
    // an account number never rides along in a message, whatever the browser filtered
    return { day, cents, text: clean, message: note && !mentionsAccount(note) ? note : null };
  });
  return { accountId: text(accountId, 200), name: text(name, MAX_NAME), last4: (last4 as string | null | undefined) ?? null, rows: out };
}

export interface CardFileResult extends IngestResult {
  accountId: string;
}

/** What a statement file's rows belong to: a card of the card statements, or an account of a bank's CSV export. */
interface StatementKind {
  source: Connector;
  type: "credit_card" | "checking";
  fallbackName: string;
}

const CARD: StatementKind = { source: cardFile, type: "credit_card", fallbackName: "Kortti" };
const ACCOUNT: StatementKind = { source: bankFile, type: "checking", fallbackName: "Tili" };

export const saveCardFile = (s: Services, userId: string, input: CardFileInput) => saveStatementRows(s, userId, input, CARD);
export const saveBankFile = (s: Services, userId: string, input: CardFileInput) => saveStatementRows(s, userId, input, ACCOUNT);

/**
 * A file whose rows mostly sit on one bank-connected account is that account's file: saving it to a new account would count every payment twice.
 * A card statement is held against the connected cards only, since a checking account holds the card's bill and not its purchases.
 * Returns the rows (by index) that a connected account holds already, which a card statement leaves out. The card the
 * statement is saved to (`target`) refuses nothing: the rows it holds are left out and the older ones fill its past.
 */
async function refuseIfConnected(repo: ReturnType<Services["finance"]>, rows: CardFileInput["rows"], kind: StatementKind, target: string | null = null): Promise<Set<number>> {
  const covered = new Set<number>();
  if (rows.length < 3) return covered;
  const days = rows.map((r) => r.day).sort();
  const connected = (await repo.listAccounts()).filter((a) => a.provider === "enablebanking" && (kind === ACCOUNT || a.type === "credit_card"));
  const stored = await Promise.all(connected.map((a) => repo.transactionKeys(a.id, days[0]!, days[days.length - 1]!)));
  // the merchants agree on their first word, or one of them says nothing
  const agree = (a: string, b: string) => {
    if (a === UNKNOWN_MERCHANT || b === UNKNOWN_MERCHANT) return true;
    if (fold(a).trim() === fold(b).trim()) return true;
    const fa = fold(a).trim().split(/\s+/)[0] ?? "";
    return fa.length >= 3 && fa === (fold(b).trim().split(/\s+/)[0] ?? "");
  };
  for (const [i, account] of connected.entries()) {
    const held = [...stored[i]!];
    let same = 0;
    for (const [n, r] of rows.entries()) {
      const merchant = normalizeMerchant(r.text, null);
      const at = held.findIndex((t) => t.bookingDate === r.day && t.amountCents === r.cents && agree(t.merchant, merchant));
      if (at >= 0) {
        held.splice(at, 1);
        covered.add(n);
        same++;
      }
    }
    if (account.id !== target && same >= 3 && same * 2 >= rows.length) throw UserError.of(kind === CARD ? "card_file.on_card" : "card_file.on_account", { account: account.name });
  }
  return covered;
}

/** Stores the rows on a statement account of the user's: the one named, else the one the name gives (made on first use). */
async function saveStatementRows(s: Services, userId: string, input: CardFileInput, kind: StatementKind): Promise<CardFileResult> {
  const repo = s.finance(userId);
  if (input.rows.some((r) => r.day > s.today())) throw UserError.of("card_file.future");
  // a card statement is held against the connected cards on every save: one that is mostly theirs is refused, and the rows of a statement that reaches past the fetched ones, which they hold already, are left out
  const covered = kind === CARD ? await refuseIfConnected(repo, input.rows, kind, input.accountId) : new Set<number>();
  let accountId = input.accountId;
  let accountChanged = false;
  let connected = false;
  if (accountId) {
    // a card made here takes rows; so does the user's own connected account of the file's kind: a checking account takes a bank's file and a
    // card its statement, which holds the purchases from before the bank's rows begin (the sync skips what the file holds)
    const account = await repo.getAccount(accountId);
    const filled = account?.provider === kind.source.id || (account?.provider === "enablebanking" && account.type === kind.type);
    if (!account || !filled) throw UserError.of("card_file.bad_account");
    connected = account.provider !== kind.source.id;
  } else {
    const name = input.name ?? (input.last4 ? `${kind.fallbackName} ${input.last4}` : kind.fallbackName);
    const identity = stableId(`${userId}|${kind.source.id}|${name}|${input.last4 ?? ""}`);
    accountId = `${kind.source.id}-${identity}`;
    if (!(await repo.getAccount(accountId))) {
      if (kind === ACCOUNT) await refuseIfConnected(repo, input.rows, kind);
      accountChanged = true;
      await repo.upsertAccount({ id: accountId, connectionId: null, provider: kind.source.id, externalId: null, identity, name, cardMask: input.last4 ? `**** ${input.last4}` : null, iban: null, currency: "EUR", type: kind.type });
    }
  }
  const raws: RawTransaction[] = input.rows.filter((_, n) => !covered.has(n)).map((r) => ({
    // on a bank's account a row without a name of its own would take the id the bank's same row has, and replace it: the name keeps the file's row apart
    externalId: connected ? `file|${r.day}|${r.cents}|${r.text}` : null,
    bookingDate: r.day,
    valueDate: null,
    amountCents: r.cents,
    currency: "EUR",
    status: "booked",
    counterparty: r.text,
    counterpartyIban: null,
    description: r.message,
    reference: null,
    mcc: null,
  }));
  const stored = await ingestTransactions(repo, accountId, raws, kind.source.id);
  // a row the connected card holds is read and skipped, as one another source stored is
  const result = { ...stored, fetched: stored.fetched + covered.size, skipped: stored.skipped + covered.size };
  // the same file again changes nothing: no processing, and nobody's cached analysis is dropped
  if (result.changed || accountChanged) await reprocess(repo, s.settings);
  if (result.inserted) startLookup(s);
  return { accountId, ...result };
}
