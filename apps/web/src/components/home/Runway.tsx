// Decision: whether the money lasts the next 30 days: when the pay comes in and which payments take it back out
import { addDays } from "@banking/core";
import { css } from "../../css.ts";
import { answerMoney, dayHeading, dayMonth, signedMoney } from "../../format.ts";
import { t } from "../../text.ts";
import { type RunwayLine, runwayLine, type RunwayStep } from "./runway-line.ts";

/** The days the line spans: the 30 days of `front.upcoming`. */
export const SPAN = 30;
const W = 1000;
const H = 100;
/** The share of the plot's height kept free above the line for the pay's label, and below it. */
const PAD_TOP = 0.34;
const PAD_BOTTOM = 0.08;
/** A named payment stands at least this share of the width from the other named ones. */
const APART = 0.18;
/** Past this share of the width a label hangs to the left of its step, so it stays inside the picture. */
const EDGE = 0.8;

type Input = Parameters<typeof runwayLine>[0];

/**
 * The balance of the next 30 days as a line on the hero: it slopes down to what is left on the payday, jumps by the pay,
 * drops by each bill and runs flat between. A picture of figures the agenda lists, so it is hidden from a screen reader.
 * After the payday only the known payments move the line, which the dashed part and the key say.
 */
export function Runway({ input }: { input: Omit<Input, "span"> }) {
  const line = runwayLine({ ...input, span: SPAN });
  const { today } = input;
  const range = line.high - line.low || 1;
  const x = (day: number) => day / SPAN;
  const y = (cents: number) => PAD_TOP + (1 - (cents - line.low) / range) * (1 - PAD_TOP - PAD_BOTTOM);
  const at = (day: number, cents: number) => `${(x(day) * W).toFixed(1)},${(y(cents) * H).toFixed(1)}`;
  const path = (points: RunwayLine["points"]) => points.map((p, i) => `${i === 0 ? "M" : "L"}${at(p.day, p.cents)}`).join("");
  const estimate = line.points.slice(0, line.estimateEnd + 1);
  const known = line.points.slice(line.estimateEnd);
  const zero = y(0) * H;
  const pay = line.steps.find((s) => s.inCents > 0 && s.day === line.paydayDay);
  const named = namedSteps(line.steps, pay);
  const side = (day: number) => (x(day) > EDGE ? " is-end" : "");
  const end = addDays(today, SPAN);
  return (
    <div className="runway" aria-hidden="true">
      <div className="runway-plot">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
          {line.low < 0 && <line className="runway-zero" x1="0" x2={W} y1={zero} y2={zero} />}
          <path className="runway-area" d={`${path(line.points)}L${at(SPAN, 0)}L${at(0, 0)}Z`} />
          <path className="runway-line is-estimate" d={path(estimate)} />
          <path className="runway-line is-known" d={path(known)} />
        </svg>
        {line.before.map((b, i) => (
          <span key={`${i}:${b.name}`} className="runway-dot" ref={css({ left: `${x(b.day) * 100}%`, top: `${y(b.cents) * 100}%` })} />
        ))}
        {line.steps.map((s) => (
          <span key={s.date} className={`runway-dot${s.inCents > 0 ? " is-in" : ""}`} title={`${dayMonth(s.date)} ${s.names.join(", ")}`} ref={css({ left: `${x(s.day) * 100}%`, top: `${y(s.afterCents) * 100}%` })} />
        ))}
        {pay && (
          <span className={`runway-tag is-pay${side(pay.day)}`} ref={css({ left: `${x(pay.day) * 100}%`, top: `${y(pay.afterCents - pay.outCents) * 100}%` })}>
            {t("home.hero_timeline_pay")} {dayMonth(pay.date)} <b>{signedMoney(pay.inCents)}</b>
          </span>
        )}
        {pay && pay.outCents < 0 && (
          <span className={`runway-tag is-out${side(pay.day)}`} ref={css({ left: `${x(pay.day) * 100}%`, top: `${y(pay.afterCents) * 100}%` })}>
            <b>{signedMoney(pay.outCents)}</b>
          </span>
        )}
        {named.map((s) => (
          <span key={s.date} className={`runway-tag is-out${side(s.day)}`} ref={css({ left: `${x(s.day) * 100}%`, top: `${y(s.afterCents) * 100}%` })}>
            <b>{answerMoney(s.outCents)}</b> {dayMonth(s.date)}
          </span>
        ))}
      </div>
      <div className="runway-axis">
        <span>{dayHeading(today, today)}</span>
        <span>{dayHeading(end, today)}</span>
      </div>
      <p className="runway-key">
        <span className="is-estimate">{t("home.runway_estimate")}</span>
        <span className="is-known">{t("home.runway_known")}</span>
      </p>
    </div>
  );
}

/** The largest later steps that stand clear of the payday's step and of each other: the picture names a few, the agenda lists all. */
function namedSteps(steps: readonly RunwayStep[], pay: RunwayStep | undefined): RunwayStep[] {
  const named: RunwayStep[] = [];
  const clear = (s: RunwayStep) => [pay, ...named].every((n) => !n || Math.abs(n.day - s.day) / SPAN >= APART);
  for (const s of [...steps].filter((s) => s.outCents < 0 && s !== pay && s.inCents === 0).sort((a, b) => a.outCents - b.outCents)) {
    if (named.length === 2) break;
    if (clear(s)) named.push(s);
  }
  return named;
}
