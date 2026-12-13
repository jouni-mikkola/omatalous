// Decision: how much came in and went out over the same days and what made the difference
import type { DashboardFigure } from "@banking/core";
import { css } from "../../css.ts";
import { dateRange, rowMoney } from "../../format.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { Figure } from "../Figure.tsx";

export type Selection = { figure: DashboardFigure; label: string; cents: number; category?: string };
type Props = { data: DashboardData; today: string; open: (selection: Selection) => void };
const signed = (cents: number) => (cents > 0 ? "+" : "") + rowMoney(cents);

/** Both bars start at zero and use one scale. A negative total (e.g. returns) keeps its sign and has no bar. */
export function Numbers({ data, today, open }: Props) {
  const m = data.front?.month;
  const scale = Math.max(1, m?.incomeCents ?? 0, m?.spendCents ?? 0);
  const rows = [
    { key: "income", label: t("home.months_income"), cents: m?.incomeCents },
    { key: "spend", label: t(m?.spendCents === data.top.totalCents ? "home.months_spend" : "home.fig_spent"), cents: m?.spendCents },
    { key: "difference", label: t("home.num_difference"), cents: m?.differenceCents },
    { key: "cards", label: t("home.num_cards"), cents: data.holdings.cardsCents },
  ] as const;
  return (
    <section className="numbers">
      {m && <h3>{dateRange(data.range.from, data.range.to, today)}</h3>}
      {rows.map(({ key, cents, label }, i) => {
        if (cents == null) return null;
        const figure = (
          <>
            <span>{label}</span>
            <Figure text={key === "difference" ? signed(cents) : rowMoney(cents)} size="m" />
            {i < 2 && <span className="num-track" aria-hidden="true"><i ref={css({ "inline-size": Math.max(0, cents) / scale * 100 + "%" })} /></span>}
          </>
        );
        if (key === "cards") return <a key={key} href="#/balances" data-figure={key}>{figure}</a>;
        if (key === "difference") return <div key={key} data-figure={key}>{figure}</div>;
        return <button key={key} type="button" aria-haspopup="dialog" data-figure={key} onClick={() => open({ figure: key, cents, label })}>{figure}</button>;
      })}
    </section>
  );
}

/** Use the comparison of the categories, which can include a loan paid from savings in either period. */
export function Spending({ data, today, open }: Props) {
  const { comparison, totalCents } = data.top;
  const rows = data.top.rows.slice(0, 5);
  if (!rows.length) return null;
  const label = t("home.all_spend");
  return (
    <section className="front-spend">
      <header>
        <h2 className="list-title">{t("home.largest")}</h2>
        {comparison && (
          <details>
            <summary>{t("home.change")}</summary>
            <span>{t("home.num_spend_base", { dates: dateRange(comparison.from, comparison.to, today) })}</span>
            {comparison.adjusted && <span>{t("home.fixed_matched")}</span>}
          </details>
        )}
      </header>
      {rows.map((r) => (
        <button key={r.category} type="button" aria-haspopup="dialog" onClick={() => open({ figure: "categories", label: r.label, cents: r.cents, category: r.category })}>
          <span>{r.label}</span>
          <b>{rowMoney(r.cents)}</b>
          {comparison && <span className="spend-change">{r.changeCents == null ? "–" : signed(r.changeCents)}</span>}
          <span className="num-track" aria-hidden="true">
            <i ref={css({ "inline-size": r.barShare * 100 + "%" })} />
          </span>
          {r.previousCents != null && comparison && <span className="sr-only">{t("home.previous", { amount: rowMoney(r.previousCents) })}</span>}
        </button>
      ))}
      <button type="button" className="spend-all" aria-haspopup="dialog" onClick={() => open({ figure: "categories", label, cents: totalCents })}>
        <span>{label}</span>
        <b>{rowMoney(totalCents)}</b>
        {comparison && <span className="spend-change">{signed(comparison.changeCents)}</span>}
      </button>
    </section>
  );
}
