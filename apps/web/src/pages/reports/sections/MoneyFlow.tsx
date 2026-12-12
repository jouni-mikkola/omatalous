// Decision: how much of the household's life is paid with credit or savings, and how large a cut would end it (reads moneyFlow)
import { useState } from "react";
import { MoneyFlowMonths, MoneyFlowSide } from "../../../charts/forms/MoneyFlow.tsx";
import { ChartWithTable } from "../../../components/table/selection.tsx";
import { type Column, Table } from "../../../components/table/Table.tsx";
import { HeroFigure } from "../../../components/HeroFigure.tsx";
import { answerMoney, monthLong } from "../../../format.ts";
import type { ReportsData } from "../../../types.ts";
import type { ReportSection, SectionProps } from "../types.ts";
import { t } from "../../../text.ts";
import "../../../styles/report-months.css";

type Band = ReportsData["moneyFlow"]["sources"][number];

/** The bands that move credit or savings: drawn from, put aside or paid back. */
const CREDIT_OR_SAVINGS = new Set(["savings", "credit", "saved", "repaid"]);

type Unsplit = ReportsData["moneyFlow"]["unsplitBy"][number];

/** Where each reason is settled: the loan's terms in Tarkistettavat, or the list of loans to save the payee as one; a card bill and a collection have no place to fix. */
const UNSPLIT_FIX: Record<Unsplit["reason"], string | null> = { no_plan: "#/review?item=loan-terms", no_loan: "#/balances", card: null, card_history: null, collection: null };

/** What is missing for each reason, as the table words it. */
const unsplitMissing = (reason: Unsplit["reason"]): string => {
  switch (reason) {
    case "no_plan":
      return t("rpt.mf_unsplit_no_plan");
    case "no_loan":
      return t("rpt.mf_unsplit_no_loan");
    case "card":
      return t("rpt.mf_unsplit_card");
    case "card_history":
      return t("rpt.mf_unsplit_card_history");
    case "collection":
      return t("rpt.mf_unsplit_collection");
  }
};

/** The unsplit debt per payee and what is missing for each. */
function UnsplitTable({ groups }: { groups: Unsplit[] }) {
  const columns: Column<Unsplit>[] = [
    { key: "payee", label: t("rpt.mf_unsplit_payee"), kind: "text", rowHead: true, cell: (g) => g.label, csv: (g) => g.label },
    { key: "sum", label: t("rpt.sum"), kind: "money", main: true, precision: "euros", cents: (g) => g.cents },
    {
      key: "missing",
      label: t("rpt.mf_unsplit_missing"),
      kind: "text",
      cell: (g) => {
        const text = unsplitMissing(g.reason);
        const fix = UNSPLIT_FIX[g.reason];
        return fix ? <a href={fix}>{text}</a> : text;
      },
      csv: (g) => unsplitMissing(g.reason),
    },
  ];
  return <Table<Unsplit> caption={t("rpt.mf_unsplit_by")} rows={groups} rowKey={(g) => g.key} columns={columns} search={false} toolbar={false} csv={false} />;
}

/** The filter of Tapahtumat that lists the rows of a band, for the bands that are the rows of one category; the others are sums with no rows of their own. */
function rowsFilter(band: Band): string | null {
  if (band.id.startsWith("category:") && !band.id.endsWith(":returned")) return `category=${encodeURIComponent(band.id.slice("category:".length))}`;
  if (band.id === "credit") return "category=credit_draw";
  return null;
}

/**
 * Rahan käyttö: one panel. The whole money of the picked month or period is its figure, with the debt that is not split as a line under it,
 * the months are the row under the name, and the sources and the uses stand side by side as lists with a bar per band.
 * The payees of the debt that is not split are one fold under it.
 */
function MoneyFlowSection({ ctx }: SectionProps) {
  const r = ctx.data.moneyFlow;
  const [pickedMonth, pick] = useState<string | null>(null);
  const month = r.months.find((m) => m.month === pickedMonth) ?? null;
  const shown = month ?? { ...r, from: r.months[0]?.from ?? ctx.range.from, to: r.months.at(-1)?.to ?? ctx.range.to, creditCents: r.sources.find((b) => b.id === "credit")?.cents ?? 0, creditCoverCents: r.creditCoverCents };
  // a band of one category has the colour the category has on every page; the other bands have none
  const tints = new Map((ctx.data.spendingMonths?.categories ?? []).map((c) => [c.category, c.tint]));
  const tintOf = (band: Band): number | null => (band.id.startsWith("category:") ? (tints.get(band.id.slice("category:".length).replace(/:returned$/, "")) ?? null) : null);
  const href = (band: Band) => {
    const filter = rowsFilter(band);
    return filter ? `#/transactions?${filter}&from=${shown.from}&to=${shown.to}` : null;
  };
  // the months the figures leave out, as Tulot ja menot and Vuosi say them
  const spending = ctx.data.spendingMonths;
  const missing = spending ? spending.months.filter((m, i) => !spending.complete[i] && !r.months.some((x) => x.month === m)) : [];
  const monthWord = (m: string) => monthLong(m).replace(/ \d{4}$/, "");
  const leftOut = missing.filter((m) => m !== ctx.running).map(monthWord);
  const inProgress = missing.filter((m) => m === ctx.running).map(monthWord);
  const credit = shown.creditCents > 0;
  // the cover is a line only when the credit drawn paid for less than it came to
  const cover = credit && shown.creditCoverCents < shown.creditCents;
  const unsplitCents = shown.uses.find((b) => b.id === "unsplit")?.cents ?? 0;
  // Menot of Vuosi and Tulot ja menot count no money set aside, so the uses differ from them unless nothing was set aside
  const spentLine = shown.spentCents > 0 && shown.spentCents !== shown.totalCents ? t("rpt.mf_spent", { sum: answerMoney(shown.spentCents) }) + (shown.fromSavingsCents > 0 ? t("rpt.mf_spent_savings", { sum: answerMoney(shown.fromSavingsCents) }) : "") : null;
  return (
    <div className="ms" id={section.id}>
      <section className="panel panel-sand ms-panel" aria-label={section.title}>
        <header className="ms-head">
          <h2 className="finding">{section.title}</h2>
        </header>
        {r.months.length > 1 && <MoneyFlowMonths months={r.months.map((m) => m.month)} picked={month?.month ?? null} onPick={pick} />}
        {(leftOut.length > 0 || inProgress.length > 0) && (
          <p className="muted small">{[...(leftOut.length > 0 ? [t("rpt.left_out", { months: leftOut.join(", ") })] : []), ...inProgress.map((m) => t("story.running", { month: m }))].join(" ")}</p>
        )}
        <div className="ms-readout">
          <div>
            <p className="kicker ms-label">{t("rpt.mf_total")}</p>
            <HeroFigure text={answerMoney(shown.totalCents)} />
          </div>
          {(cover || unsplitCents > 0) && (
            <ul className="ms-rows">
              {cover && (
                <li>
                  <span>{t("rpt.mf_cover")}</span>
                  <b className="num">{answerMoney(shown.creditCoverCents)}</b>
                </li>
              )}
              {unsplitCents > 0 && (
                <li>
                  <span>{t("rpt.mf_unsplit")}</span>
                  <b className="num">{answerMoney(unsplitCents)}</b>
                </li>
              )}
            </ul>
          )}
        </div>
        <div className="mf-sides">
          <MoneyFlowSide name={t("rpt.mf_sources")} side={shown.sources} totalCents={shown.totalCents} href={href} tintOf={tintOf} />
          <MoneyFlowSide name={t("rpt.mf_uses")} side={shown.uses} totalCents={shown.totalCents} href={href} tintOf={tintOf} />
        </div>
        {spentLine && <p className="muted small">{spentLine}</p>}
      </section>
      {shown.unsplitBy.length > 0 && <ChartWithTable chart={null} title={t("rpt.mf_unsplit_by")} rows={shown.unsplitBy.length} table={<UnsplitTable groups={shown.unsplitBy} />} />}
    </div>
  );
}

export const section: ReportSection = {
  id: "rahan-kulku",
  get title() {
    return t("rpt.mf_title");
  },
  order: 15,
  page: "reports",
  reports: ["moneyFlow", "spendingMonths"],
  // a household that drew on neither credit nor savings and paid back or put aside none has no decision here: the months of Tulot ja menot already say what came in and went out
  visible: (ctx) => [...(ctx.data.moneyFlow?.sources ?? []), ...(ctx.data.moneyFlow?.uses ?? [])].some((b) => CREDIT_OR_SAVINGS.has(b.id) && b.cents > 0),
  open: true,
  Component: MoneyFlowSection,
};
