// Decision: what the year's spending consisted of: which payees it went to, which purchases were the biggest and which payments came every month
import { query } from "../../api.ts";
import { answerMoney, date, monthInside } from "../../format.ts";
import { t, tn } from "../../text.ts";
import type { ReportsData } from "../../types.ts";

export type YearFacts = ReportsData["yearFacts"];

/** Fewer monthly payees than this and the year has no card of them. */
export const FIXED_CARD_MIN = 3;

/** The payee's rows in the range the card is of, as Tapahtumat opens them. */
const payeeHref = (merchant: string, facts: YearFacts): string => `#/transactions${query({ merchant, from: facts.from, to: facts.to })}`;

/** The five payees with most purchases: the count of purchases and the sum beside each, every name a link to its rows. */
export function PayeeList({ facts }: { facts: YearFacts }) {
  return (
    <ul className="ys-list">
      {facts.topPayees.map((p) => (
        <li key={p.name}>
          <a className="ys-who" href={payeeHref(p.name, facts)}>
            {p.name}
          </a>
          <span className="ys-sub">{tn(p.count, "story.purchase_one", "story.purchase_many")}</span>
          <b className="ys-cat-sum">{answerMoney(p.cents)}</b>
        </li>
      ))}
    </ul>
  );
}

/** The largest purchases after the first, which the card's figure names: payee, day and sum. */
export function PurchaseList({ facts, today }: { facts: YearFacts; today: string }) {
  return (
    <ul className="ys-list">
      {facts.largest.slice(1).map((p) => (
        <li key={`${p.date}:${p.merchant}:${p.cents}`}>
          <a className="ys-who" href={`#/transactions${query({ merchant: p.merchant, from: p.date, to: p.date })}`}>
            {p.merchant}
          </a>
          <span className="ys-sub">{date(p.date, today)}</span>
          <b className="ys-cat-sum">{answerMoney(p.cents)}</b>
        </li>
      ))}
    </ul>
  );
}

/** The payees paid once a month: what the payee asked when the run began in the range, where that differs from now, and the price now. */
export function FixedList({ facts }: { facts: YearFacts }) {
  return (
    <ul className="ys-list">
      {facts.monthly.map((m) => (
        <li key={m.name}>
          <a className="ys-who" href={payeeHref(m.name, facts)}>
            {m.name}
          </a>
          <span className="ys-sub">{m.first.cents === m.now.cents ? "" : t("story.fixed_was", { month: monthInside(m.first.date.slice(0, 7)), sum: answerMoney(m.first.cents) })}</span>
          <b className="ys-cat-sum">{answerMoney(m.now.cents)}</b>
        </li>
      ))}
    </ul>
  );
}
