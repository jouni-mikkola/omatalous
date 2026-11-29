import { answerMoney } from "../../format.ts";

/** How far a clipped column runs past the end of the plot. */
export const CAP_OVERSHOOT = 6;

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

/** The two-stroke break across a clipped column, `end` being the y of its cut end and `dir` -1 for a top end, 1 for a bottom one. */
export function CapBreak({ x, width, end, dir }: { x: number; width: number; end: number; dir: -1 | 1 }) {
  const at = (n: number) => end - dir * n;
  return <path className="cap-break" d={`M${x - 1},${at(10)}L${x + width + 1},${at(14)}M${x - 1},${at(15)}L${x + width + 1},${at(19)}`} />;
}

/** The sum of a clipped column: above a top end, in the margin; inside a bottom end, above its break, since the month names stand under the plot. */
export function CapSum({ x, end, dir, anchor = "middle", text }: { x: number; end: number; dir: -1 | 1; anchor?: "start" | "middle" | "end"; text: string }) {
  return (
    <text className="cap-sum" x={x} y={dir === -1 ? end - 4 : end - 24} textAnchor={anchor}>
      {text}
    </text>
  );
}
