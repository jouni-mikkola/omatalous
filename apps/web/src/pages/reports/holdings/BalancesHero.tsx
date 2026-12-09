// Decision: what the household has net of its debts, and which way that is moving
import { Figure } from "../../../components/Figure.tsx";
import { debtsWithoutBalance, lackingDebts, netLabelOf, showsHead } from "../../../components/net-label.ts";
import { answerMoney, date, money, oneDecimal, signedMoney } from "../../../format.ts";
import { LOANS_LIST_HASH } from "../../../routes.ts";
import { t } from "../../../text.ts";
import type { SectionProps } from "../types.ts";
import "../../../styles/balances-page.css";

interface Fact {
  label: string;
  figure: string;
  /** What the figure leaves out, as a link to where it is added. */
  chip?: { text: string; href: string | null };
}

/**
 * The head of Varat ja velat: one figure that answers the page, what is left of the accounts after the debts when
 * that is known and the accounts' sum when it is not, and the other figures of `holdings` beside it. The net has its change
 * since a month back, as the line of `netWorth` ends today: a range that ends before today shows no change, as the figure is today's.
 * The accounts' own change is the chart's strip of Saldot right below, drawn once. While a debt lacks its amount the net is left
 * out and the debts are the known part with the count of the ones without a balance as a link to where the amounts are
 * added. Every figure is the answer's own.
 */
export function BalancesHero({ ctx }: SectionProps) {
  const r = ctx.data.balances;
  const h = r.holdings;
  if (!showsHead(r)) return null;
  const today = ctx.meta.today;
  const withoutBalance = debtsWithoutBalance(h);
  // while a debt lacks its balance the ask under the tiles (`DebtFree`) is the one link to where it is told: the count beside the known debts only says how many
  const owes = h.debtCents !== null && h.debtCents > 0;
  const netLabel = netLabelOf(h);
  const netKnown = owes && withoutBalance === 0 && h.netCents !== null && netLabel !== null;
  // the buffer as the balances report serves it; a buffer that is below zero is no length of time and is not told here
  const buffer = r.bufferMonths !== null && r.bufferMonths >= 0 ? r.bufferMonths : null;

  const accounts: Fact = { label: t("holdings.accounts_total"), figure: answerMoney(h.accountsCents!) };
  const lead = netKnown
    ? { label: netLabel, figure: answerMoney(h.netCents!), change: ctx.spanned ? null : r.netChange }
    : { ...accounts, change: null };
  const facts: Fact[] = [
    ...(netKnown ? [accounts] : []),
    // the savings accounts' own figure, when other accounts make the total more than it
    ...(h.typeCents.savings !== null && h.accounts.some((a) => a.type !== "savings") ? [{ label: t("holdings.savings_total"), figure: answerMoney(h.typeCents.savings) }] : []),
    // every balance known: the debts' total; else the known part with the count of the debts that lack a balance, so the head never looks debt-free
    ...(owes && withoutBalance === 0 ? [{ label: t("holdings.debts_total"), figure: answerMoney(h.debtCents!) }] : []),
    ...(withoutBalance > 0 ? [{ label: t("holdings.debts_known"), figure: answerMoney(h.knownDebtCents), chip: { text: t("holdings.debts_without_balance", { count: withoutBalance }), href: lackingDebts(h) > 0 ? null : LOANS_LIST_HASH } }] : []),
    ...(buffer !== null ? [{ label: t("rpt.sec_buffer"), figure: t("holdings.buffer_months", { months: oneDecimal(buffer) }) }] : []),
  ];
  return (
    <section id="varat" className="card bal-hero" aria-label={lead.label}>
      <div className="bal-hero-main">
        <p className="kicker">{lead.label}</p>
        <p className="bal-hero-fig">
          <Figure text={lead.figure} size="l" />
        </p>
        {lead.change && (
          <p className="bal-chip-line">
            {lead.change.cents === 0 ? (
              <span className="bal-chip">{money(0, false)}</span>
            ) : (
              <span className={lead.change.cents > 0 ? "bal-chip good" : "bal-chip bad"}>
                {lead.change.cents > 0 ? "▲" : "▼"} {signedMoney(lead.change.cents)}
              </span>
            )}
            <span className="bal-chip-since">{t("rpt.bal_since", { date: date(lead.change.from, today) })}</span>
          </p>
        )}
      </div>
      {facts.length > 0 && (
        <dl className="bal-facts">
          {facts.map((f) => (
            <div key={f.label} className="bal-fact">
              <dt className="kicker">{f.label}</dt>
              <dd>
                <Figure text={f.figure} size="m" />
                {f.chip &&
                  (f.chip.href === null ? (
                    <span className="bal-fact-chip">{f.chip.text}</span>
                  ) : (
                    <a className="bal-fact-chip" href={f.chip.href}>
                      {f.chip.text}
                    </a>
                  ))}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
