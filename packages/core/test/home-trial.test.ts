import { describe, expect, it } from "vitest";
import { aheadBasis } from "../src/analysis/ahead.ts";
import { createContext } from "../src/analysis/context.ts";
import { paydayOf } from "../src/analysis/runway.ts";
import { addDays, daysBetween, dateIn, fromMonthIndex, monthIndex, weekdayOf } from "../src/dates.ts";
import { breakingStep, movableSteps, trialWalk, usualDailyCents } from "../src/home-trial.ts";
import { lowPoint, plansBeforePayday } from "../src/low-point.ts";
import { runwayOf } from "../src/analysis/runway.ts";
import { billCalendar } from "../src/reports/bill-calendar.ts";
import { type Account, type BalanceInput, type IsoDate, NO_INPUTS, type Transaction } from "../src/types.ts";
import { tx } from "./helpers.ts";

// The trial of the first page's walk, worked by hand. One checking account, today 26.10.2026: the pay of 3 000 € lands
// on the 15th (13.11. when the 15th is a Sunday), the rent of 900 € on the 1st, and with spending a purchase of 40 € a
// day. The payday the walk ends on is 13.11.
const own: Account = { id: "own", name: "Käyttötili", iban: "FI21 1234 5600 0007 85", currency: "EUR", type: "checking" };
const TODAY = "2026-10-26";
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
const rents = (): Transaction[] => Array.from({ length: 8 }, (_, i) => tx({ accountId: own.id, bookingDate: dateIn(fromMonthIndex(monthIndex("2026-03") + i), 1), amountCents: -RENT, merchant: "Sato Oyj", category: "housing" }));
/** A purchase of 40 € every day, and a second one in the months of `more`, so the spending has a range. */
function shopping(more: readonly string[] = []): Transaction[] {
  const rows: Transaction[] = [];
  for (let d: IsoDate = "2026-03-01"; d <= TODAY; d = addDays(d, 1)) {
    rows.push(tx({ accountId: own.id, bookingDate: d, amountCents: -4000, merchant: "Ruokakauppa", category: "groceries" }));
    if (more.includes(d.slice(0, 7))) rows.push(tx({ accountId: own.id, bookingDate: d, amountCents: -4000, merchant: "Kioski", category: "groceries" }));
  }
  return rows;
}

/** The walk to the payday of the rows and the balance, with the headline `runwayOf` gives for it. */
function walkOf(rows: Transaction[], balanceCents: number) {
  const ctx = createContext(rows, [own], TODAY);
  const balances = [bal(balanceCents)];
  const basis = aheadBasis(ctx, balances, NO_INPUTS);
  const days = daysBetween(TODAY, paydayOf(basis.ahead)!.date) + 1;
  const walk = lowPoint(ctx, basis, balances, NO_INPUTS, days);
  const runway = runwayOf(ctx, basis, plansBeforePayday(billCalendar(ctx, NO_INPUTS, balances), basis.ahead));
  if (!walk.known || !runway.known) throw new Error("no figure");
  return { walk, leftCents: runway.leftCents };
}

const withSpending = () => walkOf([...pays(), ...rents(), ...shopping(["2026-07", "2026-08", "2026-09"])], 900_000);

describe("trialWalk", () => {
  it("is the walk to the cent for no change, and for the usual daily level", () => {
    const { walk, leftCents } = withSpending();
    const same = trialWalk(walk, PAYDAY, {});
    expect(same).toMatchObject({ date: walk.date, cents: walk.cents, lowCents: walk.lowCents, highCents: walk.highCents, line: walk.line, steps: walk.steps, leftOnPaydayCents: leftCents });
    expect(usualDailyCents(walk)).toBe(6000);
    expect(trialWalk(walk, PAYDAY, { dailyCents: 6000 })).toEqual(same);
  });

  it("names the first of two tied lowest days among the days of a payment, as lowPoint does, not a quiet day before them", () => {
    const line = [
      { date: "2026-11-01", cents: 700, lowCents: 700, highCents: 700 },
      { date: "2026-11-02", cents: 600, lowCents: 600, highCents: 600 },
      { date: "2026-11-03", cents: 600, lowCents: 600, highCents: 600 },
    ];
    const steps = [{ date: "2026-11-01", payee: "Vuokra", cents: -300, estimate: false, afterCents: 700, rowAfterCents: 700 }];
    const trial = trialWalk({ line, steps, startCents: 1000, spending: [] }, "2026-11-03", {});
    expect(trial).toMatchObject({ date: "2026-11-03", cents: 600, line });
  });

  it("takes the daily spending off a day at a time: 20 € a day instead of 60 € leaves 18 days of 40 € more on the payday", () => {
    const { walk, leftCents } = withSpending();
    const lower = trialWalk(walk, PAYDAY, { dailyCents: 2000 });
    expect(lower.leftOnPaydayCents).toBe(leftCents + 18 * 4000);
    // a day's range moves with it
    const day = lower.line.find((c) => c.date === PAYDAY)!;
    expect(day).toEqual({ date: PAYDAY, cents: leftCents + 18 * 4000, lowCents: walk.line.find((c) => c.date === PAYDAY)!.lowCents + 18 * 4000, highCents: walk.line.find((c) => c.date === PAYDAY)!.highCents + 18 * 4000 });
    expect(trialWalk(walk, PAYDAY, { dailyCents: 9000 }).leftOnPaydayCents).toBe(leftCents - 18 * 3000);
  });

  it("never takes spending below nothing a day", () => {
    const { walk, leftCents } = withSpending();
    // the 18 days of the walk spend 60 € a day on average: none at all gives all of it back
    expect(trialWalk(walk, PAYDAY, { dailyCents: 0 }).leftOnPaydayCents).toBe(leftCents + 18 * 6000);
  });

  it("takes a bill out of the walk when it is moved past the payday: the headline is the one of a household without that bill", () => {
    const { walk } = withSpending();
    const rent = walk.steps.findIndex((s) => s.payee === "Sato Oyj");
    const trial = trialWalk(walk, PAYDAY, { move: { step: rent, to: addDays(PAYDAY, 1) } });
    expect(trial.steps.map((s) => s.payee)).toEqual(["Esimerkki Oy"]);
    expect(trial.leftOnPaydayCents).toBe(walkOf([...pays(), ...shopping(["2026-07", "2026-08", "2026-09"])], 900_000).leftCents);
    // on the payday itself the bill is paid from the pay, outside the walk
    expect(trialWalk(walk, PAYDAY, { move: { step: rent, to: PAYDAY } }).steps).toEqual(trial.steps);
  });

  it("moves a bill to another day of the walk: the step, its balances and the line follow, and the sums still add up", () => {
    const { walk } = withSpending();
    const rent = walk.steps.findIndex((s) => s.payee === "Sato Oyj");
    const trial = trialWalk(walk, PAYDAY, { move: { step: rent, to: "2026-11-05" } });
    expect(trial.steps.map((s) => [s.date, s.payee])).toEqual([["2026-11-05", "Sato Oyj"], ["2026-11-13", "Esimerkki Oy"]]);
    // 9 000 € less 10 days of 60 € to 5.11. opens it at 8 400 €, and the rent takes it to 7 500 €
    expect(trial.steps[0]).toMatchObject({ rowAfterCents: 750_000, afterCents: 750_000 });
    expect(trial.line.filter((c) => c.date === "2026-11-05").map((c) => c.cents)).toEqual([840_000, 750_000]);
    expect(trial.line.filter((c) => c.date === "2026-11-01").map((c) => c.cents)).toEqual([864_000]);
    // moved inside the walk, the payday's figure is the walk's
    expect(trial.leftOnPaydayCents).toBe(walk.line.find((c) => c.date === PAYDAY)!.cents);
  });

  it("names the payment that breaks the line, and the money lasts once it is moved past the payday", () => {
    const { walk } = walkOf([...pays(), ...rents()], 50_000);
    expect(trialWalk(walk, PAYDAY, {}).ends).toEqual({ date: "2026-11-01", payee: "Sato Oyj" });
    const rent = breakingStep(walk, PAYDAY);
    expect(rent).toBe(0);
    const trial = trialWalk(walk, PAYDAY, { move: { step: rent!, to: addDays(PAYDAY, 1) } });
    expect(trial.ends).toBeNull();
    expect(trial).toMatchObject({ cents: 50_000, leftOnPaydayCents: 50_000 });
  });

  it("has no breaking payment while the money lasts, and no usual daily level without spending", () => {
    const { walk } = walkOf([...pays(), ...rents()], 500_000);
    expect(breakingStep(walk, PAYDAY)).toBeNull();
    expect(usualDailyCents(walk)).toBe(0);
  });

  it("lists the payments before the payday as the ones to move, the breaking one among them and no pay", () => {
    const { walk } = walkOf([...pays(), ...rents()], 50_000);
    const movable = movableSteps(walk, PAYDAY);
    expect(movable.map((i) => walk.steps[i]!.payee)).toEqual(["Sato Oyj"]);
    expect(movable).toContain(breakingStep(walk, PAYDAY));
  });

  it("ignores a move of a pay", () => {
    const { walk } = withSpending();
    const pay = walk.steps.findIndex((s) => s.cents > 0);
    expect(trialWalk(walk, PAYDAY, { move: { step: pay, to: "2026-11-05" } }).steps).toEqual(walk.steps);
  });
});
