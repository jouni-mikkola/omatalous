/**
 * The household's own accounts that are not connected, seen only as the other end of its transfers: money that goes
 * again and again to, or comes from, one account in the user's own name, or a service that holds own money outside
 * the bank (a wallet topped up from a card).
 *
 * Decision: which account to connect next, so what is bought from it stops being invisible.
 *
 * Two shapes tell such an account, and neither reads a name of this household:
 * - a row whose other party is the user's own name (the name the bank gives as the holder of the accounts in view)
 *   and that has no row on another account in view to pair with (`transferAllocations`), whether it was filed as a
 *   transfer or as money saved. Rows to one account number are one account; rows whose bank gave no account number
 *   are one account together, since nothing tells them apart;
 * - a row to or from an own-money service (`isOwnMoneyService`) when no account in view is with that service.
 * Three rows make it a habit worth a line; one transfer to an account of one's own is not.
 */
import { holdersOf, isUserName } from "../categorize-people.ts";
import { fold } from "../merchant.ts";
import { transferAllocations } from "../pairing.ts";
import { OWN_ELSEWHERE_MIN_ROWS } from "../thresholds.ts";
import type { IsoDate } from "../types.ts";
import { isOwnMoneyService } from "../wording-moves.ts";
import type { AnalysisContext, AnalysisTx } from "./context.ts";

export interface OwnAccountElsewhere {
  /** Stable while the rows stand: the account number, the service, or the one group of rows with no account number. */
  key: string;
  kind: "account" | "service";
  /** The service's name; null for an account in the user's own name. */
  name: string | null;
  /** The last four characters of the account number, when the bank gave one. */
  digits: string | null;
  rows: number;
  /** Sent there and received from there, both positive. */
  outCents: number;
  inCents: number;
  firstDay: IsoDate;
  lastDay: IsoDate;
}

const plain = (iban: string) => iban.replace(/\s/g, "").toUpperCase();

/** `alsoConnected`: the account numbers of connected accounts that are not in the view (those another member shares with the viewer). */
export function ownAccountsElsewhere(ctx: Pick<AnalysisContext, "txs" | "accounts">, alsoConnected: readonly string[] = []): OwnAccountElsewhere[] {
  const holders = holdersOf(ctx.accounts);
  const connected = new Set([...ctx.accounts.flatMap((a) => (a.iban ? [a.iban] : [])), ...alsoConnected].map(plain));
  // the legs that pair inside the view, found again among the rows filed as transfers (as the balance line does)
  const moved = ctx.txs.filter((t) => t.isTransfer && t.status === "booked").map((t) => (t.categorySource === "transfer" ? { ...t, categorySource: "default" as const } : t));
  const paired = new Set(transferAllocations(moved, ctx.accounts).allocations.keys());
  const accountWords = ctx.accounts.map((a) => fold(`${a.name} ${a.bankName ?? ""} ${a.bank ?? ""}`));
  const found = new Map<string, OwnAccountElsewhere>();
  const add = (t: AnalysisTx, key: string, kind: OwnAccountElsewhere["kind"], name: string | null, digits: string | null) => {
    const at = found.get(key) ?? { key, kind, name, digits, rows: 0, outCents: 0, inCents: 0, firstDay: t.bookingDate, lastDay: t.bookingDate };
    at.rows += 1;
    if (t.amountCents < 0) at.outCents -= t.amountCents;
    else at.inCents += t.amountCents;
    if (t.bookingDate < at.firstDay) at.firstDay = t.bookingDate;
    if (t.bookingDate > at.lastDay) at.lastDay = t.bookingDate;
    found.set(key, at);
  };
  for (const t of ctx.txs) {
    if (t.status !== "booked" || t.amountCents === 0) continue;
    if (isOwnMoneyService(t.merchant)) {
      const service = fold(t.merchant);
      if (!accountWords.some((words) => words.includes(service))) add(t, `service:${service}`, "service", t.merchant, null);
      continue;
    }
    // a row that paired with another account in view is a transfer between connected accounts
    if (paired.has(t.id) || !isUserName(t.counterparty ?? "", holders)) continue;
    const iban = t.counterpartyIban ? plain(t.counterpartyIban) : null;
    if (iban && connected.has(iban)) continue;
    add(t, iban ? `account:${iban}` : "account:", "account", null, iban ? iban.slice(-4) : null);
  }
  return [...found.values()].filter((a) => a.rows >= OWN_ELSEWHERE_MIN_ROWS).sort((a, b) => (a.lastDay < b.lastDay ? 1 : a.lastDay > b.lastDay ? -1 : a.key < b.key ? -1 : 1));
}
