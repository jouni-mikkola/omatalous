import { describe, expect, it } from "vitest";
import { buildDashboard } from "../src/analysis/dashboard.ts";
import { cashAhead } from "../src/analysis/ahead.ts";
import { cardsInFlight } from "../src/analysis/ahead-moves.ts";
import { balanceWalk } from "../src/analysis/balance-walk.ts";
import { createContext } from "../src/analysis/context.ts";
import { addDays, daysBetween } from "../src/dates.ts";
import { type Account, type BalanceInput, type IsoDate, NO_INPUTS, type Transaction, type UserInputs } from "../src/types.ts";
import { tx } from "./helpers.ts";

// A card's bill in the payday window: a lump is expected only when the payments to the card follow a statement.
const own: Account = { id: "own", name: "Käyttötili", iban: "FI21 1234 5600 0007 85", currency: "EUR", type: "checking" };
const card: Account = { id: "card", name: "Luottokortti", iban: null, currency: "EUR", type: "credit_card" };

const everyDay = (until: IsoDate, row: (day: IsoDate) => Transaction[]): Transaction[] => {
  const rows: Transaction[] = [];
  for (let d = "2026-03-01"; d <= until; d = addDays(d, 1)) rows.push(...row(d));
  return rows;
};
/** The leg that leaves the own account: paid to the card's bank by reference, as a card's payment channel is. */
const paidOut = (bookingDate: IsoDate, cents: number): Transaction =>
  tx({ accountId: "own", bookingDate, amountCents: -cents, merchant: "Esimerkkipankki", counterparty: "Esimerkkipankki", counterpartyIban: "FI79 4405 2020 0360 82", reference: "1234561", category: "transfer", categorySource: "transfer", isTransfer: true });
const move = (bookingDate: IsoDate, cents: number): Transaction[] => [
  paidOut(bookingDate, cents),
  tx({ accountId: "card", bookingDate, amountCents: cents, merchant: "Maksu", category: "transfer", categorySource: "transfer", isTransfer: true }),
];
/** 20 euros of groceries a day from the own account and `cardDaily` cents a day on the card. */
const days = (until: IsoDate, cardDaily: number): Transaction[] =>
  everyDay(until, (d) => [
    tx({ accountId: "own", bookingDate: d, amountCents: -2000, merchant: "Ruokakauppa", category: "groceries" }),
    tx({ accountId: "card", bookingDate: d, amountCents: -cardDaily, merchant: "Kahvila", category: "restaurants" }),
  ]);
const bal = (a: Account, balanceCents: number, today: IsoDate): BalanceInput => ({ id: a.id, name: a.name, type: a.type, balanceCents, ownerName: null, balanceAt: `${today}T06:00:00Z` });
/** `cardDay`: the day the card's balance stands for, when it is not `today`. */
const run = (today: IsoDate, rows: Transaction[], ownCents: number, cardCents: number, cardDay: IsoDate = today) => cashAhead(createContext(rows, [own, card], today), [bal(own, ownCents, today), bal(card, cardCents, cardDay)], NO_INPUTS);
const cardRowsOf = (d: ReturnType<typeof cashAhead>) => d.rows.filter((r) => r.source === "card");
/** Day 9 of each month from March up to `until`. */
const ninths = (until: IsoDate): IsoDate[] => ["03", "04", "05", "06", "07", "08", "09", "10", "11"].map((m) => `2026-${m}-09`).filter((d) => d <= until);
/** Each 9th from April pays what the card's purchases came to since the 9th before: a statement paid in full. */
const statements = (until: IsoDate, daily: number): Transaction[] => ninths(until).slice(1).flatMap((d, i) => move(d, daysBetween(ninths(until)[i]!, d) * daily));

describe("the window: a card's bill", () => {
  it("counts a full bill only once in the balance less card debt", () => {
    const today = "2026-10-20";
    const ctx = createContext([...days(today, 1000), ...statements(today, 1000)], [own, card], today);
    const data = buildDashboard(ctx, { from: "2026-10-01", to: today }, [bal(own, 105_000, today), bal(card, -11_000, today)]);
    expect(data.front!.upcoming.rows).toContainEqual(expect.objectContaining({ source: "card", cardId: card.id, date: "2026-11-09", cents: -11_000 }));
    expect(data.ahead!.everydayPerDayCents).toBe(3000);
    const line = data.timeline!;
    expect(line.days.at(-1)).toMatchObject({ date: "2026-11-19", cents: 4000, withCardCents: 4000 });
    expect(line.cardLow).toMatchObject({ withCardCents: 4000, paymentsCents: 0, everydayCents: 90000, negativeOn: null });
    expect(line.days.filter((d) => d.forecast).every((d) => d.withCardCents! > 0)).toBe(true);
  });

  it("a card paid as it goes, many times a month, has no bill: its purchases are everyday spending", () => {
    const today = "2026-10-12";
    // 25 euros a day on the card, paid from the own account every third or fourth day
    const pays: Transaction[] = [];
    for (let d = "2026-03-04", i = 0; d <= today; d = addDays(d, i % 2 ? 4 : 3), i++) pays.push(...move(d, i % 2 ? 10_000 : 7500));
    const d = run(today, [...days(today, 2500), ...pays], 50_000, -76_378);
    expect(cardRowsOf(d)).toEqual([]);
    expect(d.upcoming.filter((r) => r.source === "card")).toEqual([]);
    expect(d.balance).toMatchObject({ shortCents: 0, shortOn: null });
    expect(d.everydayPerDayCents).toBe(4500);
    // no payday: the 30 days of the window. The debt is taken off by the net pace of payments, not whole today.
    // The last 90 days: 26 payments of 227 500 cents in all against 90 days of 2 500 cents on the card (225 000),
    // so 2 500 cents net, 833 for 30 days
    const [debt] = d.balance!.cardDebts;
    expect(debt).toMatchObject({ cents: 833, restCents: 75_545 });
    expect(d.balance!.freeCents).toBe(50_000 - 833);
  });

  it("a statement paid on the 9th: the next bill is what the card owes, and a short balance is told", () => {
    const today = "2026-10-20";
    // the card owes the purchases of the 11 days since the bill
    const d = run(today, [...days(today, 1000), ...statements(today, 1000)], 6000, -11_000);
    expect(cardRowsOf(d)).toEqual([{ date: "2026-11-09", name: "Luottokortti", category: "transfer", cents: -11_000, source: "card", cardId: "card", basis: "balance" }]);
    expect(d.balance).toMatchObject({ shortOn: "2026-11-09", shortCents: 5000 });
    // 20 euros a day on the own account and 10 on the card
    expect(d.everydayPerDayCents).toBe(3000);
  });

  it("a statement paid in full with nothing left on the card: no bill and no warning", () => {
    const today = "2026-10-20";
    const d = run(today, [...days(today, 1000), ...statements(today, 1000)], 6000, 0);
    expect(cardRowsOf(d)).toEqual([]);
    expect(d.balance).toMatchObject({ shortCents: 0, shortOn: null });
  });

  it("minimum payments only: the usual payment is the bill, never more than the card owes", () => {
    const today = "2026-10-20";
    const pays = ninths(today).flatMap((d) => move(d, 5000));
    const debt = run(today, [...days(today, 300), ...pays], 100_000, -200_000);
    expect(cardRowsOf(debt)).toEqual([{ date: "2026-11-09", name: "Luottokortti", category: "transfer", cents: -5000, source: "card", cardId: "card", basis: "usual" }]);
    const little = run(today, [...days(today, 300), ...pays], 100_000, -3000);
    expect(cardRowsOf(little).map((r) => r.cents)).toEqual([-3000]);
  });

  it("a payment that left the account before the card shows it is that card's bill: it is not expected again", () => {
    const today = "2026-10-10";
    const earlier = statements("2026-09-30", 1000);
    // September's 30 days left the own account on the 9th; the card shows it a day later, or pending
    const late = [...days(today, 1000), ...earlier, paidOut("2026-10-09", 30_000)];
    const pending = [...late, tx({ accountId: "card", bookingDate: today, amountCents: 30_000, merchant: "Maksu", category: "transfer", status: "pending" })];
    for (const rows of [late, pending]) {
      // the card's balance is of the 8th, the day before the payment: it cannot hold it
      const d = run(today, rows, 50_000, -32_000, "2026-10-08");
      expect(cardRowsOf(d).map((r) => [r.date, r.cents])).toEqual([["2026-11-09", -2000]]);
      expect(d.balance).toMatchObject({ shortCents: 0, shortOn: null });
      // the balance of the 10th may hold it: the debt stays whole and the payment is named as one not yet shown
      const later = run(today, rows, 50_000, -32_000);
      expect(cardRowsOf(later).map((r) => [r.date, r.cents])).toEqual([["2026-11-09", -32_000]]);
      expect(later.balance!.unshown).toEqual([{ cardId: "card", name: card.name, cents: 30_000 }]);
    }
  });

  it("a bill paid before its day is paid: the next one is a month on", () => {
    const today = "2026-10-07";
    const rows = [...days(today, 1000), ...statements("2026-09-30", 1000), ...move("2026-10-05", 26_000)];
    const d = run(today, rows, 50_000, -2000);
    expect(cardRowsOf(d).map((r) => r.date)).toEqual([]);
    expect(d.upcoming.filter((r) => r.source === "card")).toEqual([]);
  });

  it("the day after a bill, while the card still shows its side pending, the bill is paid: the next one is what the card owes after it", () => {
    const today = "2026-10-10";
    const booked = run(today, [...days(today, 1000), ...statements(today, 1000)], 50_000, -1000);
    // the card's balance does not hold the pending payment yet: it still owes the 30 days of purchases the bill pays
    const pending = statements(today, 1000).map((t) => (t.accountId === "card" && t.bookingDate === "2026-10-09" ? { ...t, status: "pending" as const } : t));
    const d = run(today, [...days(today, 1000), ...pending], 50_000, -31_000);
    expect(cardRowsOf(d)).toEqual(cardRowsOf(booked));
    expect(cardRowsOf(d)).toEqual([{ date: "2026-11-09", name: "Luottokortti", category: "transfer", cents: -1000, source: "card", cardId: "card", basis: "balance" }]);
  });

  it("payments on days that never repeat, nine a month, are no statement", () => {
    const today = "2026-10-12";
    const payDays = [1, 4, 9, 10, 13, 19, 22, 24, 29];
    const months = ["2026-06", "2026-07", "2026-08", "2026-09", "2026-10"];
    const pays = months.flatMap((m, i) => payDays.map((n) => `${m}-${String(n).padStart(2, "0")}`).filter((d) => d <= today).flatMap((d, j) => move(d, 15_000 + ((i * 7 + j * 13) % 30) * 1000)));
    const d = run(today, [...days(today, 3000), ...pays], 20_000, -76_378);
    expect(cardRowsOf(d)).toEqual([]);
    expect(d.balance).toMatchObject({ shortCents: 0, shortOn: null });
  });
});

// A bill the household typed to the card's own account number is a payment of the card's debt, like the predicted bill of
// the same card: the rows that pay one card come to the larger of the two, and the debt is taken off once besides them.
describe("the window: a typed bill and a predicted bill of one card", () => {
  const cardIban = "FI80 1234 5600 0099 11";
  const owner: Account = { ...card, iban: cardIban };
  const typed = (amountCents: number): UserInputs => ({ ...NO_INPUTS, expectedBills: [{ id: "typed", name: "Korttilasku", amountCents, dueDate: "2026-11-01", cadence: "once", category: null, payeeIban: cardIban }] });
  const today = "2026-10-20";
  const OWN = 6000;
  const balanced = (typedCents: number) => {
    // the next bill is what the card owes, 110 euros
    const rows = [...days(today, 1000), ...statements(today, 1000)];
    return cashAhead(createContext(rows, [own, owner], today), [bal(own, OWN, today), bal(owner, -11_000, today)], typedCents ? typed(typedCents) : NO_INPUTS);
  };
  const usual = (typedCents: number) => {
    // minimum payments of 50 euros on a debt of 2 000
    const rows = [...days(today, 300), ...ninths(today).flatMap((d) => move(d, 5000))];
    return cashAhead(createContext(rows, [own, owner], today), [bal(own, 100_000, today), bal(owner, -200_000, today)], typedCents ? typed(typedCents) : NO_INPUTS);
  };
  const paidToCard = (d: ReturnType<typeof cashAhead>) => d.rows.filter((r) => r.cardId === "card").reduce((sum, r) => sum + Math.abs(r.cents ?? 0), 0);

  it("a typed bill and a predicted bill with the debt: the predicted one is cut by the typed one, the debt is deducted once", () => {
    const d = balanced(4000);
    expect(d.rows.filter((r) => r.source === "expected").map((r) => r.cents)).toEqual([-4000]);
    expect(cardRowsOf(d).map((r) => r.cents)).toEqual([-7000]);
    expect(d.balance).toMatchObject({ cardDebts: [], cardDebtCents: 0, freeCents: OWN - 11_000 });
    expect(d.totals.dueCents).toBe(11_000);
  });

  it("a typed bill that covers the whole debt leaves no predicted bill and no debt", () => {
    const d = balanced(15_000);
    expect(cardRowsOf(d)).toEqual([]);
    expect(d.balance).toMatchObject({ cardDebtCents: 0, freeCents: OWN - 15_000 });
  });

  it("every combination: what pays the card and what is taken off besides it come to the larger of the debt and the typed bills", () => {
    const cases: [string, (typedCents: number) => ReturnType<typeof cashAhead>, number][] = [
      ["a bill that is the whole debt", balanced, 11_000],
      ["a minimum payment on a large debt", usual, 200_000],
    ];
    for (const [name, build, debt] of cases) {
      for (const typedCents of [0, 1000, 4000, debt - 1, debt, debt + 5000]) {
        const d = build(typedCents);
        // the typed sum is never cut: only the predicted bill gives way
        expect(d.rows.filter((r) => r.source === "expected").reduce((s, r) => s + Math.abs(r.cents ?? 0), 0), `${name}, typed ${typedCents}`).toBe(typedCents);
        expect(paidToCard(d) + d.balance!.cardDebtCents, `${name}, typed ${typedCents}`).toBe(Math.max(debt, typedCents));
      }
    }
  });
});

describe("a card paid by a transfer the card has not booked", () => {
  const today = "2026-10-20";
  // the whole balance left the own account today, the card's balance and rows still show the debt
  const rows = [...days("2026-10-19", 1000), ...statements("2026-10-19", 1000), paidOut(today, 11_000)];
  const ctx = createContext(rows, [own, card], today);
  const balances = [bal(own, 6000, today), bal(card, -11_000, today)];

  it("owes nothing until the card books it, and its walk keeps the debt of the days before", () => {
    const settled = cardsInFlight(ctx, balances)[1]!;
    expect(settled).toMatchObject({ balanceCents: 0, inFlight: { date: today, cents: 11_000 } });
    const walk = balanceWalk(ctx, settled)!;
    expect(walk.at(ctx.todayDay)).toBe(0);
    expect(walk.at(ctx.todayDay - 1)).toBe(-11_000);
  });

  it("leaves a card alone whose balance is not the payment, or whose rows hold it", () => {
    expect(cardsInFlight(ctx, [balances[0]!, bal(card, -12_000, today)])[1]!.balanceCents).toBe(-12_000);
    const booked = createContext([...rows, ...move(today, 11_000).slice(1)], [own, card], today);
    expect(cardsInFlight(booked, balances)[1]!.balanceCents).toBe(-11_000);
  });
});
