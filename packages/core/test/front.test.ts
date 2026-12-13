import { describe, expect, it } from "vitest";
import { dashboardEntries } from "../src/analysis/dashboard-entries.ts";
import { createContext } from "../src/analysis/context.ts";
import { buildBalanceTimeline } from "../src/analysis/balance-timeline.ts";
import { comingList } from "../src/analysis/coming.ts";
import { buildDashboard } from "../src/analysis/dashboard.ts";
import { buildFront } from "../src/front.ts";
import { addDays, dateIn, fromMonthIndex, monthIndex, weekdayOf } from "../src/dates.ts";
import { type Account, type BalanceInput, type IsoDate, NO_INPUTS, type Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

// What Yhteenveto says: the tiles, the coming payments and the balance line, as the dashboard's `front` and `timeline`: one
// household that earns 3 000 € on the 15th, pays 900 € rent and buys for 40 € a day.
const own: Account = { id: "own", name: "Käyttötili", iban: "FI21 1234 5600 0007 85", currency: "EUR", type: "checking" };
const TODAY = "2026-10-26";
const RANGE = { from: "2026-10-01", to: "2026-10-31" };
const PAYDAY = "2026-11-13";
const RENT = 90_000;
const bal = (balanceCents: number): BalanceInput => ({ id: own.id, name: own.name, type: own.type, balanceCents, ownerName: null, balanceAt: `${TODAY}T06:00:00Z` });

function pays(): Transaction[] {
  const rows: Transaction[] = [];
  for (let m = monthIndex("2026-03"); m <= monthIndex("2026-10"); m++) {
    const date = dateIn(fromMonthIndex(m), 15);
    const weekday = weekdayOf(date);
    rows.push(tx({ accountId: own.id, bookingDate: weekday >= 5 ? addDays(date, 4 - weekday) : date, amountCents: 300_000, merchant: "Esimerkki Oy", category: "salary" }));
  }
  return rows;
}
const rents = (): Transaction[] => Array.from({ length: 8 }, (_, i) => tx({ accountId: own.id, bookingDate: `${fromMonthIndex(monthIndex("2026-03") + i)}-01`, amountCents: -RENT, merchant: "Sato Oyj", category: "housing" }));
/** A purchase every day from `from` to today; the days of October cost `october` instead of `usual`. */
function shopping(from: IsoDate, usual: number, october = usual): Transaction[] {
  const rows: Transaction[] = [];
  for (let d = from; d <= TODAY; d = addDays(d, 1)) rows.push(tx({ accountId: own.id, bookingDate: d, amountCents: -(d >= "2026-10-01" ? october : usual), merchant: "Ruokakauppa", category: "groceries" }));
  return rows;
}

describe("front", () => {
  const rows = [...pays(), ...rents(), ...shopping("2026-03-01", 4000)];
  const dashboard = () => buildDashboard(createContext(rows, [own], TODAY), RANGE, [bal(200_000)], NO_INPUTS);

  it("tells the month's income, spending and their difference as the overview has them", () => {
    const data = dashboard();
    const { month } = data.front!;
    expect(month.incomeCents).toBe(data.overview.income.cents);
    expect(month.spendCents).toBe(data.overview.months.at(-1)!.spendCents);
    expect(month.differenceCents).toBe(month.incomeCents! - month.spendCents!);
  });

  it("keeps a positive purchase-category entry without a matching payment in the income detail", () => {
    const credit = tx({ accountId: own.id, bookingDate: TODAY, amountCents: 15000, merchant: "Other", category: "shopping" });
    const ctx = createContext([...rows, credit], [own], TODAY);
    const detail = dashboardEntries(ctx, RANGE, "income");
    expect(detail.totalCents).toBe(315000);
    expect(detail.totalCents).toBe(buildDashboard(ctx, RANGE, [bal(200_000)]).front!.month.incomeCents);
    expect(detail.rows.map((r) => r.cents)).toEqual([15000, 300000]);
  });

  it("sets the month's spending against the same days of the month before", () => {
    const data = dashboard();
    const { month } = data.front!;
    const before = data.pace.previous!;
    expect(month.spendChange).toMatchObject({ cents: month.spendCents! - before.toToday, month: before.month });
  });

  it("draws the balance as a line a day: walked back to today's balance, then moved by the coming rows and the day's everyday spending", () => {
    const data = dashboard();
    const days = data.timeline!.days;
    const today = days.findIndex((d) => d.date === TODAY);
    expect(days[today]).toMatchObject({ forecast: false, cents: data.ahead!.balance!.startCents });
    expect(days.slice(0, today + 1).every((d) => !d.forecast)).toBe(true);
    expect(days.slice(today + 1).every((d) => d.forecast)).toBe(true);
    // the line stops on the next pay and rises on it: nothing after it is drawn
    const pays = days.filter((d) => d.forecast && d.pay);
    expect(pays).toHaveLength(1);
    expect(days.at(-1)).toBe(pays[0]);
    expect(days.at(-1)!.cents).toBeGreaterThan(days.at(-2)!.cents);
    // the coming pay is a mark on its day and moves the line up by its sum less that day's everyday spending
    const payIndex = days.findIndex((d) => d.date === PAYDAY);
    expect(days[payIndex]).toMatchObject({ pay: true, forecast: true });
    expect(days[payIndex]!.rows[0]).toMatchObject({ cents: 300_000 });
    expect(days[payIndex]!.cents).toBeGreaterThan(days[payIndex - 1]!.cents + 200_000);
    expect(days.map((d) => d.date)).toEqual([...days.map((d) => d.date)].sort());
    // a day with no row falls by the one everyday rate the window states
    const quiet = days.findIndex((d, i) => i > today + 1 && d.forecast && d.rows.length === 0);
    expect(days[quiet - 1]!.cents - days[quiet]!.cents).toBe(data.ahead!.everydayPerDayCents);
  });

  it("looks at the whole drawn line, including a bill or unknown pay on payday", () => {
    const chart = (pay: number | null, bill: number) => buildBalanceTimeline(createContext(rows, [own], TODAY), [bal(200_000)], [], [
      { date: addDays(TODAY, 3), name: "Pay", cents: pay, source: "income", category: "salary" },
      { date: addDays(TODAY, 3), name: "Bill", cents: -bill, source: "bill", category: "housing" },
      { date: addDays(TODAY, 4), name: "Bill", cents: -900_000, source: "bill", category: "housing" },
    ], 1000, "2026-11-30")!;
    expect(chart(300_000, 559_000).low).toMatchObject({ date: addDays(TODAY, 3), cents: -62_000, beforePay: false });
    expect(chart(null, 200_000).low).toMatchObject({ date: addDays(TODAY, 3), cents: -3000, beforePay: false });
  });

  it("does not look beyond tomorrow's pay when a bill is due today", () => {
    const moves = [
      { date: TODAY, name: "Bill", cents: -1000, source: "bill", category: "housing" },
      { date: addDays(TODAY, 1), name: "Pay", cents: 10000, source: "income", category: "salary" },
      { date: addDays(TODAY, 2), name: "Bill", cents: -500000, source: "bill", category: "housing" },
    ];
    const chart = buildBalanceTimeline(createContext(rows, [own], TODAY), [bal(200_000)], [], moves, 2500, "2026-11-30")!;
    expect(chart.days.at(-1)!.date).toBe(addDays(TODAY, 1));
    expect(chart.low).toMatchObject({ date: chart.days.at(-1)!.date, cents: 206500, beforePay: false });
  });

  it("settles only the named card, once, and marks each line on its own day", () => {
    const cards = ["a", "b"].map((id): BalanceInput => ({ ...bal(-4000), id, type: "credit_card" }));
    const move = { date: TODAY, name: "Card", cents: -1000, source: "expected", category: "transfer", cardId: "a" };
    const chart = buildBalanceTimeline(createContext(rows, [own], TODAY), [bal(10000)], cards, [
      move,
      { ...move, date: addDays(TODAY, 1), cardId: "unknown" },
      { ...move, date: addDays(TODAY, 2), cents: -5000 },
      { date: addDays(TODAY, 2), name: "Other", cents: 4000, source: "income", category: "reimbursements" },
    ], 0, "2026-11-30")!;
    expect(chart.days.find((d) => d.date === TODAY)).toMatchObject({ cents: 10000, withCardCents: 2000 });
    expect(chart.low).toMatchObject({ date: addDays(TODAY, 2), cents: 7000, withCardCents: 3000 });
    expect(chart.cardLow).toMatchObject({ date: addDays(TODAY, 1), cents: 8000, withCardCents: 1000, paymentsCents: 1000, everydayCents: 0 });
  });

  it("accounts for today, each folded row and both first negative dates through the low", () => {
    const card: BalanceInput = { ...bal(-4000), id: "card", type: "credit_card" };
    const expense = { date: addDays(TODAY, 2), name: "Bill", cents: -1000, source: "bill", category: "housing" };
    const moves = [
      { ...expense, date: addDays(TODAY, -1), cents: -99999 },
      { ...expense, date: TODAY, cents: -3000 },
      ...Array.from({ length: 7 }, () => expense),
      { ...expense, cents: 1500, source: "income", category: "reimbursements" },
      { ...expense, cents: null, source: "income", category: "reimbursements" },
      { ...expense, date: addDays(TODAY, 5), cents: 40000, source: "income", category: "salary" },
    ];
    const chart = buildBalanceTimeline(createContext(rows, [own], TODAY), [bal(10000)], [card], moves, 1000, "2026-11-30")!;
    expect(chart.low).toMatchObject({
      date: addDays(TODAY, 4), cents: -2500, withCardCents: -6500, beforePay: true,
      paymentsCents: 10000, everydayCents: 4000, incomingCents: 1500, missingIncome: true,
      negativeOn: addDays(TODAY, 2),
    });
    const quiet = buildBalanceTimeline(createContext(rows, [own], TODAY), [bal(10000)], [card], [], 1000, "2026-11-30")!;
    expect(quiet.low).toMatchObject({ negativeOn: addDays(TODAY, 11) });
    expect(quiet.cardLow).toMatchObject({ negativeOn: addDays(TODAY, 7) });
  });

  it("uses the first negative date of the selected line through payday", () => {
    const card: BalanceInput = { ...bal(-4000), id: "card", type: "credit_card" };
    const payday = addDays(TODAY, 3);
    const chart = buildBalanceTimeline(createContext(rows, [own], TODAY), [bal(10000)], [card], [
      { date: payday, name: "Pay", cents: null, source: "income", category: "salary" },
      { date: payday, name: "Bill", cents: -6000, source: "bill", category: "housing" },
    ], 1000, "2026-11-30")!;
    expect(chart.low).toMatchObject({ date: payday, cents: 1000, negativeOn: null, missingIncome: true });
    expect(chart.cardLow).toMatchObject({ date: payday, withCardCents: -3000, negativeOn: payday, missingIncome: true });
  });

  it("names the lowest day from today on, and the same day less the cards' debt", () => {
    const card: BalanceInput = { id: "card", name: "Esimerkki Kortti", type: "credit_card", balanceCents: -150_000, ownerName: null, balanceAt: `${TODAY}T06:00:00Z` };
    const ctx = createContext(rows, [own], TODAY);
    const plain = buildBalanceTimeline(ctx, [bal(200_000)], [], [], 5000, "2026-11-30")!;
    const ahead = plain.days.filter((d) => d.date >= TODAY);
    expect(plain.low!.cents).toBe(Math.min(...ahead.map((d) => d.cents)));
    expect(plain.days.find((d) => d.date === plain.low!.date)!.cents).toBe(plain.low!.cents);
    expect(plain.low!.withCardCents).toBeNull();
    const withCard = buildBalanceTimeline(ctx, [bal(200_000)], [card], [], 5000, "2026-11-30")!;
    expect(withCard.low!.withCardCents).toBe(withCard.low!.cents - 150_000);
    expect(withCard.days.at(-1)!.withCardCents).toBe(withCard.days.at(-1)!.cents - 150_000);
  });

  it("lists the payments of the next 30 days with the pay among them and the payments' sum", () => {
    const { upcoming } = dashboard().front!;
    const payments = upcoming.rows.filter((r) => r.source !== "income");
    expect(payments.length).toBeGreaterThan(0);
    expect(payments.every((r) => (r.cents ?? 0) < 0)).toBe(true);
    expect(upcoming.dueCents).toBe(payments.reduce((sum, r) => sum - (r.cents ?? 0), 0));
    expect(upcoming.rows.filter((r) => r.source === "income")).toMatchObject([{ date: PAYDAY, cents: 300_000 }]);
    expect(upcoming.rows.map((r) => r.date)).toEqual(upcoming.rows.map((r) => r.date).sort());
  });

  it("leaves out what a card is charged for, and a pay after the 30 days or behind its day", () => {
    const data = dashboard();
    const ahead = data.ahead!;
    const row = { date: "2026-11-02", name: "Esimerkki Suoratoisto", category: "subscriptions", cents: -1000, source: "recurring" } as const;
    const front = (upcoming: typeof ahead.upcoming, payday: typeof ahead.payday) => buildFront(createContext(rows, [own], TODAY), { ...ahead, upcoming, payday }, data.overview, data.pace)!.upcoming;
    expect(front([{ ...row, onCard: true }, { ...row, name: "Esimerkki Vuokra" }], null).rows.map((r) => r.name)).toEqual(["Esimerkki Vuokra"]);
    expect(front([row], { ...ahead.payday!, date: "2026-12-10" }).rows.map((r) => r.source)).toEqual(["recurring"]);
    expect(front([row], { ...ahead.payday!, date: "2026-10-20" }).rows.map((r) => r.source)).toEqual(["recurring"]);
  });

  it("counts the pay due today and not booked yet in every day after today, and today's point stays the balance", () => {
    const day = PAYDAY;
    const data = buildDashboard(createContext([...pays(), ...rents()], [own], day), { from: "2026-11-01", to: "2026-11-30" }, [{ ...bal(200_000), balanceAt: `${day}T06:00:00Z` }], NO_INPUTS);
    const days = data.timeline!.days;
    const at = days.findIndex((d) => d.date === day);
    expect(days[at]).toMatchObject({ pay: true, cents: 200_000 });
    expect(days[at + 1]!.cents).toBe(500_000);
    // today's list holds booked rows only
    expect(days[at]!.rows.some((r) => (r.cents ?? 0) > 0)).toBe(false);
    expect(data.timeline!.low!.beforePay).toBe(true);
    // the balance before the pay lands is not the low before the pay: it is looked for from tomorrow
    expect(data.timeline!.low!.date > day).toBe(true);
  });

  it("leaves a transfer between two counted accounts out of the day's rows", () => {
    const joint: Account = { ...own, id: "joint", name: "Yhteistili", iban: "FI21 1234 5600 0007 93" };
    const move = (accountId: string, amountCents: number) => tx({ accountId, bookingDate: TODAY, amountCents, merchant: "Esimerkki Henkilö", category: "transfer", categorySource: "transfer", isTransfer: true });
    const opening = tx({ accountId: joint.id, bookingDate: "2026-09-01", amountCents: 1000, merchant: "Esimerkki Oy", category: "salary" });
    const both = [...rows, opening, move(own.id, -86_100), move(joint.id, 86_100), move(own.id, -5_000)];
    const balances = [bal(200_000), { ...bal(100_000), id: joint.id, name: joint.name }];
    const days = buildBalanceTimeline(createContext(both, [own, joint], TODAY), balances, [], [], 0, "2026-11-30")!.days;
    // the pair is gone; a transfer out to an account the line does not count stays
    expect(days.find((d) => d.date === TODAY)!.rows.map((r) => r.cents)).toEqual([-5000, -4000]);
  });

  it("marks only a salary or a benefit as pay on the line, not a cashback", () => {
    const coming = [
      { date: "2026-10-30", name: "Esimerkki Cashback", cents: 1103, source: "income", category: "reimbursements" },
      { date: "2026-10-31", name: "Esimerkki Oy", cents: 300_000, source: "income", category: "salary" },
    ];
    const days = buildBalanceTimeline(createContext(rows, [own], TODAY), [bal(200_000)], [], coming, 0, "2026-11-30")!.days;
    expect(days.find((d) => d.date === "2026-10-30")).toMatchObject({ pay: false });
    expect(days.find((d) => d.date === "2026-10-31")).toMatchObject({ pay: true });
  });

  it("gives the coming pay one sum on Tulossa, the line and the list of coming rows", () => {
    // a raise in the last four pays: the regular pays after the step are the evidence of the estimate, the series' median is lower
    const varying = [...pays().map((p, i) => ({ ...p, amountCents: i < 4 ? 250_000 : 400_000 })), ...rents(), ...shopping("2026-03-01", 4000)];
    const ctx = createContext(varying, [own], TODAY);
    const data = buildDashboard(ctx, RANGE, [bal(200_000)], NO_INPUTS);
    const usual = data.ahead!.payday!.pay!.usualCents;
    const coming = comingList(ctx, NO_INPUTS).flatMap((p) => p.rows).filter((r) => r.source === "income");
    const tulossa = data.front!.upcoming.rows.find((r) => r.source === "income")!;
    expect(tulossa.cents).toBe(usual);
    expect(coming.map((r) => r.cents)).toEqual(coming.map(() => usual));
    expect(data.timeline!.days.find((d) => d.date === tulossa.date)!.rows.find((r) => (r.cents ?? 0) > 0)!.cents).toBe(usual);
  });

  it("gives the month of the newest row its tiles and a line that ends on that row when the data stops before the running month", () => {
    const fresh = dashboard();
    const stale = buildDashboard(createContext(rows, [own], "2026-12-10"), RANGE, [bal(200_000)], NO_INPUTS);
    expect(stale.running).toBe(false);
    expect(stale.ahead).toBeNull();
    // an ended month's spending is compared with the whole month before it, not with the same days
    expect(stale.front!.month).toEqual({ ...fresh.front!.month, spendChange: { cents: -16_000, month: "2026-09", whole: true } });
    expect(stale.front!.upcoming.rows).toEqual([]);
    expect(stale.timeline!.days.at(-1)).toMatchObject({ date: TODAY, forecast: false, cents: 200_000 });
    expect(stale.timeline!.low).toBeNull();
  });

  it("is null when the range does not include today", () => {
    expect(buildDashboard(createContext(rows, [own], TODAY), { from: "2026-09-01", to: "2026-09-30" }, [bal(200_000)], NO_INPUTS).front).toBeNull();
  });
});
