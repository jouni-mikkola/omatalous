// Decision: what has the month cost and brought so far, what the cards owe and how low the money goes before the pay
import { Figure } from "../Figure.tsx";
import { answerMoney, dayMonth, money, monthLong } from "../../format.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";

/**
 * Yhteenveto's four figures under the line, each a field of the answer; a figure the answer does not have is left out. The low point follows the line's switch.
 * Spending carries its change from the same days of the month before (`front.month.spendChange`), the chip Tapahtumat shows, with the base named under the label.
 */
export function Numbers({ data, withCard }: { data: DashboardData; withCard: boolean }) {
  const month = monthLong(data.range.to.slice(0, 7)).replace(/ \d{4}$/, "");
  const front = data.front;
  const low = withCard && data.timeline?.cardLow ? data.timeline.cardLow : data.timeline?.low;
  // the low day is a range after today, shifted by the cards' debt as the line is
  const shift = withCard && low?.withCardCents != null ? low.withCardCents - low.cents : 0;
  const lowRange = low?.rangeCents && low.rangeCents[0] !== low.rangeCents[1] ? t("home.tl_range", { from: answerMoney(low.rangeCents[0] + shift), to: answerMoney(low.rangeCents[1] + shift) }) : null;
  const change = front?.month.spendChange;
  const base = change && change.cents !== 0 ? t(change.whole ? "home.num_spend_base_whole" : "home.num_spend_base", { month: monthLong(change.month).replace(/ \d{4}$/, "") }) : undefined;
  const figures: { key: string; label: string; cents: number | null | undefined; note?: string; changeCents?: number }[] = [
    { key: "spend", label: t("home.num_spend", { month }), cents: front?.month.spendCents, note: base, changeCents: base ? change!.cents : undefined },
    { key: "income", label: t("home.num_income", { month }), cents: front?.month.incomeCents },
    { key: "cards", label: t("home.num_cards"), cents: data.holdings.cardsCents },
    { key: "low", label: t(low?.beforePay === false ? "home.num_low_any" : "home.num_low"), cents: withCard && low?.withCardCents != null ? low.withCardCents : low?.cents, note: low ? [dayMonth(low.date), lowRange].filter(Boolean).join(" · ") : undefined },
  ];
  return (
    <dl className="numbers">
      {figures.flatMap((f) =>
        f.cents === null || f.cents === undefined ? [] : [
          <div key={f.key} data-figure={f.key}>
            <dd>
              <Figure text={answerMoney(f.cents)} size="l" />
              {/* the marks of DeltaChip written here: the first page does not load the chip's module for one figure */}
              {f.changeCents !== undefined && (
                <span className={`pill pill-${f.changeCents > 0 ? "bad" : "good"}`}>
                  <span aria-hidden="true">{f.changeCents > 0 ? "▲" : "▼"}</span>
                  <span className="sr-only">{f.changeCents > 0 ? "+" : "−"}</span>
                  {money(Math.abs(f.changeCents), false)}
                </span>
              )}
            </dd>
            <dt>
              {f.label}
              {f.note && <small>{f.note}</small>}
            </dt>
          </div>,
        ],
      )}
    </dl>
  );
}
