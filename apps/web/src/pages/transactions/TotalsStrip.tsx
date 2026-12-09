/**
 * What the filtered rows add up to, above the list, as one panel: the money out (or in under an income limit) as the
 * first figure, the other sums beside it, each with its change against the period before (`previous`), and the bars of
 * the period by day beside them. Decision: is this filter's money what the household expected, and when did it move.
 * Every figure is a server field (`/api/transactions`); the web draws them and takes the difference of two of them for a chip.
 */
import { useEffect, useRef, useState } from "react";
import { DeltaChip } from "../../components/DeltaChip.tsx";
import { Figure } from "../../components/Figure.tsx";
import { Segmented } from "../../components/ui/Segmented.tsx";
import { dateRange, money } from "../../format.ts";
import { t, tn } from "../../text.ts";
import { Histogram, type MoneyBin, type Unit, unitTitle } from "./Histogram.tsx";
import type { Period } from "./DateRange.tsx";

export interface Totals {
  total: number;
  /** Null while the server's figures are older than the rows: the strip then says it is updating instead of a sum. */
  inCents: number | null;
  outCents: number | null;
  netCents?: number | null;
  /** What the rows move onto savings or into savings categories, negative when taken out: Tulos is `netCents` less this. */
  savedCents?: number | null;
  /** Tulos of the rows (`totalsOf`): `netCents` less what moved to savings, with the credit the rows draw. */
  leftCents?: number | null;
  span?: Period | null;
  histogram?: { unit: Unit; bins: MoneyBin[] } | null;
}

type Series = "out" | "in";

const signedFigure = (cents: number): string => `${cents > 0 ? "+" : ""}${money(cents, false)}`;

/** `income`: the limit is income only, so the histogram starts on money in. `previous` is the answer for the period before, `previousRange` its days; without them there are no chips. */
export function TotalsStrip({ totals, income, today, onPick, previous, previousRange }: { totals: Totals; income: boolean; today: string; onPick: (p: Period) => void; previous?: Totals | null; previousRange?: Period | null }) {
  const span = totals.span;
  const hist = totals.histogram;
  const [series, setSeries] = useState<Series>(income ? "in" : "out");
  const [seenIncome, setSeenIncome] = useState(income);
  if (seenIncome !== income) {
    setSeenIncome(income);
    setSeries(income ? "in" : "out");
  }
  // the period before the last pick from the histogram, for Escape (one step back in the history, where the pick is the top entry); it holds only while that pick is the period on show
  const [back, setBack] = useState<Period | null>(null);
  // the address once the pick is on show: Escape steps back only while it is still the address, else a later filter change would be undone
  const pickedHash = useRef<string | null>(null);
  const pickShown = back !== null && span != null && back.from === span.from && back.to === span.to;
  useEffect(() => {
    if (!pickShown) pickedHash.current = null;
    else if (pickedHash.current === null) pickedHash.current = window.location.hash;
  }, [pickShown]);
  const pickPeriod = (p: Period) => {
    if (span) setBack(p);
    pickedHash.current = null;
    onPick(p);
  };
  const inSeries = series === "in";
  const histTitle = t(inSeries ? "tx.hist_in" : "tx.hist_out", { unit: hist ? unitTitle(hist.unit) : "" });
  // Käteen jäi says nearly what Erotus says, so it takes Erotus's place when it differs from it
  const shownResult = totals.leftCents !== undefined && totals.leftCents !== null && totals.leftCents !== totals.netCents;
  const known = totals.inCents !== null && totals.outCents !== null;
  const before = previous && previous.inCents !== null && previous.outCents !== null ? previous : null;
  const change = (now: number | null | undefined, then: number | null | undefined): number | null => (now != null && then != null && before ? now - then : null);
  const chip = (cents: number | null, goodWhen: "up" | "down") => cents !== null && <DeltaChip cents={cents} goodWhen={goodWhen} />;
  // the first figure leads; each of the rest is a name, its sum and its change
  const figures: { name: string; text: string; delta: number | null; goodWhen: "up" | "down"; income?: boolean }[] = known
    ? [
        income
          ? { name: t("tx.income"), text: signedFigure(totals.inCents!), delta: change(totals.inCents, before?.inCents), goodWhen: "up", income: true }
          : { name: t("tx.spending"), text: money(-totals.outCents!, false), delta: change(totals.outCents, before?.outCents), goodWhen: "down" },
        income
          ? { name: t("tx.spending"), text: money(-totals.outCents!, false), delta: change(totals.outCents, before?.outCents), goodWhen: "down" }
          : { name: t("tx.income"), text: signedFigure(totals.inCents!), delta: change(totals.inCents, before?.inCents), goodWhen: "up", income: true },
        ...(totals.netCents != null && !shownResult ? [{ name: t("tx.difference"), text: signedFigure(totals.netCents), delta: change(totals.netCents, before?.netCents), goodWhen: "up" as const }] : []),
        ...(totals.savedCents != null && totals.savedCents !== 0 ? [{ name: t(totals.savedCents > 0 ? "tx.saved" : "tx.savings_drawn"), text: money(Math.abs(totals.savedCents), false), delta: null, goodWhen: "up" as const }] : []),
        ...(shownResult && totals.leftCents != null ? [{ name: t("tx.result"), text: signedFigure(totals.leftCents), delta: change(totals.leftCents, before?.leftCents), goodWhen: "up" as const }] : []),
      ]
    : [];
  const picture = hist && hist.bins.length > 1 && (
    <figure className="tx-hist">
      <figcaption className="tx-hist-head">
        <span className="sr-only">{histTitle}</span>
        <Segmented<Series>
          label={t("tx.series")}
          value={series}
          options={[
            { value: "out", label: t("tx.spending") },
            { value: "in", label: t("tx.income") },
          ]}
          onChange={setSeries}
        />
      </figcaption>
      <Histogram key={series} unit={hist.unit} bins={hist.bins} income={inSeries} today={today} last={span?.to ?? today} onPick={pickPeriod} restore={pickShown ? () => { if (window.location.hash === pickedHash.current) window.history.back(); } : null} />
    </figure>
  );
  return (
    <section className="tx-totals" aria-label={t("tx.totals_label")}>
      <div className="tx-sums">
        <p className="tx-totals-meta">
          {span && <span className="tx-totals-span">{dateRange(span.from, span.to)}</span>}
          <span className="tx-totals-count">{tn(totals.total, "tx.event_one", "tx.event_many")}</span>
          {!known && <span className="tx-totals-span">{t("tx.updating")}</span>}
        </p>
        {known && (
          <dl className="tx-totals-kv">
            {figures.map((f, i) => (
              <div key={f.name} className={i === 0 ? "lead" : undefined}>
                <dt>{f.name}</dt>
                <dd className={f.income ? "tx-in" : undefined}>
                  {i === 0 ? <Figure text={f.text} size="l" /> : f.text}
                  {chip(f.delta, f.goodWhen)}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {before && previousRange && <p className="tx-totals-against">{t("tx.against", { range: dateRange(previousRange.from, previousRange.to, today) })}</p>}
      </div>
      {picture}
    </section>
  );
}

/** The strip before the first answer: its own frame at its final size, grey bars where the figures and the bars will stand. */
export function StripSkeleton() {
  return (
    <section className="tx-totals tx-skel" aria-hidden="true">
      <div className="tx-sums">
        <span className="tx-skel-figs">
          <span className="sk-bar sk-fig" />
        </span>
      </div>
      <span className="sk-bar sk-label" />
    </section>
  );
}
