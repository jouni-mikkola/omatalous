import { answerMoney } from "../../format.ts";

/** How far a clipped column runs past the end of the plot. */
const CAP_OVERSHOOT = 6;

/** The sum written at a clipped column: whole euros ("21 000 €"), and without the € from 10 000 on a narrow chart, where the axis names the unit. */
export function capSum(cents: number, narrow: boolean): string {
  const size = Math.abs(cents);
  const text = answerMoney(cents);
  return narrow && size >= 1_000_000 ? text.replace(/\s?€$/, "") : text;
}

/** `y` kept inside the plot and the overshoot past each end, where a clipped column stops. */
export function capY(y: number, innerH: number): number {
  return Math.min(innerH + CAP_OVERSHOOT, Math.max(-CAP_OVERSHOOT, y));
}
