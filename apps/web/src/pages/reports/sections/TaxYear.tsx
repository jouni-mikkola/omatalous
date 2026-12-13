// Decision: which rows of one calendar year the household checks against the pre-filled tax return, and whether a refund or a residual tax is on the accounts
import { formatFiRange, messageIn, taxYearCsv, type TaxRow } from "@banking/core";
import "../../../styles/sheets.css";
import { query } from "../../../api.ts";
import { Empty } from "../../../components/ui/Empty.tsx";
import { Notice } from "../../../components/ui/Notice.tsx";
import { useApi } from "../../../hooks.ts";
import { HeroFigure } from "../../../components/HeroFigure.tsx";
import { SheetActions } from "../../../components/SheetActions.tsx";
import { type Column, Table } from "../../../components/table/Table.tsx";
import { answerMoney, date, language, money } from "../../../format.ts";
import { t } from "../../../text.ts";
import type { ReportsData } from "../../../types.ts";
import type { ReportSection, SectionProps } from "../types.ts";
import "../../../styles/report-months.css";
import { TAX_YEAR_ID } from "./ids.ts";

type TaxYearReport = ReportsData["taxYear"];

/** The rows are checked against the return to the cent, so they print cents: whole euros here would round one row differently than the income table does, which rounds its sources together. */
const rowScale = (rows: readonly { cents: number }[]) =>
  rows.length > 1 && rows.every((r) => r.cents >= 0) ? rows.reduce((max, r) => Math.max(max, r.cents), 0) : 0;

const rowColumns = (scale: number): Column<TaxRow>[] => [
  { key: "name", label: t("sheet.name"), kind: "text", rowHead: true, cell: (r) => r.name },
  { key: "date", label: t("sheet.date"), kind: "date", cell: (r) => date(r.date) },
  { key: "amount", label: t("sheet.amount"), kind: "money", main: true, precision: "cents", cents: (r) => r.cents,
    bar: scale > 0 ? { max: scale, value: (r) => r.cents, tone: "neutral" } : undefined },
];

type TaxIncomeRow = TaxYearReport["income"]["types"][number];

/** The income of the year by source, the sum the income report gives for each type; the sheet prints it with the rest. */
const incomeColumns = (scale: number): Column<TaxIncomeRow>[] => [
  { key: "name", label: t("sheet.name"), kind: "text", rowHead: true, cell: (r) => r.label },
  {
    key: "amount", label: t("sheet.amount"), kind: "money", main: true, precision: "cents", cents: (r) => r.totalCents,
    bar: scale > 0 ? { tone: "income", value: (r) => r.totalCents, max: scale } : undefined,
  },
];

/** One table of income types with its total; none when there are no types. */
function IncomeRows({ caption, rows, totalCents }: { caption: string; rows: readonly TaxIncomeRow[]; totalCents: number }) {
  if (rows.length === 0) return null;
  const scale = rows.length > 1 && rows.every((r) => r.totalCents >= 0) ? totalCents : 0;
  return (
    <>
      <h3 className="list-title sheet-part">{caption}</h3>
      <Table<TaxIncomeRow> caption={caption} rows={rows} rowKey={(x) => x.type} columns={incomeColumns(scale)} total={{ label: t("sheet.total"), cells: { amount: money(totalCents) } }} toolbar={false} />
    </>
  );
}

/** A part with no rows is left out: a "no rows" line under a heading says nothing the household can act on. A sum that is not known stays, so it never reads as nothing. */
function Rows({ caption, rows, total }: { caption: string; rows: readonly TaxRow[]; total?: { label: string; cents: number | null } }) {
  if (rows.length === 0 && total?.cents !== null) return null;
  return (
    <>
      <h3 className="list-title sheet-part">{caption}</h3>
      <Table<TaxRow> caption={caption} rows={rows} rowKey={(r) => r.id} columns={rowColumns(rowScale(rows))} total={total && { label: total.label, cells: { amount: total.cents === null ? "–" : money(total.cents) } }} toolbar={false} />
    </>
  );
}

/** A year with nothing to check against the tax return has no rows to list. An interest sum that is not known counts as something. */
export const hasTaxRows = (r: TaxYearReport): boolean =>
  r.interest.cents === null || r.income.types.length + r.refunds.rows.length + r.interest.rows.length + r.loanPayments.length + r.household.rows.length + r.residual.rows.length > 0;

/** The sheet of one year: a panel with the year's income, its range and Tulosta and Lataa CSV, and the tables under it on the page's own ground. */
export function TaxYearSheet({ r, label }: { r: TaxYearReport; label: (categoryId: string) => string }) {
  if (!hasTaxRows(r)) return <div id={TAX_YEAR_ID}><Empty>{t("tax.empty", { year: r.year })}</Empty></div>;
  const say = (code: Parameters<typeof messageIn>[1], params?: Record<string, string | number>) => messageIn(language(), code, params as never);
  const loanScale = rowScale(r.loanPayments);
  const earned = r.income.types.filter((x) => x.earned);
  const claims = r.income.types.filter((x) => x.type === "expense_claim");
  const other = r.income.types.filter((x) => !x.earned && x.type !== "expense_claim");
  return (
    <div className="ms tax" id={TAX_YEAR_ID} aria-labelledby={`${TAX_YEAR_ID}-h`} role="region">
      <section className="panel panel-lime ms-panel tax-strip">
        <div>
          <h2 className="finding" id={`${TAX_YEAR_ID}-h`}>
            {t("tax.title")}
          </h2>
          <p className="kicker ms-label">{t("tax.earned")} {formatFiRange(r.range.from, r.range.to, language())}</p>
          {r.income.types.length > 0 && <HeroFigure text={answerMoney(r.income.earnedCents)} />}
        </div>
        <span className="tax-actions">
          <SheetActions id={TAX_YEAR_ID} name={t("tax.csv_name")} csv={() => taxYearCsv(r, say, label)} />
        </span>
        {r.dataFrom !== null && <Notice tone="warning">{t("tax.data_from", { date: date(r.dataFrom) })}</Notice>}
      </section>
      <div className="tax-tables">
        <IncomeRows caption={t("tax.income")} rows={earned} totalCents={r.income.earnedCents} />
        <IncomeRows caption={t("tax.claims")} rows={claims} totalCents={r.income.claimsCents} />
        <IncomeRows caption={t("tax.other_income")} rows={other} totalCents={r.income.otherCents} />
        <Rows caption={t("tax.refunds")} rows={r.refunds.rows} />
        <Rows caption={t("tax.interest")} rows={r.interest.rows} total={{ label: t("sheet.total"), cents: r.interest.cents }} />
        {r.loanPayments.length > 0 && (
          <>
            <h3 className="list-title sheet-part">{t("tax.loans")}</h3>
            <Table<(typeof r.loanPayments)[number]>
              caption={t("tax.loans")}
              rows={r.loanPayments}
              rowKey={(p) => p.category}
              columns={[
                { key: "category", label: t("tax.category"), kind: "text", rowHead: true, cell: (p) => label(p.category) },
                { key: "count", label: t("tax.count"), kind: "count", cell: (p) => String(p.count) },
                { key: "amount", label: t("sheet.amount"), kind: "money", main: true, precision: "cents", cents: (p) => p.cents,
                  bar: loanScale > 0 ? { max: loanScale, value: (p) => p.cents, tone: "debt" } : undefined },
              ]}
              toolbar={false}
            />
          </>
        )}
        <Rows caption={t("tax.household")} rows={r.household.rows} total={{ label: t("tax.household_total"), cents: r.household.cents }} />
        <Rows caption={t("tax.residual")} rows={r.residual.rows} />
      </div>
    </div>
  );
}

export const section: ReportSection = {
  id: TAX_YEAR_ID,
  // read when drawn, so the nav follows the member's language
  get title() {
    return t("tax.title");
  },
  order: 140,
  page: "reports",
  reports: ["taxYear"],
  // An empty January still needs a way to open the previous year.
  visible: ({ data, address, meta }) => address?.get("q") === TAX_YEAR_ID || hasTaxRows(data.taxYear) || meta.accounts.length > 0,
  Component: TaxYear,
};

/** A tax return is per person, so under the household scope the sheet asks for the member's own accounts by itself. */
function TaxYear({ ctx }: SectionProps) {
  const path = ctx.scope === "own" ? null : `/api/reports${query({ ...ctx.range, scope: "own", reports: "taxYear" })}`;
  const { data, error } = useApi<Pick<ReportsData, "taxYear">>(path);
  if (ctx.scope === "own") return <TaxYearSheet r={ctx.data.taxYear} label={ctx.label} />;
  if (!data)
    return (
      <div id={TAX_YEAR_ID}>{error ? <Notice tone="error">{error}</Notice> : <Empty>{t("rpt.loading")}</Empty>}</div>
    );
  return <TaxYearSheet r={data.taxYear} label={ctx.label} />;
}
