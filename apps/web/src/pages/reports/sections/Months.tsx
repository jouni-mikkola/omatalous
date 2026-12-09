// Decision: is the household spending more than it earns, month after month, and is this month on its usual course
import { MonthBars } from "../../../charts/MonthBars.tsx";
import { answerMoney, rowMoney, signedMoney } from "../../../format.ts";
import { t } from "../../../text.ts";
import type { ReportsData } from "../../../types.ts";
import type { ReactNode } from "react";
import { ReportPanel } from "../../../charts/forms/parts.tsx";
import { ChartWithTable } from "../../../components/table/selection.tsx";
import { Table } from "../../../components/table/Table.tsx";
import { type Month, monthColumns } from "../../../components/table/month-columns.ts";
import { monthName } from "../../../month-name.ts";
import { KeyValue } from "../../../components/table/KeyValue.tsx";
import { cashflowSpendPanel } from "../MenotPanels.tsx";
import { partialMonths } from "../partial-months.ts";
import { Tiles, type TileItem } from "../../../components/Tiles.tsx";
import { BentoFigure, Chip, Hero, NetBars } from "../Bento.tsx";
import type { ReportSection, SectionProps } from "../types.ts";

type Gap = NonNullable<ReportsData["cashflowMonths"]["gap"]>;

/** The gap of the complete months as a tile; its panel names the base and what the gap holds. */
const gapTile = (gap: Gap): TileItem => ({ label: t("rpt.gap_tile"), figure: answerMoney(gap.gapCents), tone: "bad", panel: { label: t("rpt.fp_gap_title"), content: <p className="fig-pop-text">{t("rpt.gap_tile_note")}</p> } });

type Overview = ReportsData["cashflowMonths"];

/** The panel of Tulot: the complete months' income as the server counted it, and its total. Names the base the tile averages over. */
function incomePanel(overview: Overview, ctx: SectionProps["ctx"]): TileItem["panel"] {
  const complete = overview.completeTotals;
  if (!complete) return undefined;
  const whole = overview.months.filter((m) => m.complete && m.incomeCents !== null && m.spendCents !== null);
  return {
    label: t("rpt.fp_income_title"),
    content: <KeyValue items={[...whole.map((m) => [monthName(m, ctx.running), rowMoney(m.incomeCents ?? 0)] as const), [t("rpt.fp_total"), rowMoney(complete.incomeCents), "total"]]} />,
  };
}

/**
 * What the complete months of the period came to. The first figure is the answer, as the dark panel with its colour: the
 * gap when they took more than they earned, else the income less the spending. Beside it the income with its average
 * month and the spending as tiles. Nothing without a complete month or a gap.
 */
export function CashflowLead({ ctx }: SectionProps) {
  const overview = ctx.data.cashflowMonths;
  if (!overview) return null;
  const { completeTotals: complete, gap } = overview;
  const gapParts = gap ? gapTile(gap) : null;
  // the months that have both sums, whole or not: the bars say which are whole
  const net = overview.months.filter((m) => m.incomeCents !== null && m.spendCents !== null).map((m) => ({ month: m.month, netCents: (m.incomeCents ?? 0) - (m.spendCents ?? 0), complete: m.complete }));
  const answer = (item: TileItem) => (
    <Hero kicker={item.label} figure={<BentoFigure text={item.figure} panel={item.panel} />} tone={item.tone} chips={item.note && <Chip>{item.note}</Chip>}>
      {net.length > 1 && <NetBars months={net} onDark />}
    </Hero>
  );
  if (complete === null) return gapParts ? <div className="q-lead">{answer(gapParts)}</div> : null;
  const netPanel = {
    label: t("rpt.fp_net_title"),
    content: <KeyValue items={[[t("rpt.strip_income"), rowMoney(complete.incomeCents)], [t("rpt.strip_spent"), rowMoney(-complete.spendCents)], [t("rpt.strip_net"), rowMoney(complete.netCents), "total"]]} />,
  };
  const netTile: TileItem = { label: t("rpt.strip_net"), figure: signedMoney(complete.netCents), tone: complete.netCents < 0 ? "bad" : "good", panel: netPanel, note: t("rpt.strip_average", { sum: signedMoney(complete.averageNetCents) }) };
  const items: TileItem[] = [
    { label: t("rpt.strip_income"), figure: answerMoney(complete.incomeCents), panel: incomePanel(overview, ctx), note: t("rpt.strip_average", { sum: answerMoney(complete.averageIncomeCents) }) },
    { label: t("rpt.strip_spent"), figure: answerMoney(complete.spendCents), panel: cashflowSpendPanel(ctx) },
  ];
  return (
    <div className="q-lead">
      {answer(gapParts ?? netTile)}
      <div className="q-tiles">
        <Tiles items={items} />
      </div>
    </div>
  );
}

type Trend = NonNullable<ReportsData["cashflowMonths"]["trend"]>;

/** Under the bars: the recent months' mean spending, the change against the base's and the base's, as the server counted them. Less spending is good news. */
function TrendChips({ trend }: { trend: Trend }) {
  const diff = Math.abs(trend.diffCents);
  const flat = Math.round(diff / 100) === 0;
  const key = flat ? "rpt.trend_same" : trend.diffCents < 0 ? "rpt.trend_less" : "rpt.trend_more";
  return (
    <div className="q-chips q-trend">
      <Chip>{t("rpt.trend_recent", { months: trend.recentMonths.length, sum: answerMoney(trend.recentAverageCents) })}</Chip>
      <Chip tone={flat ? undefined : trend.diffCents < 0 ? "good" : "bad"}>
        {!flat && <span aria-hidden="true">{trend.diffCents < 0 ? "▼" : "▲"} </span>}
        {t(key, { diff: answerMoney(diff) })}
      </Chip>
      <Chip>{t("rpt.trend_base", { months: trend.baseMonths, sum: answerMoney(trend.baseAverageCents) })}</Chip>
    </div>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return (
    <ReportPanel id={section.id} title={section.title}>
      {children}
    </ReportPanel>
  );
}

/**
 * Tulot ja menot: the months of the chosen period as bars of income and spending (MonthBars), the running month marked
 * as not whole and the usual month's spending as a line. A month opens its rows. The months come from `cashflowMonths`,
 * which Yhteenveto's twelve months are built from too, so a month has one sum in both places. The tiles above it
 * (`CashflowLead`) say what the complete months came to.
 */
function Months({ ctx }: SectionProps) {
  const overview = ctx.data.cashflowMonths;
  if (!overview || overview.months.length === 0) return null;
  // a month's two bars have one look, and the other charts of the page draw the month the same way (`partialMonths`)
  const partial = partialMonths(ctx);
  const columns = monthColumns(overview.months, ctx.running);
  const { trend } = overview;
  return (
    <Panel>
      <ChartWithTable
        title={t("table.folded_months")}
        rows={overview.months.length}
        chart={
          <>
            <MonthBars overview={overview} today={ctx.meta.today} incomePartial={partial} trend={trend} />
            {trend && <TrendChips trend={trend} />}
          </>
        }
        table={<Table<Month> caption={t("rpt.sec_cashflow")} rows={overview.months} rowKey={(m) => m.month} columns={columns} search={false} />}
      />
    </Panel>
  );
}

export const section: ReportSection = {
  id: "tulot-ja-menot",
  get title() {
    return t("rpt.sec_cashflow");
  },
  order: 10,
  page: "reports",
  // the income report is read for the months it counts incomplete (`partialMonths`), which hatch the bars
  reports: ["income", "cashflowMonths", "figureParts"],
  visible: (ctx) => ctx.meta.accounts.length > 0,
  open: true,
  Component: Months,
};
