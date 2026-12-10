// Decision: what has the month cost and brought so far, what the cards owe and what the next 30 days take
import { Figure } from "../Figure.tsx";
import { answerMoney, dayMonth, monthLong } from "../../format.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";

/** Yhteenveto's four figures under the line, each a field of the answer; a figure the answer does not have is left out. */
export function Numbers({ data, today }: { data: DashboardData; today: string }) {
  const month = monthLong(today.slice(0, 7)).replace(/ \d{4}$/, "");
  const front = data.front;
  const figures: { key: string; label: string; cents: number | null | undefined }[] = [
    { key: "spend", label: t("home.num_spend", { month }), cents: front?.month.spendCents },
    { key: "income", label: t("home.num_income", { month }), cents: front?.month.incomeCents },
    { key: "cards", label: t("home.num_cards"), cents: data.holdings.cardsCents },
    { key: "bills", label: t("home.num_bills", { from: dayMonth(today), to: dayMonth(front?.upcoming.to ?? today) }), cents: front?.upcoming.dueCents },
  ];
  return (
    <dl className="numbers">
      {figures.flatMap((f) =>
        f.cents === null || f.cents === undefined ? [] : [
          <div key={f.key} data-figure={f.key}>
            <dd><Figure text={answerMoney(f.cents)} size="l" /></dd>
            <dt>{f.label}</dt>
          </div>,
        ],
      )}
    </dl>
  );
}
