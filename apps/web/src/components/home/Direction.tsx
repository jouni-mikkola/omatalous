// Decision: is the household spending more than it earns, month after month, and what has paid the difference
import { MonthBars } from "../../charts/MonthBars.tsx";
import { answerMoney, oneDecimal, rowMoney, signedMoney } from "../../format.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Figure } from "../Figure.tsx";
import { ChartWithTable } from "../table/selection.tsx";
import { Table } from "../table/Table.tsx";
import { type Month, monthColumns } from "../table/month-columns.ts";

/**
 * Talouden suunta: what the complete months of the last year came to, as a month's average of income, spending and the
 * difference of the two (`overview.completeTotals`), what paid the difference (`overview.gap`), the buffer the accounts hold
 * (`home.direction`, negative when the card debt and the bills exceed the money on the accounts) and the twelve months as bars.
 * Every figure is a field of the answer; nothing is added up here.
 */
export function Direction({ data, today }: { data: DashboardData; today: string }) {
  const { overview } = data;
  const complete = overview.completeTotals;
  if (!complete) return null;
  const { gap } = overview;
  const { bufferMonths } = data.home.direction;
  const sources = gap
    ? [
        { key: "credit", label: t("home.direction_credit"), cents: gap.creditCents },
        { key: "savings", label: t("home.direction_savings"), cents: gap.savingsCents },
        { key: "accounts", label: t("home.direction_accounts"), cents: gap.accountsCents },
      ].filter((s) => s.cents > 0)
    : [];
  return (
    <section className="card home-direction" aria-labelledby="home-direction-h">
      <div className="home-period">
        <h2 id="home-direction-h">{t("home.direction_title")}</h2>
        <span className="home-range num">{t("home.direction_months", { count: complete.months })}</span>
      </div>
      <ul className="home-figs">
        <li data-fig="income">
          <span className="home-fig-label">{t("home.direction_income")}</span>
          <Figure text={answerMoney(complete.averageIncomeCents)} size="l" />
        </li>
        <li data-fig="spent">
          <span className="home-fig-label">{t("home.direction_spend")}</span>
          <Figure text={answerMoney(complete.averageSpendCents)} size="l" />
        </li>
        <li data-fig="net" className={complete.averageNetCents < 0 ? "home-short" : undefined}>
          <span className="home-fig-label">{t("home.direction_net")}</span>
          <Figure text={signedMoney(complete.averageNetCents)} size="l" />
        </li>
      </ul>
      {(sources.length > 0 || bufferMonths !== null) && (
        <dl className="home-rows">
          {sources.map((s) => (
            <div key={s.key} data-row={s.key}>
              <dt>{s.label}</dt>
              <dd>{rowMoney(s.cents)}</dd>
            </div>
          ))}
          {bufferMonths !== null && (
            <div data-row="buffer">
              <dt>
                {t("home.buffer_label")}
                {bufferMonths < 0 && <span className="home-row-note">{t("home.buffer_negative")}</span>}
              </dt>
              <dd>{bufferMonths < 0 ? t("home.buffer_none") : t("home.buffer_months", { months: oneDecimal(bufferMonths) })}</dd>
            </div>
          )}
        </dl>
      )}
      <ChartWithTable
        title={t("table.folded_months")}
        rows={overview.months.length}
        chart={<MonthBars overview={overview} today={today} showUsual={false} />}
        table={<Table<Month> caption={t("rpt.sec_cashflow")} rows={overview.months} rowKey={(m) => m.month} columns={monthColumns(overview.months, today.slice(0, 7))} search={false} />}
      />
    </section>
  );
}
