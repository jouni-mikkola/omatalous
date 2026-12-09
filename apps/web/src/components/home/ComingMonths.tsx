// Decision: do the next months' pays cover their known bills, and by how much
import { css } from "../../css.ts";
import { answerMoney, monthLong, signedMoney } from "../../format.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Chip } from "../ui/Chip.tsx";
import { Panel } from "../ui/Panel.tsx";

/**
 * Tulevat kuukaudet: the next full months as the bill calendar has them (`home.coming`): each month's pays as one bar and
 * its bills as a bar on the same scale, each with its sum at the end, and what the bills leave as a chip. The part of the
 * bills that is estimated is hatched. Every figure is a field of the answer; the bars' lengths are their ratio.
 */
export function ComingMonths({ data }: { data: DashboardData }) {
  const coming = data.home.coming;
  if (!coming || coming.length === 0) return null;
  const scale = Math.max(1, ...coming.flatMap((m) => [m.incomeCents, m.billsCents]));
  const share = (cents: number) => `${(cents / scale) * 100}%`;
  return (
    <Panel tone="sand" className="home-coming-months" title={t("home.ahead_title")} finding={data.home.findings.coming}>
      <ul className="cm-list">
        {coming.map((m) => {
          const name = monthLong(m.month).replace(/ \d{4}$/, "");
          const short = m.afterCents !== null && m.afterCents < 0;
          return (
            <li key={m.month} className="cm-month">
              <div className="cm-head">
                <span className="cm-name">{name.replace(/^./u, (c) => c.toLocaleUpperCase())}</span>
                {m.afterCents !== null && <Chip tone={short ? "bad" : "good"}>{signedMoney(m.afterCents)}</Chip>}
              </div>
              <div className="cm-bars">
                <span className="cm-label">{t("home.ahead_income")}</span>
                <span className="cm-track" aria-hidden="true">
                  <span className="cm-bar cm-bar-in" ref={css({ width: share(m.incomeCents) })} />
                </span>
                <span className="cm-sum num">{answerMoney(m.incomeCents)}</span>
                <span className="cm-label">{t("home.ahead_bills")}</span>
                <span className="cm-track" aria-hidden="true">
                  <span className="cm-bar cm-bar-out" ref={css({ width: share(m.billsCents) })}>
                    {m.estimateCents > 0 && <span className="cm-bar-est" ref={css({ width: `${(m.estimateCents / m.billsCents) * 100}%` })} />}
                  </span>
                </span>
                <span className="cm-sum num">
                  {answerMoney(m.billsCents)}
                  {m.estimateCents > 0 && <span className="sr-only">{`, ${t("home.ahead_estimate", { sum: answerMoney(m.estimateCents) })}`}</span>}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      {coming.some((m) => m.estimateCents > 0) && <p className="cm-key">{t("home.ahead_estimate_key")}</p>}
    </Panel>
  );
}
