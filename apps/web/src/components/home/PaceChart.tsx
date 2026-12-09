// Decision: is this month's spending running ahead of last month's, and where does it end if it goes on so
import { polyline } from "../../charts/kit/path.ts";
import { css } from "../../css.ts";
import { answerMoney, monthLong } from "../../format.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";

const W = 720;
const H = 220;
const PAD_TOP = 8;
const PAD_BOTTOM = 4;

/** A round step for three or four gridlines under `top`. */
function stepOf(top: number): number {
  const raw = top / 3;
  const mag = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
}

/**
 * Kulutustahti: the month's spending day by day as a running sum (`pace.current`), last month's by its days under it
 * (`pace.previous.curve`) and the band the month ends in if it goes on as it has (`pace.projection`). The figures over
 * it are the month panel's; the chart is a picture of them, hidden from a screen reader, and every number is a field of
 * the answer.
 */
export function PaceChart({ pace, today }: { pace: DashboardData["pace"]; today: string }) {
  const current = pace.current.filter((v): v is number => v !== null);
  if (current.length < 2) return null;
  const days = pace.daysInMonth;
  const previous = pace.previous?.curve ?? [];
  const proj = pace.projection;
  const top = Math.max(1, ...current, ...previous, ...(proj?.high ?? []));
  const step = stepOf(top);
  const ceiling = Math.ceil(top / step) * step;
  const x = (day: number) => ((day - 1) / (days - 1)) * W;
  const y = (cents: number) => PAD_TOP + (1 - cents / ceiling) * (H - PAD_TOP - PAD_BOTTOM);
  const line = (values: readonly number[], from = 1) => polyline(values.map((v, i) => [x(from + i), y(v)]));
  const area = (values: readonly number[]) => `${line(values)}L${x(values.length).toFixed(1)},${y(0)}L${x(1)},${y(0)}Z`;
  const band = proj ? `${polyline([...proj.high.map((v, i): [number, number] => [x(proj.fromDay + i), y(v)]), ...[...proj.low].reverse().map((v, i): [number, number] => [x(proj.fromDay + proj.low.length - 1 - i), y(v)])])}Z` : null;
  const ticks = Array.from({ length: Math.round(ceiling / step) + 1 }, (_, i) => i * step);
  const day = current.length;
  const previousName = pace.previous ? monthLong(pace.previous.month).replace(/ \d{4}$/, "") : "";
  // today's tick replaces the ones within three days of it, so two labels never overlap
  const dayTicks = [...[1, 8, 15, 22, days].filter((d) => Math.abs(d - day) >= 4), day].filter((d, i, all) => all.indexOf(d) === i).sort((a, b) => a - b);
  return (
    <>
      <div className="pace-chart" aria-hidden="true">
        <div className="pace-y">
          {ticks.map((v) => (
            <span key={v} ref={css({ top: `${(y(v) / H) * 100}%` })}>
              {answerMoney(v)}
            </span>
          ))}
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
          {ticks.map((v) => (
            <line key={v} className="pace-grid" x1="0" x2={W} y1={y(v)} y2={y(v)} />
          ))}
          {band && <path className="pace-band" d={band} />}
          {previous.length > 1 && <path className="pace-prev" d={line(previous)} />}
          <path className="pace-area" d={area(current)} />
          <path className="pace-now" d={line(current)} />
          <line className="pace-today" x1={x(day)} x2={x(day)} y1={PAD_TOP} y2={H - PAD_BOTTOM} />
        </svg>
        <span className="pace-dot" ref={css({ left: `${(x(day) / W) * 100}%`, top: `${(y(current[day - 1]!) / H) * 100}%` })} />
        <div className="pace-x">
          {dayTicks.map((d) => (
            <span key={d} ref={css({ left: `${(x(d) / W) * 100}%` })}>
              {d === day ? t("home.pace_today") : `${d}.`}
            </span>
          ))}
        </div>
      </div>
      <ul className="pace-key">
        <li className="is-now">{monthLong(today.slice(0, 7)).replace(/ \d{4}$/, "")}</li>
        {previous.length > 1 && <li className="is-prev">{t("home.pace_previous_key", { month: previousName, sum: answerMoney(previous.at(-1) ?? 0) })}</li>}
        {band && <li className="is-band">{t("home.pace_band")}</li>}
      </ul>
    </>
  );
}
