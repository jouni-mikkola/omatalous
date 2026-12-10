// Decision: which payments come every month, what each asks now, and which went on charging after the household stopped it
import { query } from "../../api.ts";
import { css } from "../../css.ts";
import { answerMoney, date, monthLabel } from "../../format.ts";
import { t, tn } from "../../text.ts";
import type { ReportsData } from "../../types.ts";
import { HeroFigure } from "../HeroFigure.tsx";
import "../../styles/bills-fixed.css";

type Fixed = ReportsData["fixedPayments"];
type Payee = Fixed["payees"][number];

/** A payee whose price changed more often than this has a price that differs every month, and its steps are no news. */
const STEPS_SHOWN = 4;

/** What a payee's row says under its dots: the start of the run, the last charge, the price steps, a rise and the charges after a stop. */
function Facts({ payee, today }: { payee: Payee; today: string }) {
  const { steps, afterStop, riseCents } = payee;
  return (
    <p className="fp-facts">
      <span>{t("fixed.started", { month: monthLabel(payee.start.slice(0, 7), true) })}</span>
      <span>{t("fixed.last", { day: date(payee.last, today) })}</span>
      {steps.length > 1 && steps.length <= STEPS_SHOWN && <span>{t("fixed.prices", { prices: steps.map((s) => answerMoney(s.cents)).join(" → ") })}</span>}
      {riseCents !== null && <b>{t("fixed.rise", { sum: answerMoney(riseCents) })}</b>}
      {afterStop && <b className="fp-bad">{tn(afterStop.count, "fixed.after_one", "fixed.after_many", { sum: answerMoney(afterStop.cents) })}</b>}
    </p>
  );
}

/** Laskut's panel of the payees paid every month: a dot for each month they were paid in, the price now on the right, and a line of facts under each. */
export function FixedPayments({ fixed, today }: { fixed: Fixed; today: string }) {
  return (
    <section className="panel panel-sand fp-panel" aria-label={t("fixed.title")}>
      <header className="fp-head">
        <h2 className="finding">{t("fixed.title")}</h2>
        <HeroFigure text={tn(fixed.activeCount, "fixed.payers_one", "fixed.payers_many")} />
      </header>
      <ul className="fp-rows">
        {fixed.payees.map((p) => (
          <li key={p.name} className="fp-row" data-active={p.active ? "" : undefined}>
            <a className="fp-name" href={`#/transactions${query({ merchant: p.name })}`}>
              {p.name}
            </a>
            <span className="fp-dots" role="img" aria-label={t("fixed.dots", { paid: p.paid.filter(Boolean).length, total: p.paid.length })} ref={css({ "--n": fixed.months.length })}>
              {p.paid.map((paid, i) => (
                <i key={fixed.months[i]} data-paid={paid ? "" : undefined} />
              ))}
            </span>
            <b className="fp-sum num">{p.active ? answerMoney(p.nowCents) : t("fixed.ended")}</b>
            <Facts payee={p} today={today} />
          </li>
        ))}
      </ul>
      <p className="fp-legend">
        {t("fixed.legend")} · {monthLabel(fixed.months[0]!, true)}–{monthLabel(fixed.months.at(-1)!, true)}
      </p>
    </section>
  );
}
