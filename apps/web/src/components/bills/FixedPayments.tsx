// Decision: which payments come every month, what each asks now, and which went on charging after the household stopped it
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

/** One payee: its name, a dot for each month it was paid in, the price now (the word for a payee that stopped), and its facts. */
function Row({ payee, months, today }: { payee: Payee; months: number; today: string }) {
  return (
    <li className="fp-row" data-active={payee.active ? "" : undefined}>
      <span className="fp-name">{payee.name}</span>
      <span className="fp-dots" role="img" aria-label={t("fixed.dots", { paid: payee.paid.filter(Boolean).length, total: payee.paid.length })} ref={css({ "--n": months })}>
        {payee.paid.map((paid, i) => (
          <i key={i} data-paid={paid ? "" : undefined} />
        ))}
      </span>
      <b className="fp-sum num">{payee.active ? answerMoney(payee.nowCents) : t("fixed.ended")}</b>
      <Facts payee={payee} today={today} />
    </li>
  );
}

/** Laskut's panel of the payees paid every month: the ones paid now, and the ones that stopped under a fold of their own. */
export function FixedPayments({ fixed, today }: { fixed: Fixed; today: string }) {
  const now = fixed.payees.filter((p) => p.active);
  const stopped = fixed.payees.filter((p) => !p.active);
  return (
    <section className="panel panel-sand fp-panel" aria-label={t("fixed.title")}>
      <header className="fp-head">
        <h2 className="finding">{t("fixed.title")}</h2>
        <HeroFigure text={tn(fixed.activeCount, "fixed.payers_one", "fixed.payers_many")} />
      </header>
      <ul className="fp-rows">
        {now.map((p) => (
          <Row key={p.name} payee={p} months={fixed.months.length} today={today} />
        ))}
      </ul>
      {stopped.length > 0 && (
        <details className="fp-stopped">
          <summary>
            {t("fixed.ended_payers")} {stopped.length}
          </summary>
          <ul className="fp-rows">
            {stopped.map((p) => (
              <Row key={p.name} payee={p} months={fixed.months.length} today={today} />
            ))}
          </ul>
        </details>
      )}
      <p className="fp-legend">
        {t("fixed.legend")} · {monthLabel(fixed.months[0]!, true)}–{monthLabel(fixed.months.at(-1)!, true)}
      </p>
    </section>
  );
}
