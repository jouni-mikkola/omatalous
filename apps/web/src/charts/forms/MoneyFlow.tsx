// Decision: how much of the household's life is paid with credit or savings, and how large a cut would end it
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

/** A band with at least this share of its side has its name written in it; a thinner one is named by the legend alone. */
const NAMED_FROM = 0.1;
/** The months a row of chips names without a year; a longer period names it, as two months then share a name. */
const MONTHS_WITHOUT_YEAR = 12;

/**
 * One side as a column of bands from the top down. The column is always as tall as its neighbour, so two sides of equal
 * total stand at equal height. A band's height is its share (`flex-grow`), never under a small least so a thin one stays a band.
 */
function Column({ name, side, tintOf }: { name: string; side: readonly MoneyFlowBand[]; tintOf?: (band: MoneyFlowBand) => number | null }) {
  const total = side.reduce((sum, b) => sum + b.cents, 0);
  return (
    <div className="mf-column" role="img" aria-label={`${name}: ${side.map((b) => `${b.label} ${money(b.cents)}`).join(", ")}`}>
      {side.map((b) => (
        <div key={b.id} className={`mf-seg mf-${b.kind}`} data-tint={tintOf?.(b) ?? undefined} ref={css({ "flex-grow": b.cents })}>
          {total > 0 && b.cents / total >= NAMED_FROM && <span className="mf-seg-name">{b.label}</span>}
        </div>
      ))}
    </div>
  );
}

/**
 * One row of the whole period and its complete months, under the name of what it does: a press picks the month and the
 * same press again, or the press of the whole period, returns to the period. The picture itself is the caller's, so the
 * hero and the table follow the pick too.
 */
export function MoneyFlowMonths({ months, picked, onPick }: { months: readonly string[]; picked: string | null; onPick: (month: string | null) => void }) {
  const withYear = months.length > MONTHS_WITHOUT_YEAR;
  return (
    <div className="mf-months" role="group" aria-label={t("rpt.mf_months")}>
      <span className="mf-months-name" aria-hidden="true">
        {t("rpt.mf_months")}
      </span>
      <button type="button" className="mf-month" aria-pressed={picked === null} onClick={() => onPick(null)}>
        {t("rpt.mf_whole_period")}
      </button>
      {months.map((m) => (
        <button key={m} type="button" className="mf-month" aria-pressed={picked === m} onClick={() => onPick(picked === m ? null : m)}>
          {monthLabel(m, withYear)}
        </button>
      ))}
    </div>
  );
}

/**
 * The sources and the uses as two stacked columns of equal height side by side. A band in a category's colour has the
 * category's colour on every page (`tintOf`), the others are grey or in the colour of their kind; a large band is named in
 * its block and every band is named in the legend under the column, name and sum on one line with the same key colour.
 * Money has no label, so no band links one source to one use: the bands are drawn by size only and the sums are the
 * report's. A band that `href` answers opens its rows.
 */
export function MoneyFlow({ sources, uses, href, tintOf }: { sources: readonly MoneyFlowBand[]; uses: readonly MoneyFlowBand[]; href?: (band: MoneyFlowBand) => string | null; tintOf?: (band: MoneyFlowBand) => number | null }) {
  return (
    <div className="money-flow">
      <div className="mf-stacked">
        {[
          { name: t("rpt.mf_sources"), side: sources },
          { name: t("rpt.mf_uses"), side: uses },
        ].map(({ name, side }) => (
          <div key={name} className="mf-side">
            <p className="mf-side-name">{name}</p>
            <Column name={name} side={side} tintOf={tintOf} />
            <ul className="mf-legend">
              {side.map((b) => (
                <li key={b.id}>
                  <span className={`mf-key mf-${b.kind}`} data-tint={tintOf?.(b) ?? undefined} />
                  <span className="mf-name">{href?.(b) ? <a href={href(b)!}>{b.label}</a> : b.label}</span>
                  <span className="mf-sum">{money(b.cents, false)}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
