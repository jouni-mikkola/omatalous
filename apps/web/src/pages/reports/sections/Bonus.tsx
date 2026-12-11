// Decision: what the bonus paid in the period and in which months, so a month with a large payout is not read as pay
import { HeroFigure } from "../../../components/HeroFigure.tsx";
import { ChartWithTable } from "../../../components/table/selection.tsx";
import { Table } from "../../../components/table/Table.tsx";
import { css } from "../../../css.ts";
import { answerMoney, dateRange, monthLabel, monthLong } from "../../../format.ts";
import { t } from "../../../text.ts";
import type { ReportSection, SectionProps } from "../types.ts";
import "../../../styles/report-income.css";

function Bonus({ ctx }: SectionProps) {
  const r = ctx.data.bonusPayments;
  const tallest = Math.max(1, ...r.months.map((m) => m.totalCents));
  // a label under every bar up to twelve of them, then under every few
  const every = Math.ceil(r.months.length / 12);
  const paid = r.months.filter((m) => m.paymentsCents.length > 0);
  // the months as figures are folded under the chart, as under every chart: the panel keeps one height whatever the period
  const table = (
    <Table<(typeof paid)[number]>
      caption={section.title}
      rows={paid}
      rowKey={(m) => m.month}
      search={false}
      csv={false}
      columns={[
        { key: "month", label: t("rpt.month"), kind: "text", rowHead: true, cell: (m) => monthLong(m.month) },
        { key: "count", label: t("rpt.in_payment_count"), kind: "count", cell: (m) => m.paymentsCents.length },
        { key: "sum", label: t("rpt.sum"), kind: "money", main: true, precision: "euros", cents: (m) => m.totalCents },
      ]}
    />
  );
  return (
    <>
    <section className="panel panel-lime bo-panel" id={section.id} aria-labelledby={`${section.id}-h`}>
      <h3 className="finding" id={`${section.id}-h`}>
        {section.title}
      </h3>
      <p className="kicker">{dateRange(ctx.range.from, ctx.range.to)}</p>
      <HeroFigure text={answerMoney(r.totalCents)} />
      <div className="bo-bars" role="img" aria-label={t("bonus.chart")} ref={css({ "--n": r.months.length })}>
        {r.months.map((m, i) => (
          <div key={m.month} className="bo-bar" title={m.totalCents > 0 ? `${monthLong(m.month)} ${answerMoney(m.totalCents)}` : undefined}>
            <span className="bo-plot" aria-hidden="true">
              <span className="bo-stack" ref={css({ "block-size": `${(m.totalCents / tallest) * 100}%` })}>
                {m.paymentsCents.map((cents, k) => (
                  <i key={k} ref={css({ "flex-grow": cents })} />
                ))}
              </span>
            </span>
            <span className="bo-label" data-odd={i % 2 === 1 ? "" : undefined}>{i % every === 0 ? monthLabel(m.month) : ""}</span>
          </div>
        ))}
      </div>
    </section>
    <ChartWithTable chart={null} title={t("table.folded_months")} rows={paid.length} table={table} />
    </>
  );
}

export const section: ReportSection = {
  id: "bonus",
  get title() {
    return t("bonus.title");
  },
  order: 25,
  page: "reports",
  reports: ["bonusPayments"],
  // a period with no bonus has nothing to draw
  visible: (ctx) => (ctx.data.bonusPayments?.count ?? 0) > 0,
  open: true,
  Component: Bonus,
};
