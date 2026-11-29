// Decision: is the household spending more than it earns month after month, and what has paid the difference
import { MonthBars } from "../../charts/MonthBars.tsx";
import { answerMoney, signedMoney } from "../../format.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Tiles } from "../Tiles.tsx";

type Overview = DashboardData["overview"];
type Complete = NonNullable<Overview["completeTotals"]>;

/** A trend needs this many complete months; under it a month or two says nothing of the direction. */
const MIN_MONTHS = 3;

/** The average spending of the complete months: their total over their count, rounded as core rounds the average income and difference. */
const averageSpendCents = (complete: Complete) => Math.round(complete.spendCents / complete.months);

/**
 * The sentence of the section: the complete months' average income and spending, the average difference and, when the
 * months took more than the income, what paid it. The figures are fields of `completeTotals` and `gap`.
 */
export function directionText(complete: Complete, gap: Overview["gap"]): string {
  const parts = [
    t("home.econ_months", { count: complete.months, income: answerMoney(complete.averageIncomeCents), spend: answerMoney(averageSpendCents(complete)) }),
    ...(complete.averageNetCents < 0 ? [t("home.econ_over", { sum: answerMoney(-complete.averageNetCents) })] : complete.averageNetCents > 0 ? [t("home.econ_under", { sum: answerMoney(complete.averageNetCents) })] : []),
  ];
  if (gap) {
    const paid = [
      ...(gap.creditCents > 0 ? [t("home.econ_by_credit", { sum: answerMoney(gap.creditCents) })] : []),
      ...(gap.savingsCents > 0 ? [t("home.econ_by_savings", { sum: answerMoney(gap.savingsCents) })] : []),
      ...(gap.accountsCents > 0 ? [t("home.econ_by_accounts", { sum: answerMoney(gap.accountsCents) })] : []),
    ];
    parts.push(t("home.econ_gap", { gap: answerMoney(gap.gapCents) }) + (paid.length ? ` ${t("home.econ_paid", { parts: paid.join(", ") })}` : ""));
  }
  return parts.join(" ");
}

/** Talouden suunta: the sentence, the three monthly figures and the twelve months as bars. Nothing under three complete months. */
export function Direction({ data, today }: { data: DashboardData; today: string }) {
  const { overview } = data;
  const complete = overview.completeTotals;
  if (!complete || complete.months < MIN_MONTHS) return null;
  return (
    <section className="card home-econ" aria-labelledby="home-econ-h">
      <h2 id="home-econ-h">{t("home.econ_title")}</h2>
      <p className="home-econ-text">{directionText(complete, overview.gap)}</p>
      <Tiles
        items={[
          { label: t("home.econ_income_avg"), figure: answerMoney(complete.averageIncomeCents) },
          { label: t("home.econ_spend_avg"), figure: answerMoney(averageSpendCents(complete)) },
          { label: t("home.econ_net_avg"), figure: signedMoney(complete.averageNetCents), tone: complete.averageNetCents < 0 ? "bad" : "good" },
        ]}
      />
      <MonthBars overview={overview} today={today} />
    </section>
  );
}
