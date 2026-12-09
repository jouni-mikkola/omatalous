// Decision: how much of the household's life is paid with credit or savings, and how large a cut would end it (reads moneyFlow)
import { useState } from "react";
import { MoneyFlow, MoneyFlowMonths } from "../../../charts/forms/MoneyFlow.tsx";
import { ReportPanel } from "../../../charts/forms/parts.tsx";
import { ChartWithTable } from "../../../components/table/selection.tsx";
import { type Column, Table } from "../../../components/table/Table.tsx";
import { Tiles, type TileItem } from "../../../components/Tiles.tsx";
import { answerMoney, money, monthLong } from "../../../format.ts";
import type { ReportsData } from "../../../types.ts";
import type { ReportSection, SectionProps } from "../types.ts";
import { t, tn } from "../../../text.ts";

type Band = ReportsData["moneyFlow"]["sources"][number];

/** The bands that move credit or savings: drawn from, put aside or paid back. */
const CREDIT_OR_SAVINGS = new Set(["savings", "credit", "saved", "repaid"]);

/** One side of the picture as a list: the bands and their equal total. */
function Side({ caption, bands, totalCents }: { caption: string; bands: Band[]; totalCents: number }) {
  const columns: Column<Band>[] = [
    { key: "band", label: caption, kind: "text", rowHead: true, cell: (b) => b.label, csv: (b) => b.label },
    { key: "sum", label: t("rpt.sum"), kind: "money", main: true, precision: "cents", cents: (b) => b.cents },
  ];
  return <Table<Band> caption={caption} rows={bands} rowKey={(b) => b.id} columns={columns} total={{ label: t("rpt.total"), cells: { sum: money(totalCents) } }} search={false} toolbar={false} csv={false} />;
}

type Unsplit = ReportsData["moneyFlow"]["unsplitBy"][number];

/** Where each reason is settled: the loan's terms in Tarkistettavat, or the list of loans to save the payee as one; a card bill and a collection have no place to fix. */
const UNSPLIT_FIX: Record<Unsplit["reason"], string | null> = { no_plan: "#/review?item=loan-terms", no_loan: "#/balances", card: null, collection: null };

/** What is missing for each reason, as the table words it. */
const unsplitMissing = (reason: Unsplit["reason"]): string => {
  switch (reason) {
    case "no_plan":
      return t("rpt.mf_unsplit_no_plan");
    case "no_loan":
      return t("rpt.mf_unsplit_no_loan");
    case "card":
      return t("rpt.mf_unsplit_card");
    case "collection":
      return t("rpt.mf_unsplit_collection");
  }
};

/** The unsplit debt per payee and what is missing for each. */
function UnsplitTable({ groups }: { groups: Unsplit[] }) {
  const columns: Column<Unsplit>[] = [
    { key: "payee", label: t("rpt.mf_unsplit_payee"), kind: "text", rowHead: true, cell: (g) => g.label, csv: (g) => g.label },
    { key: "sum", label: t("rpt.sum"), kind: "money", main: true, precision: "cents", cents: (g) => g.cents },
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

function MoneyFlowSection({ ctx }: SectionProps) {
  const r = ctx.data.moneyFlow;
  const [pickedMonth, pick] = useState<string | null>(null);
  const month = r.months.find((m) => m.month === pickedMonth) ?? null;
  const shown = month ?? { ...r, from: r.months[0]?.from ?? ctx.range.from, to: r.months.at(-1)?.to ?? ctx.range.to, creditCents: r.sources.find((b) => b.id === "credit")?.cents ?? 0, creditCoverCents: r.creditCoverCents };
  // the cover is a tile only when the credit drawn paid for less than it came to
  const tiles: TileItem[] = [
    { label: t("rpt.mf_credit"), figure: answerMoney(shown.creditCents), note: month ? undefined : t("rpt.strip_average", { sum: answerMoney(r.creditPerMonthCents) }) },
    ...(shown.creditCoverCents < shown.creditCents ? [{ label: t("rpt.mf_cover"), figure: answerMoney(shown.creditCoverCents) }] : []),
  ];
  // a band of one category has the colour the category has on every page; the other bands have none
  const tints = new Map((ctx.data.spendingMonths?.categories ?? []).map((c) => [c.category, c.tint]));
  const tintOf = (band: Band): number | null => (band.id.startsWith("category:") ? (tints.get(band.id.slice("category:".length).replace(/:returned$/, "")) ?? null) : null);
  const href = (band: Band) => {
    const filter = rowsFilter(band);
    return filter ? `#/transactions?${filter}&from=${shown.from}&to=${shown.to}` : null;
  };
  // the picture covers the complete months only, so the months of the period it leaves out are named (the category list of Menot kategorioittain counts every month)
  const spending = ctx.data.spendingMonths;
  const left = spending ? spending.months.filter((_, i) => !spending.complete[i]) : [];
  const counted = tn(r.monthCount, "rpt.mf_base_one", "rpt.mf_base_many");
  const base = left.length > 0 ? t("rpt.mf_base_left", { base: counted, months: left.map((m) => monthLong(m)).join(", ") }) : counted;
  return (
    <ReportPanel id={section.id} title={section.title} datum={month ? undefined : base}>
      {shown.creditCents > 0 && <Tiles items={tiles} />}
      {r.months.length > 1 && <MoneyFlowMonths months={r.months.map((m) => m.month)} picked={month?.month ?? null} onPick={pick} />}
      <ChartWithTable
        rows={shown.sources.length + shown.uses.length}
        chart={<MoneyFlow sources={shown.sources} uses={shown.uses} href={href} tintOf={tintOf} />}
        table={
          <>
            <Side caption={t("rpt.mf_sources")} bands={shown.sources} totalCents={shown.totalCents} />
            <Side caption={t("rpt.mf_uses")} bands={shown.uses} totalCents={shown.totalCents} />
          </>
        }
      />
      {shown.unsplitBy.length > 0 && <UnsplitTable groups={shown.unsplitBy} />}
    </ReportPanel>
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
