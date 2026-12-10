// Decision: what has the month cost and brought so far, what the cards owe and how low the money goes before the pay
import { Figure } from "../Figure.tsx";
import { answerMoney, dayMonth, monthLong } from "../../format.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";

/** Yhteenveto's four figures under the line, each a field of the answer; a figure the answer does not have is left out. The low point follows the line's switch. */
export function Numbers({ data, withCard }: { data: DashboardData; withCard: boolean }) {
  const month = monthLong(data.range.to.slice(0, 7)).replace(/ \d{4}$/, "");
  const front = data.front;
  const low = data.timeline?.low;
  const figures: { key: string; label: string; cents: number | null | undefined; note?: string }[] = [
    { key: "spend", label: t("home.num_spend", { month }), cents: front?.month.spendCents },
    { key: "income", label: t("home.num_income", { month }), cents: front?.month.incomeCents },
    { key: "cards", label: t("home.num_cards"), cents: data.holdings.cardsCents },
    { key: "low", label: t(low?.beforePay === false ? "home.num_low_any" : "home.num_low"), cents: withCard && low?.withCardCents != null ? low.withCardCents : low?.cents, note: low ? dayMonth(low.date) : undefined },
  ];
  return (
    <dl className="numbers">
      {figures.flatMap((f) =>
        f.cents === null || f.cents === undefined ? [] : [
          <div key={f.key} data-figure={f.key}>
            <dd><Figure text={answerMoney(f.cents)} size="l" /></dd>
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
