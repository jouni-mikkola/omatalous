import { useEffect } from "react";
import { query } from "../../api.ts";
import { CADENCE_LABEL, date, money } from "../../format.ts";
import { useApi } from "../../hooks.ts";
import { t } from "../../text.ts";
import type { Scope } from "../../types.ts";

interface MerchantHistory {
  merchant: string;
  count: number;
  outCents: number;
  inCents: number;
  firstDate: string;
  lastDate: string;
  category: string;
  /** The figure Kauppiaat shows: an active series' own, else the last complete months (`months`) and their average. */
  monthly: { monthlyCents: number | null; yearCents: number; months: number; fromSeries: boolean };
  recurring: { cadence: string; active: boolean; nextDate: string | null; typicalAmountCents: number } | null;
}

/**
 * The whole history of the merchant the list is filtered to, whatever period or account the filters below
 * pick. It loads on its own, so a slow history never holds the list back. `alone`: the merchant is the only filter,
 * so the strip above already says what was paid, received and how many rows: the card does not say it again.
 */
export function MerchantSummary({ merchant, scope, refresh, alone, categoryLabel }: { merchant: string; scope: Scope; refresh: number; alone: boolean; categoryLabel: (id: string) => string }) {
  const { data, reload } = useApi<{ summary: MerchantHistory | null }>(`/api/merchants/summary${query({ merchant, scope })}`);
  // a category changed in the list below moves the category shown here
  useEffect(() => {
    if (refresh > 0) reload();
  }, [refresh, reload]);
  const s = data?.summary;
  if (!s || s.merchant !== merchant) return null;
  const facts: [string, string][] = [];
  if (!alone) {
    if (s.outCents > 0) facts.push([t("tx.sum_out"), money(s.outCents)]);
    if (s.inCents > 0) facts.push([t("tx.sum_in"), money(s.inCents)]);
    facts.push([t("tx.payments"), String(s.count)]);
  }
  const m = s.monthly;
  if (m.fromSeries) facts.push([t("tx.per_month"), m.monthlyCents === null ? "–" : money(m.monthlyCents)], [t("tx.per_year"), money(m.yearCents)]);
  else if (m.monthlyCents) facts.push([m.months === 1 ? t("tx.last_full_month") : t("tx.last_months", { months: m.months }), money(m.yearCents)], [t("tx.per_month"), money(m.monthlyCents)]);
  facts.push([t("tx.first"), date(s.firstDate)], [t("tx.latest"), date(s.lastDate)]);
  if (s.recurring?.active) {
    facts.push([t("tx.repeats"), CADENCE_LABEL[s.recurring.cadence] ?? s.recurring.cadence]);
    if (s.recurring.nextDate) facts.push([t("tx.next_expected"), date(s.recurring.nextDate)]);
  }
  return (
    <section className="card" aria-label={t("tx.summary_of", { merchant: s.merchant })}>
      <div className="card-head">
        <div>
          <h2>{s.merchant}</h2>
          <div className="card-sub">{categoryLabel(s.category)}</div>
        </div>
      </div>
      <dl className="kv">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt className="k">{k}</dt>
            <dd className="v">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
