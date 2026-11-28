import { addDays, breakingStep, type Trial, trialWalk, usualDailyCents } from "@banking/core";
import type { KnownLowPoint } from "../../charts/forms/BalanceSteps.tsx";

/** What the household has chosen to try on the line to the payday. Nothing is stored: a reload is the real line. */
export interface TrialChoice {
  moved: boolean;
  /** The daily spending picked, in whole euros; null while the slider stands at the usual. */
  dailyEuros: number | null;
}

export const NO_TRIAL: TrialChoice = { moved: false, dailyEuros: null };

/** The levers that are real for this walk: the bill that breaks the line, and the usual daily spending when the walk takes some off. */
export interface Levers {
  bill: { step: number; payee: string; cents: number } | null;
  /** The usual daily spending in whole euros, 0 when the walk takes none off. */
  usualEuros: number;
}

export function leversOf(low: KnownLowPoint, payday: string | null): Levers | null {
  const step = payday !== null && low.line[low.line.length - 1]!.date === payday ? breakingStep(low, payday) : null;
  const bill = step === null ? null : { step, payee: low.steps[step]!.payee, cents: -low.steps[step]!.cents };
  const usualEuros = Math.round(usualDailyCents(low) / 100);
  return bill === null && usualEuros === 0 ? null : { bill, usualEuros };
}

/** The walk with the choice made, or null while the choice leaves the real line as it is. */
export function trialOf(low: KnownLowPoint, payday: string | null, choice: TrialChoice, levers: Levers | null): Trial | null {
  if (payday === null || levers === null) return null;
  const move = choice.moved && levers.bill ? { step: levers.bill.step, to: addDays(payday, 1) } : undefined;
  const daily = levers.usualEuros > 0 && choice.dailyEuros !== null && choice.dailyEuros !== levers.usualEuros ? choice.dailyEuros * 100 : undefined;
  return move || daily !== undefined ? trialWalk(low, payday, { move, dailyCents: daily }) : null;
}
