// Decision: what the household has net of its debts, and which way that is moving
import { dayNumber, fromDayNumber } from "@banking/core";
import { Figure } from "../../../components/Figure.tsx";
import { lackingDebts, netLabelOf, showsHead } from "../../../components/net-label.ts";
import { answerMoney, date, oneDecimal, signedMoney } from "../../../format.ts";
import { partText } from "../../../part.ts";
import { figureName, t, tn } from "../../../text.ts";
import type { SectionProps } from "../types.ts";
import "../../../styles/balances-page.css";

interface Fact {
  label: string;
  figure: string;
  /** The figure is a sentence (the viewer's part of a joint account), not a sum. */
  words?: true;
  unknown?: true;
  note?: string;
}

/** The line as a small area and stroke over its known days; a day that is not known leaves a gap in the stroke. */
function Spark({ from, cents, today }: { from: string; cents: readonly (number | null)[]; today: string }) {
  const points = cents.flatMap((c, i) => (c === null ? [] : [{ i, c }]));
  if (points.length < 2) return null;
  const W = 100;
  const H = 40;
  const lo = Math.min(...points.map((p) => p.c));
  const span = Math.max(...points.map((p) => p.c)) - lo || 1;
  // the line spans its known days only: the early days are blank while an account is not known yet
  const first = points[0]!.i;
  const last = points.at(-1)!.i;
  const x = (i: number) => (((i - first) / (last - first)) * W).toFixed(2);
  const y = (c: number) => (H - 2 - ((c - lo) / span) * (H - 4)).toFixed(2);
  const stroke = points.map((p, k) => `${k > 0 && points[k - 1]!.i === p.i - 1 ? "L" : "M"}${x(p.i)},${y(p.c)}`).join("");
  const area = `${points.map((p, k) => `${k === 0 ? "M" : "L"}${x(p.i)},${y(p.c)}`).join("")}L${x(points.at(-1)!.i)},${H}L${x(points[0]!.i)},${H}Z`;
  return (
    <div className="bal-spark" aria-hidden="true">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <path className="bal-spark-area" d={area} />
        <path className="bal-spark-line" d={stroke} />
      </svg>
      <p className="bal-spark-ends">
        <span>{date(fromDayNumber(dayNumber(from) + first), today)}</span>
        <span>{date(fromDayNumber(dayNumber(from) + last), today)}</span>
      </p>
    </div>
  );
}

/**
 * The head of Varat ja velat: one figure that answers the page, what is left of the accounts after the debts when
 * that is known and the accounts' sum when it is not, with its change and its line, and the other figures of
 * `holdings` beside it. While a debt lacks its amount the debts and the net are told unknown with the count, and the
 * ask under the head (DebtFree) is the link to where the amounts are added. Every figure is the answer's own.
 */
export function BalancesHero({ ctx }: SectionProps) {
  const r = ctx.data.balances;
  const h = r.holdings;
  if (!showsHead(r)) return null;
  const today = ctx.meta.today;
  const lacking = lackingDebts(h);
  const owes = h.debtCents !== null && h.debtCents > 0;
  const netLabel = netLabelOf(h);
  const netKnown = owes && lacking === 0 && h.netCents !== null && netLabel !== null;
  // the accounts whose figure is the viewer's part by who paid: the fact is told here, not under each account
  const traced = h.accounts.flatMap((a) => (ctx.meta.accounts.find((m) => m.id === a.id)?.traced ? [a] : []));
  // the buffer as the balances report serves it; a buffer that is below zero is no length of time and is not told here
  const buffer = r.bufferMonths !== null && r.bufferMonths >= 0 ? r.bufferMonths : null;

  const accounts: Fact = { label: t("holdings.accounts_total"), figure: answerMoney(h.accountsCents!) };
  const lead = netKnown
    ? { label: netLabel, figure: answerMoney(h.netCents!), line: r.netWorth, change: r.netChange }
    : { ...accounts, line: r.daily, change: r.change !== null && Math.abs(r.change.cents) >= 100 ? { from: r.change.from, cents: r.change.cents } : null };
  const facts: Fact[] = [
    ...(netKnown ? [accounts] : []),
    // the savings accounts' own figure, when other accounts make the total more than it
    ...(h.typeCents.savings !== null && h.accounts.some((a) => a.type !== "savings") ? [{ label: t("holdings.savings_total"), figure: answerMoney(h.typeCents.savings) }] : []),
    // the debts are told only when every balance is known; an unknown total is said, so the head never looks debt-free
    ...(owes && lacking === 0 ? [{ label: t("holdings.debts_total"), figure: answerMoney(h.debtCents!) }] : []),
    ...(lacking > 0 || h.debtCents === null
      ? [{ label: lacking > 0 ? tn(lacking, "holdings.debts_lacking_one", "holdings.debts_lacking_many") : t("holdings.debts_total"), figure: t("bills.after_unknown"), unknown: true as const }]
      : []),
    ...(lacking > 0 ? [{ label: figureName("netWorth"), figure: t("bills.after_unknown"), unknown: true as const, note: tn(lacking, "holdings.balances_missing_one", "holdings.balances_missing_many") }] : []),
    ...(buffer !== null ? [{ label: t("rpt.sec_buffer"), figure: t("holdings.buffer_months", { months: oneDecimal(buffer) }) }] : []),
    ...traced.flatMap((a) => {
      const part = partText(a.part, "account", true);
      return part === null ? [] : [{ label: a.name, figure: part, words: true as const }];
    }),
  ];
  return (
    <section id="varat" className="card bal-hero" aria-label={figureName("netWorth")}>
      <div className="bal-hero-main">
        <p className="kicker">{lead.label}</p>
        <p className="bal-hero-fig">
          <Figure text={lead.figure} size="l" />
        </p>
        {lead.change && (
          <p className="bal-chip-line">
            <span className={lead.change.cents >= 0 ? "bal-chip good" : "bal-chip bad"}>
              {lead.change.cents >= 0 ? "▲" : "▼"} {signedMoney(lead.change.cents)}
            </span>
            <span className="bal-chip-since">{t("rpt.bal_since", { date: date(lead.change.from, today) })}</span>
          </p>
        )}
      </div>
      <Spark from={lead.line.from} cents={lead.line.cents} today={today} />
      {facts.length > 0 && (
        <dl className="bal-facts">
          {facts.map((f) => (
            <div key={f.label} className={f.unknown ? "bal-fact is-unknown" : "bal-fact"}>
              <dt className="kicker">{f.label}</dt>
              <dd>
                {f.words ? <span className="bal-fact-note">{f.figure}</span> : <Figure text={f.figure} size="m" />}
                {f.note && <span className="bal-fact-note">{f.note}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
