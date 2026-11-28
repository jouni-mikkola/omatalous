import { addDays, breakingStep, movableSteps, TRIAL_DAILY_FLOOR_CENTS, type Trial, trialWalk, usualDailyCents } from "@banking/core";
import type { KnownLowPoint } from "../../charts/forms/BalanceSteps.tsx";

/**
 * What the household has chosen to try on the line to the payday. Nothing is stored: a reload is the real line.
 * `bill` is a payment of the real walk (its index in `steps`) and `to` the day it is tried on; null while it stays.
 */
export interface TrialChoice {
  bill: number | null;
  to: string | null;
  /** The daily spending picked, in whole euros; null while the slider stands at the usual. */
  dailyEuros: number | null;
}

export const NO_TRIAL: TrialChoice = { bill: null, to: null, dailyEuros: null };

/** The levers that are real for this walk: the bills that can move, the one that breaks the line first, and the usual daily spending when the walk takes some off. */
export interface Levers {
  payday: string;
  /** The payments before the payday, each by its index in the walk's `steps`, with its day and sum. */
  bills: { step: number; payee: string; cents: number; date: string }[];
  /** The step of the bill that breaks the line, null while the money lasts. */
  breaking: number | null;
  /** The usual daily spending in whole euros, 0 when the walk takes none off. */
  usualEuros: number;
}

export function leversOf(low: KnownLowPoint, payday: string | null): Levers | null {
  const ends = payday !== null && low.line[low.line.length - 1]!.date === payday;
  const bills = ends ? movableSteps(low, payday).map((step) => ({ step, payee: low.steps[step]!.payee, cents: -low.steps[step]!.cents, date: low.steps[step]!.date })) : [];
  // a usual spending under the floor is no level to try: the slider would start at a figure nobody lives at
  const usualCents = usualDailyCents(low);
  const usualEuros = usualCents >= TRIAL_DAILY_FLOOR_CENTS ? Math.round(usualCents / 100) : 0;
  return payday === null || (bills.length === 0 && usualEuros === 0) ? null : { payday, bills, breaking: ends ? breakingStep(low, payday) : null, usualEuros };
}

/** The bill the lever row names: the one picked, else the one that breaks the line. */
export function shownBill(levers: Levers, choice: TrialChoice): Levers["bills"][number] | null {
  const step = choice.bill ?? levers.breaking;
  return levers.bills.find((b) => b.step === step) ?? null;
}

/** The day the shown bill is tried on: its own day until a day is picked. */
export function tryDay(bill: Levers["bills"][number], choice: TrialChoice): string {
  return choice.bill === bill.step && choice.to !== null ? choice.to : bill.date;
}

/** The walk with the choice made, or null while the choice leaves the real line as it is. */
export function trialOf(low: KnownLowPoint, payday: string | null, choice: TrialChoice, levers: Levers | null): Trial | null {
  if (payday === null || levers === null) return null;
  const bill = shownBill(levers, choice);
  const move = bill && choice.bill === bill.step && choice.to !== null && choice.to !== bill.date ? { step: bill.step, to: choice.to } : undefined;
  const daily = levers.usualEuros > 0 && choice.dailyEuros !== null && choice.dailyEuros !== levers.usualEuros ? choice.dailyEuros * 100 : undefined;
  return move || daily !== undefined ? trialWalk(low, payday, { move, dailyCents: daily }) : null;
}

/** The day after the payday: the bill tried there is paid from the pay and leaves the walk. */
export const afterPayday = (payday: string) => addDays(payday, 1);

/**
 * Which payment of the real walk each payment on the picture is, in the picture's order: the moved bill stands on its new
 * day, the others on their own. Null for one that is not a bill to move.
 */
export function realSteps(real: KnownLowPoint["steps"], shown: KnownLowPoint["steps"], choice: TrialChoice, levers: Levers): (number | null)[] {
  const movable = new Set(levers.bills.map((b) => b.step));
  const bill = shownBill(levers, choice);
  const moved = bill && choice.bill === bill.step && choice.to !== null && choice.to !== bill.date ? bill : null;
  const used = new Set<number>();
  return shown.map((s) => {
    if (moved && !used.has(moved.step) && s.date === choice.to && s.payee === moved.payee && -s.cents === moved.cents) {
      used.add(moved.step);
      return moved.step;
    }
    const i = real.findIndex((r, k) => k !== moved?.step && !used.has(k) && r.date === s.date && r.payee === s.payee && r.cents === s.cents);
    if (i < 0) return null;
    used.add(i);
    return movable.has(i) ? i : null;
  });
}
