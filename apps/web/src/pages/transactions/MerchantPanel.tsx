// Decision: has this payee's price risen, and what did the household pay it over the whole history
import { type MerchantPage, monthIndex, monthOf, PRICE_HELD_MONTHS } from "@banking/core";
import { useEffect, useState } from "react";
import { query } from "../../api.ts";
import { PayeeDots, PayeeMonths } from "../../charts/forms/PayeeHistory.tsx";
import { LiveReadout } from "../../charts/kit/Readout.tsx";
import { Figure } from "../../components/Figure.tsx";
import { Segmented } from "../../components/ui/Segmented.tsx";
import { answerMoney, date, monthLong, rowMoney } from "../../format.ts";
import { useApi } from "../../hooks.ts";
import { t, tn } from "../../text.ts";
import type { Scope } from "../../types.ts";
import "../../styles/panel.css";
import "../../styles/home.css";
import "../../styles/payee-history.css";

type View = "months" | "purchases";

/**
 * The dark panel above Tapahtumat when the list is filtered to one payee: its whole history, whatever period the list is
 * on. Four figures (this year's sum and count, the largest purchase, the first), and the history as a bar per month or a dot
 * per purchase. A payee paid once a month also says its price now and the one before. Every figure is the server's
 * (`/api/merchants/one`); a payee with a single row has no history to draw and the panel leaves it to the list.
 */
export function MerchantPanel({ merchant, scope, refresh, categoryLabel }: { merchant: string; scope: Scope; refresh: number; categoryLabel: (id: string) => string }) {
  const { data, reload } = useApi<{ page: MerchantPage | null }>(`/api/merchants/one${query({ merchant, scope })}`);
  const [view, setView] = useState<View>("months");
  const [at, setAt] = useState<number | null>(null);
  // a category changed in the list below moves the category shown here
  useEffect(() => {
    if (refresh > 0) reload();
  }, [refresh, reload]);
  const p = data?.page;
  if (!p || p.merchant !== merchant || p.rows.length < 2) return null;
  const purchases = p.rows.filter((r) => r.cents > 0);
  const readout =
    view === "months"
      ? at !== null && p.months[at]
        ? t("tx.pp_month_readout", { month: monthLong(p.months[at].month), amount: rowMoney(p.months[at].cents), events: tn(p.months[at].count, "rpt.ex_count_one", "rpt.ex_count_many") })
        : ""
      : at !== null && purchases[at]
        ? t("tx.pp_dot_readout", { date: date(purchases[at].date), amount: rowMoney(purchases[at].cents) })
        : "";
  const steps = p.monthly?.steps ?? [];
  // a price that holds for months is a rate; a bill that is another sum every month has no price to compare, and the price
  // before the move counts only when it held for months itself
  const stable = p.monthly !== null && steps.length * 2 <= p.monthly.months;
  const now = stable ? steps.at(-1) : undefined;
  const before = stable ? steps.at(-2) : undefined;
  const heldBefore = now && before && monthIndex(monthOf(now.date)) - monthIndex(monthOf(before.date)) >= PRICE_HELD_MONTHS;
  return (
    <section className="panel panel-ink timeline mp" aria-label={t("tx.summary_of", { merchant: p.merchant })}>
      <header className="mp-head">
        <div>
          <h2>{p.merchant}</h2>
          <p className="mp-sub">{categoryLabel(p.category)}</p>
        </div>
        <Segmented<View>
          label={t("tx.pp_view")}
          value={view}
          options={[
            { value: "months", label: t("tx.pp_months") },
            { value: "purchases", label: t("tx.pp_purchases") },
          ]}
          onChange={(next) => {
            setAt(null);
            setView(next);
          }}
        />
      </header>
      <dl className="mp-facts">
        <div>
          <dt>{t("tx.pp_year_sum", { year: p.year })}</dt>
          <dd>
            <Figure text={answerMoney(p.yearCents)} size="l" />
          </dd>
        </div>
        <div>
          <dt>{t("tx.pp_year_count", { year: p.year })}</dt>
          <dd>
            <Figure text={String(p.yearCount)} size="l" whole />
          </dd>
        </div>
        <div>
          <dt>{t("tx.pp_largest")}</dt>
          <dd>
            <Figure text={rowMoney(p.largest.cents)} size="l" />
            <span className="mp-note"> {date(p.largest.date)}</span>
          </dd>
        </div>
        <div>
          <dt>{t("tx.first")}</dt>
          <dd>
            <b className="num mp-date">{date(p.firstDate)}</b>
          </dd>
        </div>
      </dl>
      {now && before && heldBefore && <p className="mp-now">{t("tx.pp_now", { now: rowMoney(now.cents), date: date(now.date), before: rowMoney(before.cents) })}</p>}
      {view === "months" ? <PayeeMonths months={p.months} at={at} onAt={setAt} /> : <PayeeDots rows={purchases} at={at} onAt={setAt} />}
      <p className="mp-readout" aria-hidden="true">
        {readout}
      </p>
      <LiveReadout text={readout} />
    </section>
  );
}
