// Decision: whether the household lives within its income over a long run, not just this month
import { css } from "../../css.ts";
import { answerMoney, signedMoney } from "../../format.ts";
import { t, tn } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Card } from "../ui/Card.tsx";
import { Figure } from "../Figure.tsx";

/**
 * Kuukausi keskimäärin: the complete months' regular month (`overview.completeTotals`): the average income, the average
 * spending without the large purchases, and what that leaves as the figure. The large purchases (a car) are named apart
 * with what they made of the average, so one purchase does not read as every month's overspend. The bars' lengths are
 * the ratio of the two sums.
 */
export function AverageMonth({ data }: { data: DashboardData }) {
  const totals = data.overview.completeTotals;
  if (!totals || totals.months < 2) return null;
  const { averageIncomeCents: income, averageNetCents } = totals;
  // a server older than the web sends no large purchases: then the regular month is the whole average
  const largeCents = totals.largeCents ?? 0;
  const spend = totals.averageRegularSpendCents ?? totals.averageSpendCents;
  const net = totals.averageRegularNetCents ?? averageNetCents;
  const scale = Math.max(1, income, spend);
  const short = net < 0;
  return (
    <Card className="home-average" title={t("home.avg_title")} sub={tn(totals.months, "home.avg_months_one", "home.avg_months_many")}>
      <p className={`avg-fig${short ? " is-short" : " is-ok"}`}>
        <span className="kicker">{t("home.avg_net")}</span>
        <Figure text={signedMoney(net)} size="l" />
      </p>
      <dl className="avg-bars">
        <div>
          <dt>{t("home.avg_income")}</dt>
          <dd>
            <span className="avg-bar avg-bar-in" ref={css({ width: `${(income / scale) * 100}%` })} />
            <span className="num">{answerMoney(income)}</span>
          </dd>
        </div>
        <div>
          <dt>{t("home.avg_spend")}</dt>
          <dd>
            <span className="avg-bar avg-bar-out" ref={css({ width: `${(spend / scale) * 100}%` })} />
            <span className="num">{answerMoney(spend)}</span>
          </dd>
        </div>
      </dl>
      <p className="avg-line">{t(short ? "home.avg_short" : "home.avg_ok", { sum: answerMoney(Math.abs(net)) })}</p>
      {largeCents > 0 && (
        <p className="avg-large">
          <span>{t("home.avg_large", { sum: answerMoney(largeCents) })}</span>
          <span className="avg-large-with">{t("home.avg_with_large", { sum: signedMoney(averageNetCents) })}</span>
        </p>
      )}
    </Card>
  );
}
