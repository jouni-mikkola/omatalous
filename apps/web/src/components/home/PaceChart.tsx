// Decision: is this month's spending running ahead of last month's, and where does it end if it goes on so
import { css } from "../../css.ts";
import { answerMoney, monthLong, signedMoney } from "../../format.ts";
import { hashOf } from "../../routes.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Card } from "../ui/Card.tsx";
import { Figure } from "../Figure.tsx";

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
 * (`pace.previous.curve`) and the band the month ends in if it goes on as it has (`pace.projection`). Three figures over
 * it say the same in words: spent so far, last month by the same day, and the month's end. The chart is a picture of
 * those figures, hidden from a screen reader; every number is a field of the answer.
 */
export function PaceChart({ data, today }: { data: DashboardData; today: string }) {
  const { pace } = data;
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
  const line = (values: readonly number[], from = 1) => values.map((v, i) => `${i === 0 ? "M" : "L"}${x(from + i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const area = (values: readonly number[]) => `${line(values)}L${x(values.length).toFixed(1)},${y(0)}L${x(1)},${y(0)}Z`;
  const band = proj ? `${line(proj.high, proj.fromDay)}${[...proj.low].reverse().map((v, i) => `L${x(proj.fromDay + proj.low.length - 1 - i).toFixed(1)},${y(v).toFixed(1)}`).join("")}Z` : null;
  const ticks = Array.from({ length: Math.round(ceiling / step) + 1 }, (_, i) => i * step);
  const day = current.length;
  const prevToday = pace.previous?.toToday ?? null;
  const sameDay = pace.previous !== null && pace.previous.day === day;
  const change = sameDay && prevToday !== null ? current[day - 1]! - prevToday : null;
  const end = proj ? { low: proj.low.at(-1)!, high: proj.high.at(-1)! } : null;
  const previousName = pace.previous ? monthLong(pace.previous.month).replace(/ \d{4}$/, "") : "";
  const dayTicks = [1, 8, 15, 22, days];
  const href = hashOf({ page: "reports", params: new URLSearchParams({ q: "menot" }) });
  return (
    <Card className="home-pace" title={t("home.pace_title")} sub={t("home.pace_sub")} action={<a href={href}>{t("home.categories_link")}</a>}>
      <div className="pace-figs">
        <div className="pace-fig is-now">
          <span className="kicker">{t("home.pace_now", { day: String(day) })}</span>
          <Figure text={answerMoney(current[day - 1]!)} size="l" />
        </div>
        {prevToday !== null && (
          <div className="pace-fig">
            <span className="kicker">{t("home.pace_previous", { month: previousName })}</span>
            <span className="pace-fig-row">
              <Figure text={answerMoney(prevToday)} size="m" />
              {change !== null && Math.abs(change) >= 100 && <span className={`delta ${change > 0 ? "delta-bad" : "delta-good"}`}>{signedMoney(change)}</span>}
            </span>
          </div>
        )}
        {end && (
          <div className="pace-fig">
            <span className="kicker">{t("home.pace_end")}</span>
            <Figure text={`${answerMoney(end.low).replace(/\s*€$/, "")}–${answerMoney(end.high)}`} size="m" />
          </div>
        )}
        {pace.previous && (
          <div className="pace-fig">
            <span className="kicker">{t("home.pace_previous_whole", { month: previousName })}</span>
            <Figure text={answerMoney(previous.at(-1) ?? 0)} size="m" />
          </div>
        )}
      </div>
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
      <ul className="pace-key" aria-hidden="true">
        <li className="is-now">{monthLong(today.slice(0, 7)).replace(/ \d{4}$/, "")}</li>
        {previous.length > 1 && <li className="is-prev">{previousName}</li>}
        {band && <li className="is-band">{t("home.pace_band")}</li>}
      </ul>
    </Card>
  );
}
