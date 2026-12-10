/**
 * The window the themes are summed over (analysis/theme-window.ts): complete months that every account with spending
 * in it covers from their first day and every paying account has rows in, at least three and twelve at most, and what
 * the window gives to others: its months, rows, cars and large purchases.
 */
import { describe, expect, it } from "vitest";
import { type AnalysisContext, createContext } from "../src/analysis/context.ts";
import { coverage } from "../src/analysis/coverage.ts";
import { themeWindow } from "../src/analysis/theme-window.ts";
import { addMonths, dateIn, fromMonthIndex, monthIndex } from "../src/dates.ts";
import { themeOf } from "../src/themes.ts";
import type { Account, Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";
import { kitHousehold } from "./kit/index.ts";
import { enrich } from "./kit/household.ts";

const checking: Account = { id: "acc-1", name: "Käyttötili", iban: null, currency: "EUR", type: "checking" };
const card: Account = { id: "card-1", name: "Luottokortti", iban: null, currency: "EUR", type: "credit_card" };
/** The 10th of November: October 2026 is the last complete month. */
const TODAY = "2026-11-10";
const LAST = "2026-10";

const cents = (euros: number) => Math.round(euros * 100);
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
const paid = (bookingDate: string, euros: number, merchant: string, category: string, more: Partial<Transaction> = {}) =>
  tx({ bookingDate, amountCents: -cents(euros), merchant, category, categorySource: "rule", ...more });

/** How many months there are from `first` to the last complete one, both included. */
const monthsFrom = (first: string) => monthIndex(LAST) - monthIndex(first) + 1;

/** One payment on `day` of each of `count` months from `first` on. */
const monthly = (first: string, count: number, day: number, euros: number, merchant: string, category: string, more: Partial<Transaction> = {}) =>
  Array.from({ length: count }, (_, i) => paid(dateIn(addMonths(first, i), day), euros, merchant, category, more));

/** Rent of 450 € on the 2nd of every month from `first` to the running month: the history covers each month from its start. */
const rent = (first: string) => monthly(first, monthsFrom(first) + 1, 2, 450, "Asunto Oy Esimerkki", "housing");
/** A purchase on the card on the 3rd of each of `count` months from `first` on: rows from the 3rd cover their first month. */
const onCard = (first: string, count: number) => monthly(first, count, 3, 40, "Esimerkkikauppa Oy", "groceries", { accountId: card.id });

const household = (first: string, more: readonly Transaction[] = []) => createContext([...rent(first), ...more], [checking, card], TODAY);
/** The first and last month of the window and how many there are; null for none. */
const span = (ctx: AnalysisContext) => {
  const w = themeWindow(ctx);
  return w && [monthLabel(w.months[0]!), monthLabel(w.months[w.months.length - 1]!), w.months.length];
};
const monthLabel = (index: number) => fromMonthIndex(index);
const windowOf = (first: string, more: readonly Transaction[] = []) => span(household(first, more));

describe("the window", () => {
  it("is null under three complete months, and three give a window", () => {
    expect(windowOf("2026-09")).toBeNull();
    // the history starts on the 10th: August is not covered from its start
    expect(span(createContext(rent("2026-08").map((t) => ({ ...t, bookingDate: `${t.bookingDate.slice(0, 8)}10` })), [checking], TODAY))).toBeNull();
    expect(windowOf("2026-08")).toEqual(["2026-08", "2026-10", 3]);
  });

  it("is twelve months at most, and the rows of the months before and after are outside it", () => {
    expect(windowOf("2025-10", monthly("2025-10", 14, 5, 301.07, "Esimerkkikauppa Oy", "groceries"))).toEqual(["2025-11", "2026-10", 12]);
    const w = themeWindow(household("2025-10"))!;
    expect(w.rows.length).toBe(12);
    expect(sum(w.rows.map((t) => t.spend))).toBe(12 * 45_000);
  });
});

describe("the paying accounts cover the window", () => {
  it("a card that pays in half the months has no rows after them: the window is those months", () => {
    expect(windowOf("2025-11", onCard("2025-11", 6))).toEqual(["2025-11", "2026-04", 6]);
  });

  it("a card used in five months of twelve pays now and then: the window stays whole", () => {
    expect(windowOf("2025-11", onCard("2025-11", 5))).toEqual(["2025-11", "2026-10", 12]);
  });

  it("a month without a row of any kind on a paying card cuts the window to the months after it", () => {
    const gap = [...onCard("2025-11", 5), ...onCard("2026-05", 6)];
    expect(windowOf("2025-11", gap)).toEqual(["2026-05", "2026-10", 6]);
    // money moved to the card in April is a row: the card was read that month
    const moved = tx({ accountId: card.id, bookingDate: "2026-04-20", amountCents: 5_000, category: "transfer", categorySource: "transfer", isTransfer: true });
    expect(windowOf("2025-11", [...gap, moved])).toEqual(["2025-11", "2026-10", 12]);
  });

  it("is the newest run of three months or more, also when that ends before the last complete month", () => {
    expect(windowOf("2025-11", onCard("2025-11", 9))).toEqual(["2025-11", "2026-07", 9]);
    // August is missing: the two months after it are too few, the nine before it are the window
    expect(windowOf("2025-11", [...onCard("2025-11", 9), ...onCard("2026-09", 2)])).toEqual(["2025-11", "2026-07", 9]);
    // July is missing: the three months after it are enough
    expect(windowOf("2025-11", [...onCard("2025-11", 8), ...onCard("2026-08", 3)])).toEqual(["2026-08", "2026-10", 3]);
    // every second month is missing: no run is three months long
    expect(windowOf("2025-11", [0, 2, 4, 6, 8, 10].flatMap((i) => onCard(addMonths("2025-11", i), 1)))).toBeNull();
  });
});

describe("an account whose rows begin inside the window", () => {
  /** Food 400 € a month from the account for two years and 400 € a month with a card whose rows begin `n` months before the running month, on `day`. */
  const food = (n: number, day = 3) => [
    ...monthly("2024-11", 24, 9, 400, "Esimerkkikauppa Oy", "groceries"),
    ...monthly(addMonths(LAST, -(n - 1)), n, day, 400, "Esimerkkikauppa Oy", "groceries", { accountId: card.id }),
  ];

  it("five months ago: the window is the five months the card covers", () => {
    expect(windowOf("2024-11", food(5))).toEqual(["2026-06", "2026-10", 5]);
  });

  it("two months ago: under three months there is no window", () => {
    expect(windowOf("2024-11", food(2))).toBeNull();
    expect(windowOf("2024-11", food(3))).toEqual(["2026-08", "2026-10", 3]);
  });

  it("twelve months ago: a year", () => {
    expect(windowOf("2024-11", food(12))).toEqual(["2025-11", "2026-10", 12]);
  });

  it("every account has the three days of slack: rows from the 4th cover their month, rows from the 5th the next", () => {
    expect(windowOf("2024-11", food(7, 4))).toEqual(["2026-04", "2026-10", 7]);
    expect(windowOf("2024-11", food(7, 5))).toEqual(["2026-05", "2026-10", 6]);
  });

  it("a card that took over from one that ended: the window is the new card's months, not the old card's", () => {
    const second: Account = { id: "card-2", name: "Uusi luottokortti", iban: null, currency: "EUR", type: "credit_card" };
    const taken = monthly("2026-06", 5, 3, 40, "Esimerkkikauppa Oy", "groceries", { accountId: second.id });
    // the old card has no spending in the months left, so its silence is no missing data in them
    expect(span(createContext([...rent("2025-11"), ...onCard("2025-11", 7), ...taken], [checking, card, second], TODAY))).toEqual(["2026-06", "2026-10", 5]);
  });
});

describe("another account of its kind at the same bank has older rows", () => {
  const BANK = "Esimerkkipankki";
  const account: Account = { ...checking, bank: BANK };
  const old: Account = { ...card, bank: BANK };
  const second: Account = { id: "card-2", name: "Toinen luottokortti", iban: null, currency: "EUR", type: "credit_card", bank: BANK };
  const windowFor = (rows: readonly Transaction[], accounts: readonly Account[]) => span(createContext(rows, accounts, TODAY));
  const food = (first: string, count: number, day: number, euros: number, accountId: string) => monthly(first, count, day, euros, "Esimerkkikauppa Oy", "groceries", { accountId });
  // a second card of the bank is first used in January 2026
  const twoCards = [...rent("2024-11"), ...food("2024-11", 24, 9, 400, account.id), ...onCard("2024-11", 24), ...food("2026-01", 10, 3, 100, second.id)];

  it("a second card of the bank, first used in January, narrows nothing", () => {
    expect(windowFor(twoCards, [account, old, second])).toEqual(["2025-11", "2026-10", 12]);
  });

  it("an account without a bank is never vouched for and vouches for nobody, and another bank's card does neither", () => {
    for (const accounts of [[account, old, { ...second, bank: null }], [account, { ...old, bank: null }, second], [account, old, { ...second, bank: "Toinen Esimerkkipankki" }]]) {
      expect(windowFor(twoCards, accounts), JSON.stringify(accounts.map((a) => a.bank))).toEqual(["2026-01", "2026-10", 10]);
    }
  });
});

describe("what the window gives to others", () => {
  const h = kitHousehold(null);
  const ctx = createContext(enrich(h.txs, h.accounts, h.rules), h.accounts, h.today);
  const w = themeWindow(ctx)!;

  it("the months are twelve and the rows are those of them, with spending placed by themeOf", () => {
    expect(w.months.length).toBe(12);
    expect(w.rows.every((t) => t.month >= w.months[0]! && t.month <= w.months[11]!)).toBe(true);
    expect(w.rows.some((t) => t.spend && themeOf(ctx, t, w.cars).theme)).toBe(true);
    expect(w.large).toBeInstanceOf(Set);
    expect(themeWindow(createContext([], [], h.today))).toBeNull();
  });

  it("coverage: every account with spending in the window covers each of its months from the 1st", () => {
    const { covers, began } = coverage(ctx);
    const accounts = new Set(w.rows.filter((t) => t.spend).map((t) => t.accountId));
    expect(accounts.size).toBeGreaterThan(0);
    for (const a of accounts) {
      expect(began(a), a).toBeLessThanOrEqual(w.months[0]!);
      for (const m of w.months) expect(covers(a, m), `${a} ${m}`).toBe(true);
    }
    expect(began("no-such-account")).toBe(Number.POSITIVE_INFINITY);
  });
});
