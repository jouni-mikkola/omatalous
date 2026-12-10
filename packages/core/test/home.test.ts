import { describe, expect, it } from "vitest";
import { contextOf, demoHousehold } from "../../../tools/findings/households.ts";
import { createContext } from "../src/analysis/context.ts";
import { buildBalanceTimeline } from "../src/analysis/balance-timeline.ts";
import { comingList } from "../src/analysis/coming.ts";
import { buildDashboard } from "../src/analysis/dashboard.ts";
import { expectedEveryday } from "../src/analysis/expected.ts";
import { formatEur } from "../src/analysis/format.ts";
import { buildFront } from "../src/front.ts";
import { addDays, dateIn, daysBetween, fromMonthIndex, monthIndex, weekdayOf } from "../src/dates.ts";
import { type Account, type BalanceInput, type IsoDate, NO_INPUTS, type Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

// What Yhteenveto says in its five blocks, as the dashboard's `home`: one household that earns 3 000 € on the 15th, pays
// 900 € rent and buys for 40 € a day, and the same with the days of October dearer.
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
const homeOf = (rows: Transaction[], balanceCents = 200_000) => buildDashboard(createContext(rows, [own], TODAY), RANGE, [bal(balanceCents)], NO_INPUTS).home;

describe("home.runway", () => {
  const rows = [...pays(), ...rents(), ...shopping("2026-03-01", 4000)];

  it("is the balance less the payments, spread over the days to the payday", () => {
    const { runway } = homeOf(rows);
    expect(runway!.payday).toEqual({ date: PAYDAY, name: "Esimerkki Oy" });
    const { sum } = runway!;
    expect(sum!.balanceCents).toBe(200_000);
    expect(sum!.cardDebtCents).toBe(0);
    expect(sum!.balanceCents - sum!.paymentsCents - sum!.cardDebtCents).toBe(sum!.freeCents);
    const days = daysBetween(TODAY, PAYDAY);
    expect(runway!.days).toBe(days);
    expect(runway!.everydayPerDayCents).toBeGreaterThan(0);
  });

  it("leaves on the payday the free sum less what the counted accounts pay; with no card that is days times the everyday spending a day", () => {
    const { runway } = homeOf(rows);
    const left = runway!.leftOnPayday;
    if (!left.known) throw new Error("no runway");
    expect(runway!.everydayPerDayCents).toBeGreaterThan(0);
    expect(left.freeCents - left.everydayCents - left.billedCents).toBe(left.leftCents);
    // rounded to a whole cent a day, so the days off by half a cent each at most
    expect(Math.abs(left.freeCents - runway!.days! * runway!.everydayPerDayCents - left.leftCents)).toBeLessThanOrEqual(runway!.days! / 2);
  });

  it("states the usual month's everyday spending over its days for the demo household, whose purchases go on a card", () => {
    const h = demoHousehold("2026-11-11");
    const ctx = contextOf(h);
    const { runway } = buildDashboard(ctx, { from: "2026-11-01", to: "2026-11-30" }, h.balances, h.inputs).home;
    // the usual November: what the base months spent outside their bill series, on the card as well
    const month = expectedEveryday(ctx, "2026-11-01", "2026-11-30");
    if (typeof month === "string") throw new Error(month);
    const perDay = Math.round(month.cents / 30);
    // tens of euros a day, not the euro a day that leaves the checking account itself
    expect(perDay).toBeGreaterThan(3000);
    expect(runway!.leftOnPayday.known).toBe(true);
    expect(runway!.everydayPerDayCents).toBe(perDay);
    expect(formatEur(runway!.everydayPerDayCents, false, "fi").replace(/\s/g, " ")).toBe("50 €");
  });

  it("says short when the payments are more than the balance", () => {
    const { runway } = homeOf(rows, 10_000);
    expect(runway!.sum!.freeCents).toBeLessThan(0);
    expect(runway!.verdict).toBe("short");
  });

  it("says enough when the lower end of the payday's range stays above zero", () => {
    const { runway } = homeOf(rows, 900_000);
    expect(runway!.verdict).toBe("enough");
  });

  it("does not say enough when the payday or the everyday spending is not known: the payments are covered and that is all", () => {
    const { runway } = homeOf([...rents(), ...shopping("2026-03-01", 4000)], 900_000);
    expect(runway!.leftOnPayday.known).toBe(false);
    expect(runway!.sum!.freeCents).toBeGreaterThan(0);
    expect(runway!.verdict).toBe("covered");
  });

  it("is not told for a range that does not include today", () => {
    const home = buildDashboard(createContext(rows, [own], TODAY), { from: "2026-09-01", to: "2026-09-30" }, [bal(200_000)], NO_INPUTS).home;
    expect(home.runway).toBeNull();
  });
});

describe("home.pace", () => {
  const steady = [...pays(), ...rents(), ...shopping("2026-03-01", 4000)];
  const dear = [...pays(), ...rents(), ...shopping("2026-03-01", 4000, 6000)];

  it("sets the month so far against the expected month and says where it stands", () => {
    const { pace } = homeOf(dear);
    expect(pace!.month).toBe("2026-10");
    expect(pace!.day).toBe(26);
    expect(pace!.diffCents).toBe(pace!.spentCents - pace!.expectedCents);
    expect(pace!.position).toBe("above");
    expect(pace!.lowCents).toBeLessThanOrEqual(pace!.highCents);
  });

  it("gives the month's end as one point inside the quartile range", () => {
    for (const rows of [dear, steady]) {
      const dash = buildDashboard(createContext(rows, [own], TODAY), RANGE, [bal(200_000)], NO_INPUTS);
      const end = dash.home.pace!.end!;
      expect(end.pointCents).toBe(dash.pace.currentTotal + dash.pace.expected!.curve.at(-1)! - dash.pace.expected!.toToday);
      expect(end.pointCents).toBeGreaterThanOrEqual(end.lowCents);
      expect(end.pointCents).toBeLessThanOrEqual(end.highCents);
    }
  });

  it("is quiet when the month goes as expected", () => {
    const { pace } = homeOf(steady);
    expect(pace!.position).toBe("within");
  });

  it("has no expected month when the history is too short", () => {
    const home = homeOf([...pays().slice(-2), ...shopping("2026-10-01", 4000)]);
    expect(home.pace).toBeNull();
  });
});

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

  it("draws the balance as a line a day: walked back to today's balance, then moved by the coming rows and the day's everyday spending", () => {
    const data = dashboard();
    const days = data.timeline!.days;
    const today = days.findIndex((d) => d.date === TODAY);
    expect(days[today]).toMatchObject({ forecast: false, cents: data.ahead!.balance!.startCents });
    expect(days.slice(0, today + 1).every((d) => !d.forecast)).toBe(true);
    expect(days.slice(today + 1).length).toBeGreaterThanOrEqual(30);
    expect(days.slice(today + 1).every((d) => d.forecast)).toBe(true);
    // the line reaches the pay after the next one and rises on it
    const pays = days.filter((d) => d.forecast && d.pay);
    expect(pays).toHaveLength(2);
    expect(days.at(-1)).toBe(pays[1]);
    expect(days.at(-1)!.cents).toBeGreaterThan(days.at(-2)!.cents);
    // the coming pay is a mark on its day and moves the line up by its sum less that day's everyday spending
    const payIndex = days.findIndex((d) => d.date === PAYDAY);
    expect(days[payIndex]).toMatchObject({ pay: true, forecast: true });
    expect(days[payIndex]!.rows[0]).toMatchObject({ cents: 300_000 });
    expect(days[payIndex]!.cents).toBeGreaterThan(days[payIndex - 1]!.cents + 200_000);
    expect(days.map((d) => d.date)).toEqual([...days.map((d) => d.date)].sort());
  });

  it("names the lowest day from today on, and the same day less the cards' debt", () => {
    const card: BalanceInput = { id: "card", name: "Esimerkki Kortti", type: "credit_card", balanceCents: -150_000, ownerName: null, balanceAt: `${TODAY}T06:00:00Z` };
    const ctx = createContext(rows, [own], TODAY);
    const plain = buildBalanceTimeline(ctx, [bal(200_000)], [], [], 5000, "2026-11-30")!;
    const ahead = plain.days.filter((d) => d.date >= TODAY);
    expect(plain.low.cents).toBe(Math.min(...ahead.map((d) => d.cents)));
    expect(plain.days.find((d) => d.date === plain.low.date)!.cents).toBe(plain.low.cents);
    expect(plain.low.withCardCents).toBeNull();
    const withCard = buildBalanceTimeline(ctx, [bal(200_000)], [card], [], 5000, "2026-11-30")!;
    expect(withCard.low.withCardCents).toBe(withCard.low.cents - 150_000);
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
    // the balance before the pay lands is not the low before the pay: it is looked for from tomorrow
    expect(data.timeline!.low.date > day).toBe(true);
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

  it("is null when the range does not include today", () => {
    expect(buildDashboard(createContext(rows, [own], TODAY), { from: "2026-09-01", to: "2026-09-30" }, [bal(200_000)], NO_INPUTS).front).toBeNull();
  });
});
