// Decision: what the bonus paid in the period and in which months, so a month with a large payout is not read as pay
import { HeroFigure } from "../../../components/HeroFigure.tsx";
import { css } from "../../../css.ts";
import { answerMoney, monthLabel } from "../../../format.ts";
import { t, tn } from "../../../text.ts";
import type { ReportSection, SectionProps } from "../types.ts";
import "../../../styles/report-income.css";

function Bonus({ ctx }: SectionProps) {
  const r = ctx.data.bonusPayments;
  const tallest = Math.max(1, ...r.months.map((m) => m.totalCents));
  // a label under every bar up to twelve of them, then under every few
  const every = Math.ceil(r.months.length / 12);
  const paid = r.months.filter((m) => m.paymentsCents.length > 0);
  return (
    <section className="panel panel-lime bo-panel" id={section.id} aria-labelledby={`${section.id}-h`}>
      <h3 className="finding" id={`${section.id}-h`}>
        {section.title}
      </h3>
      <HeroFigure text={answerMoney(r.totalCents)} />
      <div className="bo-bars" role="img" aria-label={t("bonus.chart")} ref={css({ "--n": r.months.length })}>
        {r.months.map((m, i) => (
          <div key={m.month} className="bo-bar">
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
      <ul className="bo-rows">
        {paid.map((m) => (
          <li key={m.month}>
            <span>{monthLabel(m.month, true)}</span>
            <span>{tn(m.paymentsCents.length, "bonus.payments_one", "bonus.payments_many")}</span>
            <b className="num">{answerMoney(m.totalCents)}</b>
          </li>
        ))}
      </ul>
    </section>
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
