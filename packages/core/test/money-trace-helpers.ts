import { expect } from "vitest";
import { dayNumber as d } from "../src/dates.ts";
import type { Answer, TraceUser } from "../src/money-trace-answers.ts";
import { type RowParts, type Trace, type TraceRow, trace } from "../src/money-trace.ts";
import { rng } from "./gen.ts";

// What money-trace.test.ts and money-trace-refunds-pools.test.ts share: the users, the row builders and the invariants.
export const AINO = "u:u-aino";
export const VILLE = "u:u-ville";
export const CECILIA = "u:u-cecilia";
export const two: TraceUser[] = [
  { owner: AINO, weight: 1 },
  { owner: VILLE, weight: 1 },
];
export const three: TraceUser[] = [...two, { owner: CECILIA, weight: 1 }];
export const HALF = { from: 0, to: 1, of: 2 };
export const OWNER_Q = "g:text:ESIMERKKI OY";

export const sum = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0);
export const row = (label: string, date: string, cents: number, extra: Partial<TraceRow> = {}): TraceRow => {
  const day = d(date);
  return { key: `${day}|${cents}|${label}|00000`, ids: [label], day, cents, ...extra };
};
export const own = (owner: string): Partial<TraceRow> => ({ from: { owner, kind: "own" } });
export const payment = (owner: string): Partial<TraceRow> => ({ from: { owner, kind: "payment" } });
export const forOne = (owner: string): Partial<TraceRow> => ({ to: { owner } });

const isUser = (owner: string) => owner.startsWith("u:");
export const rowOf = (t: Trace, label: string): RowParts => t.rows.find((r) => r.ids[0] === label)!;
/** Aino's, Ville's and the unknown cents of a row. */
export const cutOf = (t: Trace, label: string): number[] => {
  const parts = rowOf(t, label).parts;
  return [sum(parts.filter((p) => p.owner === AINO).map((p) => p.cents)), sum(parts.filter((p) => p.owner === VILLE).map((p) => p.cents)), sum(parts.filter((p) => !isUser(p.owner)).map((p) => p.cents))];
};
export const passedOf = (t: Trace, label: string): number => sum(rowOf(t, label).parts.filter((p) => p.passed).map((p) => p.cents));
export const left = (t: Trace, owner: string): number => sum(t.lots.filter((l) => l.owner === owner).map((l) => l.cents));

/** The invariants that hold after every booked row. */
export function expectExact(t: Trace, rows: readonly TraceRow[], opening: number): void {
  for (const r of t.rows) {
    expect(sum(r.parts.map((p) => p.cents))).toBe(Math.abs(r.cents));
    for (const p of r.parts) expect(p.cents).toBeGreaterThan(0);
  }
  for (const l of t.lots) expect(l.cents).toBeGreaterThan(0);
  const booked = rows.filter((r) => !r.pending && !r.unmatched);
  expect(sum(t.lots.map((l) => l.cents)) - t.creditCents).toBe(opening + sum(booked.map((r) => r.cents)));
  // the open credit again, from the rows: what rows took on credit, less what refunds cancelled and what money paid
  const credit = (what: (r: RowParts) => boolean) => sum(t.rows.filter((r) => !r.pending && what(r)).flatMap((r) => r.parts.filter((p) => p.owner === "c").map((p) => p.cents)));
  expect(t.creditCents).toBe(Math.max(0, -opening) + credit((r) => r.cents < 0) - credit((r) => r.cents > 0) - sum(t.before.map((p) => p.cents)));
}

/** Traces rows and asserts the invariants after the full history and after every booked row of it. */
export function replay(rows: readonly TraceRow[], opening = 0): Trace {
  const first = Math.min(...rows.filter((r) => !r.pending).map((r) => r.day));
  const t = trace(rows, opening, first);
  expectExact(t, rows, opening);
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const keys = t.rows.filter((r) => !r.pending).map((r) => r.key);
  for (let k = 1; k < keys.length; k++) {
    const part = keys.slice(0, k).map((key) => byKey.get(key)!);
    expectExact(trace(part, opening, first), part, opening);
  }
  return t;
}

function shuffled<T>(xs: readonly T[], seed: number): T[] {
  const next = rng(seed);
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}
/** 100 shuffles of the rows give the answer the sorted rows give. */
export function expectStable(rows: readonly TraceRow[], opening = 0): void {
  const first = Math.min(...rows.filter((r) => !r.pending).map((r) => r.day));
  const base = trace(rows, opening, first);
  for (let seed = 1; seed <= 100; seed++) expect(trace(shuffled(rows, seed), opening, first)).toEqual(base);
}

export const answer = (owner: string, key = "o"): Answer => ({ kind: key === "o" ? "opening" : "in", key, owner });
