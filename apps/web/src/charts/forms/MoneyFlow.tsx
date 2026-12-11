// Decision: how much of the household's life is paid with credit or savings, and how large a cut would end it
import { useEffect, useRef } from "react";
import { css } from "../../css.ts";
import { money, monthLabel } from "../../format.ts";
import { t } from "../../text.ts";
import "../../styles/money-flow.css";

interface MoneyFlowBand {
  id: string;
  label: string;
  kind: "income" | "drawn" | "spending" | "debt" | "kept";
  cents: number;
}

/** The months a row of buttons names without a year; a longer period names it, as two months then share a name. */
const MONTHS_WITHOUT_YEAR = 12;

/**
 * One row of the whole period and its complete months, under the name of what it does: a press picks the month and the
 * same press again, or the press of the whole period, returns to the period. The list itself is the caller's, so the
 * hero follows the pick too. Without the whole-period chip (`whole` false) a month is always picked and a press of it changes nothing.
 */
export function MoneyFlowMonths({ months, picked, onPick, whole = true }: { months: readonly string[]; picked: string | null; onPick: (month: string | null) => void; whole?: boolean }) {
  const withYear = months.length > MONTHS_WITHOUT_YEAR;
  const row = useRef<HTMLDivElement>(null);
  // where the row scrolls sideways (a phone), the picked month is brought to its middle so it is in sight
  useEffect(() => {
    const button = row.current?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (button && row.current) row.current.scrollLeft += button.getBoundingClientRect().left - row.current.getBoundingClientRect().left - (row.current.clientWidth - button.offsetWidth) / 2;
  }, [picked]);
  return (
    <div ref={row} className="mf-months" role="group" aria-label={t("rpt.mf_months")}>
      {whole && (
        <button type="button" className="mf-month" aria-pressed={picked === null} onClick={() => onPick(null)}>
          {t("rpt.mf_whole_period")}
        </button>
      )}
      {months.map((m) => (
        <button key={m} type="button" className="mf-month" aria-pressed={picked === m} onClick={() => onPick(picked === m && whole ? null : m)}>
          {monthLabel(m, withYear)}
        </button>
      ))}
    </div>
  );
}

/**
 * One side of the money as a hairline list, name left and sum right, with a bar under each row as long as its share of the
 * side. A band in a category's colour has the category's colour on every page (`tintOf`), the others are in the colour of
 * their kind. Money has no label, so no band links one source to one use: the bars show size only and the sums are the
 * report's. A band that `href` answers opens its rows.
 */
export function MoneyFlowSide({ name, side, totalCents, href, tintOf }: { name: string; side: readonly MoneyFlowBand[]; totalCents: number; href?: (band: MoneyFlowBand) => string | null; tintOf?: (band: MoneyFlowBand) => number | null }) {
  const largest = Math.max(1, ...side.map((b) => b.cents));
  return (
    <section className="mf-side" aria-label={name}>
      <header className="mf-side-head">
        <h3>{name}</h3>
        <b className="num">{money(totalCents, false)}</b>
      </header>
      <ul className="mf-rows">
        {side.map((b) => (
          <li key={b.id}>
            <span className="mf-name">{href?.(b) ? <a href={href(b)!}>{b.label}</a> : b.label}</span>
            <b className="num">{money(b.cents, false)}</b>
            <i className={`mf-bar mf-${b.kind}`} data-tint={tintOf?.(b) ?? undefined} ref={css({ "inline-size": `${Math.max(0, (b.cents / largest) * 100).toFixed(1)}%` })} aria-hidden="true" />
          </li>
        ))}
      </ul>
    </section>
  );
}
