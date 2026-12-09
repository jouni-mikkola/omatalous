// Decision: do the next months' pays cover their known bills, and by how much
import { css } from "../../css.ts";
import { answerMoney, monthLong, signedMoney } from "../../format.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Card } from "../ui/Card.tsx";

/**
 * Tulevat kuukaudet: the next full months as the bill calendar has them (`home.coming`): each month's pays as one bar and
 * its bills as a bar on the same scale, and what the bills leave as the figure. Bills that are estimated are named.
 * Every figure is a field of the answer; the bars' lengths are their ratio.
 */
export function ComingMonths({ data }: { data: DashboardData }) {
  const coming = data.home.coming;
  if (!coming || coming.length === 0) return null;
  const scale = Math.max(1, ...coming.flatMap((m) => [m.incomeCents, m.billsCents]));
  return (
    <Card className="home-coming-months" title={t("home.ahead_title")} sub={t("home.ahead_sub")}>
      <ul className="cm-list">
        {coming.map((m) => {
          const name = monthLong(m.month).replace(/ \d{4}$/, "");
          const short = m.afterCents !== null && m.afterCents < 0;
          return (
            <li key={m.month} className="cm-month">
              <div className="cm-head">
                <span className="cm-name">{name.replace(/^./u, (c) => c.toLocaleUpperCase())}</span>
                <span className={`cm-after num${short ? " is-short" : ""}`}>{m.afterCents === null ? "–" : signedMoney(m.afterCents)}</span>
              </div>
              <div className="cm-bars" aria-hidden="true">
                <span className="cm-bar cm-bar-in" ref={css({ width: `${(m.incomeCents / scale) * 100}%` })} />
                <span className="cm-bar cm-bar-out" ref={css({ width: `${(m.billsCents / scale) * 100}%` })} />
              </div>
              <p className="cm-line">
                {t("home.ahead_line", { income: answerMoney(m.incomeCents), bills: answerMoney(m.billsCents) })}
                {m.estimateCents > 0 && <span className="cm-est"> · {t("home.ahead_estimate", { sum: answerMoney(m.estimateCents) })}</span>}
              </p>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
