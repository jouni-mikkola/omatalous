/**
 * What a pool's settlement months are worked out from (`engineOf`), the months it freezes (`closeAll`, `freezeAside`) and
 * the stored agreement rows as core reads them (`agreementOf`). The engine is kept per pool until the data of the household,
 * the settled trace or the day moves, so a request that asks again reads the answer of a month it has worked out already.
 */
import { type AgreementRow, addMonths, type ClosedMonth, fromDayNumber, type Incomes, isEarnedIncome, type Owner, type Settlement, settlement, type Trace } from "@banking/core";
import type { StoredAgreement } from "../db/agreement-repo.ts";
import type { Services } from "./context.ts";
import { pendingOf, plainValue } from "./agreement-pending.ts";
import { type SettledTrace, settledTrace } from "./money-trace.ts";
import { localDayOf, usesSaidOn } from "./settlement-inputs.ts";

export const KINDS = ["equal", "share", "income", "fixed"] as const;
export type Kind = (typeof KINDS)[number];
/** The key a card bill gets when the bank's category says it is one but no connected card holds its leg: nobody's, so core cannot say whose it is. */
const UNCONNECTED_CARD = "card:?";

/** A stored row as core reads it; a row of a kind nobody knows or a value that is no object is no agreement. */
export function agreementOf(row: StoredAgreement, setOn?: string): AgreementRow | null {
  if (!(KINDS as readonly string[]).includes(row.kind)) return null;
  let value: unknown;
  try {
    value = JSON.parse(row.value);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  // who has put a row that shows the income ratio is for the page to read, not for the sums
  return { accountKey: row.accountKey, validFrom: row.validFrom, kind: row.kind as Kind, value: plainValue(row.kind, value as Record<string, unknown>), ...(setOn ? { setOn } : {}) };
}

/** Earned income by user and month, from the rows of each user's own accounts. */
async function incomesOf(s: Services, owners: readonly Owner[]): Promise<Incomes> {
  const incomes = new Map<Owner, Map<string, number>>();
  for (const owner of owners) {
    if (!owner.startsWith("u:") || owner === "u:") continue;
    const months = new Map<string, number>();
    for (const t of (await s.analysis.get(s, owner.slice(2), "own")).ctx.txs) {
      if (isEarnedIncome(t)) months.set(t.bookingDate.slice(0, 7), (months.get(t.bookingDate.slice(0, 7)) ?? 0) + t.flows.income);
    }
    incomes.set(owner, months);
  }
  return incomes;
}

/** What a pool's months are worked out from: the settlement of one month given the months closed before it, and the month the pool's first booked row is in. `worked` keeps the answer of each month asked, while the engine stands. */
async function buildEngine(s: Services, key: string, t: SettledTrace, stored: readonly StoredAgreement[], saidOn: ReadonlyMap<string, string>) {
  // a row that waits for a partner is not in force: the earlier row holds; a row in force was said when it was set or its last partner put it
  const agreements = stored.filter((r) => !pendingOf(r)).flatMap((r) => agreementOf(r, localDayOf(s, r.setAt)) ?? []);
  // a card bill the bank's category names whose card is not connected: a key no card holds, so core cannot say whose it is
  const trace: Trace = { ...t.raw, rows: t.raw.rows.map((r) => (r.cardKey === undefined && r.cents < 0 && t.cardBills.has(r.key) ? { ...r, cardKey: UNCONNECTED_CARD } : r)) };
  const incomes = agreements.some((a) => JSON.stringify(a).includes('"income"')) ? await incomesOf(s, t.users.map((u) => u.owner)) : new Map();
  const compute = (m: string, closed: readonly ClosedMonth[]) => settlement(m, { key, trace, answers: t.said, users: t.users, ...(t.split ? { split: t.split } : {}), usesSaidOn: saidOn }, agreements, t.members, t.cards, incomes, s.today(), closed);
  // a month before the pool's first booked row has no settlement to keep: nothing is stored for it, however it is asked
  const firstDay = Math.min(...trace.rows.filter((r) => !r.pending).map((r) => r.day));
  return { t, compute, firstMonth: Number.isFinite(firstDay) ? fromDayNumber(firstDay).slice(0, 7) : null, worked: new Map<string, Settlement>() };
}

export type Engine = Awaited<ReturnType<typeof buildEngine>>;

/**
 * The engines kept per server and pool key. One stands while the settled trace is the same object (it is replaced when its
 * signature moves), the data versions of every user are the same, the agreement rows and the days a use was said are the
 * same (writing an agreement or a use moves no data version unless a card is involved) and the day is. Nothing else is read into an engine.
 */
const engines = new WeakMap<Services, Map<string, { t: SettledTrace; stamp: string; engine: Engine }>>();

/** The engine of a pool; null when it has no trace. */
export async function engineOf(s: Services, key: string): Promise<Engine | null> {
  const t = await settledTrace(s, key);
  if (!t) return null;
  const keys = [key, ...t.cards.map((c) => c.key)];
  const [stored, saidOn] = await Promise.all([s.agreements.agreementRows(keys), usesSaidOn(s, keys)]);
  const stamp = JSON.stringify([await s.settings.dataVersionOf((await s.users.list()).map((u) => u.id)), s.today(), stored, [...saidOn]]);
  const kept = engines.get(s) ?? engines.set(s, new Map()).get(s)!;
  const have = kept.get(key);
  if (have && have.t === t && have.stamp === stamp) return have.engine;
  const engine = await buildEngine(s, key, t, stored, saidOn);
  kept.set(key, { t, stamp, engine });
  return engine;
}

export const byMonth = (x: ClosedMonth, y: ClosedMonth): number => (x.month < y.month ? -1 : 1);

/** How many months a quick answer may freeze itself: the one just ended and the one before, whose closing waits for its days. */
export const QUICK_MONTHS = 3;

/** The rest a job on the side takes after each month it freezes, so the requests of the same process are not queued behind a long history (a month of a large pool is tens of milliseconds of work). */
export const ASIDE_PAUSE_MS = 250;
export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** How many months of the pool from its first booked row up to the month before today have no stored snapshot. */
export function unstored(s: Services, e: Engine, closed: readonly ClosedMonth[]): number {
  let n = 0;
  for (let m = e.firstMonth ?? "9999-99"; m < s.today().slice(0, 7); m = addMonths(m, 1)) if (!closed.some((c) => c.month === m)) n += 1;
  return n;
}

/** How long a pool whose freeze failed waits before a front page may start it again. */
const RETRY_AFTER_MS = 10 * 60_000;

/** The pools being frozen on the side, per server and key: one job each. A failure is logged and the pool waits RETRY_AFTER_MS, so a failing store is not worked through again on every front page. */
const freezing = new WeakMap<Services, Map<string, Promise<unknown>>>();
const failedAt = new WeakMap<Services, Map<string, number>>();
export function freezeAside(s: Services, key: string, job: () => Promise<unknown>): void {
  const jobs = freezing.get(s) ?? freezing.set(s, new Map()).get(s)!;
  const failed = failedAt.get(s) ?? failedAt.set(s, new Map()).get(s)!;
  if (jobs.has(key) || Date.now() - (failed.get(key) ?? -Infinity) < RETRY_AFTER_MS) return;
  const run = job().then(
    () => failed.delete(key),
    (err: unknown) => {
      failed.set(key, Date.now());
      console.error("settlement: freezing the closed months of a shared account failed:", err instanceof Error ? err.message : err);
    },
  );
  jobs.set(key, run.finally(() => jobs.delete(key)));
}

/** Every month of the pool that has closed and is not in `closed`, oldest first, each worked out with the earlier ones; `keep` may say what stands for a month (the stored one). */
export async function closeAll(s: Services, e: Engine, closed: ClosedMonth[], keep: (done: Settlement, closed: ClosedMonth[]) => Promise<ClosedMonth[]>): Promise<ClosedMonth[]> {
  for (let m = e.firstMonth ?? "9999-99"; m < s.today().slice(0, 7); m = addMonths(m, 1)) {
    if (closed.some((c) => c.month === m)) continue;
    const done = e.compute(m, closed);
    if (!done.status.open) closed = await keep(done, closed);
  }
  return closed;
}
