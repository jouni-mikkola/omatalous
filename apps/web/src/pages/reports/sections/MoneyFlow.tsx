// Decision: how much of the household's life is paid with credit or savings, and how large a cut would end it (reads moneyFlow)
import { useState } from "react";
import { MoneyFlow, MoneyFlowMonths } from "../../../charts/forms/MoneyFlow.tsx";
import { ReportPanel } from "../../../charts/forms/parts.tsx";
import { ChartWithTable } from "../../../components/table/selection.tsx";
import { type Column, Table } from "../../../components/table/Table.tsx";
import { answerMoney, dateRange, money, monthLongIn, plural } from "../../../format.ts";
import type { ReportsData } from "../../../types.ts";
import type { ReportSection, SectionProps } from "../types.ts";
import { t } from "../../../text.ts";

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

/** The filter of Tapahtumat that lists the rows of a band, for the bands that are the rows of one category; the others are sums with no rows of their own. */
function rowsFilter(band: Band): string | null {
  if (band.id.startsWith("category:") && !band.id.endsWith(":returned")) return `category=${encodeURIComponent(band.id.slice("category:".length))}`;
  if (band.id === "credit") return "category=credit_draw";
  return null;
}

/** The sum no evidence splits has no rows of its own to open; the questions of Tarkistettavat are what split it. */
function bandHref(band: Band, from: string, to: string): string | null {
  if (band.id === "unsplit") return "#/review";
  const filter = rowsFilter(band);
  return filter ? `#/transactions?${filter}&from=${from}&to=${to}` : null;
}

function MoneyFlowSection({ ctx }: SectionProps) {
  const r = ctx.data.moneyFlow;
  const [pickedMonth, pick] = useState<string | null>(null);
  const month = r.months.find((m) => m.month === pickedMonth) ?? null;
  const shown = month ?? { ...r, from: r.months[0]?.from ?? ctx.range.from, to: r.months.at(-1)?.to ?? ctx.range.to, creditCents: r.sources.find((b) => b.id === "credit")?.cents ?? 0, creditCoverCents: r.creditCoverCents };
  const heroBase = month
    ? t("rpt.mf_hero_month", { month: monthLongIn(month.month).replace(/^./, (c) => c.toUpperCase()), credit: answerMoney(month.creditCents) })
    : t("rpt.mf_hero", { span: dateRange(shown.from, shown.to), months: plural(r.monthCount, t("rpt.mf_ended_month"), t("rpt.mf_ended_months")), credit: answerMoney(shown.creditCents), perMonth: answerMoney(r.creditPerMonthCents) });
  // the cover is added only when the credit drawn paid for less than it came to
  const coverText = shown.creditCoverCents === 0 ? t("rpt.mf_hero_cover_none") : t("rpt.mf_hero_cover", { cover: answerMoney(shown.creditCoverCents) });
  const hero = shown.creditCoverCents < shown.creditCents ? `${heroBase} ${coverText}` : heroBase;
  const href = (band: Band) => bandHref(band, shown.from, shown.to);
  return (
    <ReportPanel id={section.id} title={section.title}>
      {shown.creditCents > 0 && <p className="mf-hero">{hero}</p>}
      {r.months.length > 1 && <MoneyFlowMonths months={r.months.map((m) => m.month)} picked={month?.month ?? null} onPick={pick} />}
      <ChartWithTable
        rows={shown.sources.length + shown.uses.length}
        chart={<MoneyFlow sources={shown.sources} uses={shown.uses} href={href} />}
        table={
          <>
            <Side caption={t("rpt.mf_sources")} bands={shown.sources} totalCents={shown.totalCents} />
            <Side caption={t("rpt.mf_uses")} bands={shown.uses} totalCents={shown.totalCents} />
          </>
        }
      />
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
  reports: ["moneyFlow"],
  // a household that drew on neither credit nor savings and paid back or put aside none has no decision here: the months of Tulot ja menot already say what came in and went out
  visible: (ctx) => [...(ctx.data.moneyFlow?.sources ?? []), ...(ctx.data.moneyFlow?.uses ?? [])].some((b) => CREDIT_OR_SAVINGS.has(b.id) && b.cents > 0),
  open: true,
  Component: MoneyFlowSection,
};
