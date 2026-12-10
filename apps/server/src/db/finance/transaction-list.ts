/**
 * What the transactions page and the export read: the filter, its two sides (own rows and shared accounts) and
 * the pages. Every side starts with a user_id condition, so a filter can never reach another member's rows.
 * The rows are the bank's, whole, in every view; the sums above the list are sums of the viewer's parts, and they and
 * the category filter count a row as the view does (`toldSql`): a payment that arrived short adds its fee.
 */
import { CATEGORIES, fold, MAX_LIST_ROWS } from "@banking/core";
import { type Row, type StoredTransaction, TX_COLUMNS_LIGHT, toTransaction } from "../rows.ts";
import type { SqlValue } from "../types.ts";
import type { FinanceContext } from "./context.ts";
import { notLeftSql, type OwnRows, toldSql } from "./part-sql.ts";

const INCOME_CATEGORIES = CATEGORIES.filter((c) => c.kind === "income").map((c) => c.id);

/** How many matching rows one booking day has. */
export interface DayCount {
  date: string;
  count: number;
}

export interface TransactionFilter {
  from?: string;
  to?: string;
  accountId?: string;
  category?: string;
  /** Only the rows of the categories of this kind: the income categories. */
  kind?: "income";
  merchant?: string;
  /** Only the rows this card paid: the last four digits of its number, as the bank sent them on the row. */
  card?: string;
  /** Leave out the rows the view counts as a transfer between own accounts. */
  hideTransfers?: boolean;
  q?: string;
  limit?: number;
  offset?: number;
  /** The own view: the viewer's accounts it leaves out, the parts the sums are cut by, and the rows it counts otherwise than they are stored. */
  own?: OwnRows;
}

/** A LIKE pattern for text anywhere in a value; `%`, `_` and `\` typed by the user are literal. */
const containsPattern = (text: string) => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

/**
 * A search that reads as a euro amount ("142,30", "-142.30", "1 250 €", "142"): the amounts it matches, in cents.
 * Cents typed match exactly; whole euros match every amount of that euro (142 finds 142,30). A sign picks money out
 * or in, none matches both. Null for any other text.
 */
function amountQuery(q: string): { sign: -1 | 0 | 1; min: number; max: number } | null {
  const m = /^([+\-−])?\s*(\d{1,3}(?:[  ]\d{3})+|\d+)(?:[.,](\d{1,2}))?\s*(?:€|eur)?$/i.exec(q.trim());
  if (!m) return null;
  const euros = Number(m[2]!.replace(/\D/g, ""));
  if (!Number.isSafeInteger(euros * 100 + 99)) return null;
  const sign = !m[1] ? 0 : m[1] === "+" ? 1 : -1;
  if (m[3] === undefined) return { sign, min: euros * 100, max: euros * 100 + 99 };
  const cents = euros * 100 + Number(m[3].padEnd(2, "0"));
  return { sign, min: cents, max: cents };
}

export class TransactionListRepo {
  constructor(private readonly ctx: FinanceContext) {}

  /**
   * The WHERE parts of a transaction filter for one side of the view: the user's own rows, or (household view)
   * the shared accounts' rows. The two sides never overlap, because a shared account belongs to another user.
   * Reading them apart lets each side use its own index and stop at the limit; one OR over both sorted every row.
   */
  private filterSide(f: TransactionFilter, side: { own: true } | { shared: readonly string[] }): { where: string[]; params: SqlValue[] } {
    const where: string[] = [];
    const params: SqlValue[] = [];
    const add = (condition: string, ...values: SqlValue[]) => {
      where.push(condition);
      params.push(...values);
    };
    if ("own" in side) {
      const kept = notLeftSql(f.own);
      add(`user_id = ?${kept.sql}`, this.ctx.userId, ...kept.params);
    } else add(`user_id != ? AND account_id IN (${side.shared.map(() => "?").join(",")})`, this.ctx.userId, ...side.shared);
    if (f.from) add("booking_date >= ?", f.from);
    if (f.to) add("booking_date <= ?", f.to);
    if (f.accountId) add("account_id = ?", f.accountId);
    const category = toldSql(f.own).category;
    // a row split between categories (ADR 0032) matches by the categories of its parts, not by its own; parts are the user's own
    if (f.category) {
      const split = "SELECT transaction_id FROM transaction_parts WHERE user_id = ?";
      add(`((${category.sql} = ? AND id NOT IN (${split})) OR id IN (${split} AND category = ?))`, ...category.params, f.category, this.ctx.userId, this.ctx.userId, f.category);
    }
    if (f.kind) add(`${category.sql} IN (${INCOME_CATEGORIES.map(() => "?").join(",")})`, ...category.params, ...INCOME_CATEGORIES);
    if (f.merchant) add("merchant = ?", f.merchant);
    if (f.card) add("paying_card = ?", f.card);
    if (f.hideTransfers) {
      const moved = toldSql(f.own).moved;
      add(`${moved.sql} = 0`, ...moved.params);
    }
    const q = f.q ? fold(f.q.trim()) : "";
    const amount = f.q ? amountQuery(f.q) : null;
    // the bank's text, or the user's own note on the row
    const textMatch = "(search_text LIKE ? ESCAPE '\\' OR id IN (SELECT transaction_id FROM transaction_notes WHERE user_id = ? AND search_text LIKE ? ESCAPE '\\'))";
    if (amount) {
      const column = amount.sign === 0 ? "ABS(amount_cents)" : "amount_cents";
      const [min, max] = amount.sign < 0 ? [-amount.max, -amount.min] : [amount.min, amount.max];
      add(`(${textMatch} OR ${column} BETWEEN ? AND ?)`, containsPattern(q), this.ctx.userId, containsPattern(q), min, max);
    } else if (q) add(textMatch, containsPattern(q), this.ctx.userId, containsPattern(q));
    return { where, params };
  }

  filterSides(f: TransactionFilter, accountIds?: readonly string[]) {
    // household view: own rows plus explicitly shared accounts (resolved by HouseholdRepo)
    const sides = [this.filterSide(f, { own: true })];
    if (accountIds?.length) sides.push(this.filterSide(f, { shared: accountIds }));
    return sides;
  }

  /** `limit` rows of the sides, newest first (date, then id), starting after `offset` rows or after the keyset row. */
  private async pageRows(sides: { where: string[]; params: SqlValue[] }[], limit: number, offset: number, after?: { date: string; id: string }): Promise<StoredTransaction[]> {
    const keyset = after ? " AND booking_date <= ? AND (booking_date < ? OR id > ?)" : "";
    const keysetParams = after ? [after.date, after.date, after.id] : [];
    const select = (side: { where: string[] }) => `SELECT ${TX_COLUMNS_LIGHT} FROM transactions WHERE ${side.where.join(" AND ")}${keyset} ORDER BY booking_date DESC, id LIMIT ?`;
    if (sides.length === 1) {
      const side = sides[0]!;
      return (await this.ctx.db.all<Row>(`${select(side)} OFFSET ?`, [...side.params, ...keysetParams, limit, offset])).map(toTransaction);
    }
    // each side is cut at offset + limit rows before the merge
    const params = sides.flatMap((side) => [...side.params, ...keysetParams, limit + offset]);
    const rows = await this.ctx.db.all<Row>(
      `SELECT * FROM (${sides.map((side) => `SELECT * FROM (${select(side)})`).join(" UNION ALL ")}) ORDER BY booking_date DESC, id LIMIT ? OFFSET ?`,
      [...params, limit, offset],
    );
    return rows.map(toTransaction);
  }

  async listTransactions(f: TransactionFilter, accountIds?: readonly string[]): Promise<{ total: number; hidden: number; ids: string[]; days: DayCount[]; items: StoredTransaction[] }> {
    const sides = this.filterSides(f, accountIds);
    // No sum is added up here: `ids` names every matching row, and the service adds up their flows as the front page
    // does (`totalsOf`), so a refund, a loan account's row, a move to savings and a fee count as there. The days say only
    // how many rows each has, so a day the page limit cuts still says it. One read of each side gives all three, so the
    // filter, a text search above all, runs over the rows once. With hidden transfers that read is of the rows before
    // the hiding, each with the view's transfer mark, and the hiding is done here.
    const moved = toldSql(f.own).moved;
    const ids: string[] = [];
    const byDay = new Map<string, DayCount>();
    let total = 0;
    let hidden = 0;
    for (const side of this.filterSides({ ...f, hideTransfers: false }, accountIds)) {
      const matching = f.hideTransfers
        ? await this.ctx.db.all<{ id: string; d: string; moved: number }>(`SELECT id, booking_date AS d, ${moved.sql} != 0 AS moved FROM transactions WHERE ${side.where.join(" AND ")}`, [...moved.params, ...side.params])
        : (await this.ctx.db.all<{ id: string; d: string }>(`SELECT id, booking_date AS d FROM transactions WHERE ${side.where.join(" AND ")}`, side.params)).map((r) => ({ ...r, moved: 0 }));
      for (const r of matching) {
        // the sums add up every row the filter names, hidden transfers too, so showing them changes no figure
        ids.push(r.id);
        if (r.moved) {
          hidden += 1;
          continue;
        }
        total += 1;
        const day = byDay.get(r.d) ?? { date: r.d, count: 0 };
        day.count += 1;
        byDay.set(r.d, day);
      }
    }
    const items = await this.pageRows(sides, Math.min(Math.max(f.limit ?? 100, 1), MAX_LIST_ROWS), Math.max(f.offset ?? 0, 0));
    const days = [...byDay.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
    return { total, hidden, ids, days, items };
  }

  /**
   * The cards that paid from the user's accounts given: per account and card, how many rows carry it and the first and
   * last day it paid. Only a bank that names the card on a row has any.
   */
  async payingCards(accountIds: readonly string[]): Promise<{ accountId: string; card: string; rows: number; firstDay: string; lastDay: string }[]> {
    if (!accountIds.length) return [];
    const rows = await this.ctx.db.all<Record<string, unknown>>(
      `SELECT account_id, paying_card, COUNT(*) AS n, MIN(booking_date) AS first_day, MAX(booking_date) AS last_day FROM transactions
       WHERE user_id = ? AND account_id IN (${accountIds.map(() => "?").join(",")}) AND paying_card IS NOT NULL
       GROUP BY account_id, paying_card ORDER BY account_id, last_day DESC, paying_card`,
      [this.ctx.userId, ...accountIds],
    );
    return rows.map((r) => ({ accountId: String(r.account_id), card: String(r.paying_card), rows: Number(r.n), firstDay: String(r.first_day), lastDay: String(r.last_day) }));
  }

  /**
   * One page of the same rows in the same order for the export: no count, and the next page starts after the
   * last row of this one (`after`), so a long history costs the same at its end as at its start.
   */
  async exportPage(f: TransactionFilter, accountIds: readonly string[] | undefined, limit: number, after?: { date: string; id: string }): Promise<StoredTransaction[]> {
    return this.pageRows(this.filterSides(f, accountIds), limit, 0, after);
  }
}
