// Decision: which lender takes how much each month, and how much of it was the instalment and how much was paid on top
import { useState } from "react";
import { MonthStack, type StackMonth, type StackPart } from "../../../charts/forms/MonthStack.tsx";
import { LiveReadout } from "../../../charts/kit/Readout.tsx";
import { HeroFigure } from "../../../components/HeroFigure.tsx";
import { type Column, Table } from "../../../components/table/Table.tsx";
import { answerMoney, monthLabel, monthLong } from "../../../format.ts";
import { t } from "../../../text.ts";
import type { ReportSection, SectionProps } from "../types.ts";
import "../../../styles/report-spending.css";

type Lender = SectionProps["ctx"]["data"]["loans"]["paid"]["lenders"][number];

const PARTS = (): StackPart[] => [
  { key: "base", tint: 1, label: t("rpt.dp_base") },
  { key: "extra", tint: 2, label: t("rpt.dp_extra") },
];

const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

/**
 * Lainojen maksut: the last twelve months as columns, the base instalment and what was paid on top of it apart (core
 * `debtPaid`), the readout of the lit month above them, the lenders as a row of switches and as a table. A lender
 * picked keeps only its payments. Every figure is the answer's: the columns add up to the loan categories of the months.
 */
function DebtPaid({ ctx }: SectionProps) {
  const r = ctx.data.loans.paid;
  const [month, setMonth] = useState<string | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const own = r.lenders.find((l) => l.name === picked) ?? null;
  const shown = own ? [own] : r.lenders;
  const n = r.months.length;
  const base = r.months.map((_, i) => sum(shown.map((l) => l.baseCents[i] ?? 0)));
  const extra = r.months.map((_, i) => sum(shown.map((l) => l.extraCents[i] ?? 0)));
  // the newest month that paid anything: the running month has often paid nothing yet, and an empty readout says nothing
  const newest = r.months.reduce((last, _, i) => (base[i]! + extra[i]! > 0 ? i : last), n - 1);
  const at = month !== null && r.months.includes(month) ? r.months.indexOf(month) : newest;
  const months: StackMonth[] = r.months.map((m, i) => ({
    month: m,
    tick: monthLabel(m),
    name: `${monthLong(m)}, ${answerMoney(base[i]! + extra[i]!)}`,
    partial: m === ctx.running,
    cents: [base[i]!, extra[i]!],
    income: null,
  }));
  const lit = hovered ?? at;
  const kicker = t("rpt.eo_of_month", { what: own ? own.name : section.title, month: monthLong(r.months[lit]!) });
  const litCents = base[lit]! + extra[lit]!;
  const columns: Column<Lender>[] = [
    {
      key: "name",
      label: t("rpt.dp_lender"),
      kind: "text",
      rowHead: true,
      cell: (l) => (
        <>
          <span className="loan-name">{l.name}</span>
          {l.ended && <small className="loan-about">{t("rpt.dp_ended")}</small>}
        </>
      ),
      csv: (l) => l.name,
    },
    { key: "now", label: t("rpt.dp_base_now"), kind: "money", precision: "cents", cents: (l) => (l.ended ? null : l.baseNowCents) },
    { key: "base", label: t("rpt.dp_base"), kind: "money", precision: "euros", cents: (l) => sum(l.baseCents), phone: "hide" },
    { key: "extra", label: t("rpt.dp_extra"), kind: "money", precision: "euros", cents: (l) => sum(l.extraCents) },
    { key: "total", label: t("rpt.total"), kind: "money", main: true, precision: "euros", cents: (l) => l.cents },
  ];
  return (
    <div className="ms eo" id={section.id}>
      <section className="panel panel-sand ms-panel" aria-label={section.title}>
        <header className="ms-head">
          <h2 className="finding">{section.title}</h2>
        </header>
        <div className="ms-readout">
          <div>
            <p className="kicker ms-label">{kicker}</p>
            <HeroFigure text={answerMoney(litCents)} />
          </div>
          <ul className="ms-rows">
            <li>
              <span>
                <i className="ms-dot" data-tint={1} aria-hidden="true" /> {t("rpt.dp_base")}
              </span>
              <b className="num">{answerMoney(base[lit]!)}</b>
            </li>
            <li>
              <span>
                <i className="ms-dot" data-tint={2} aria-hidden="true" /> {t("rpt.dp_extra")}
              </span>
              <b className="num">{answerMoney(extra[lit]!)}</b>
            </li>
            <li>
              <span>{t("rpt.period_total")}</span>
              <b className="num">{answerMoney(own ? own.cents : r.totalCents)}</b>
            </li>
          </ul>
        </div>
        <MonthStack months={months} parts={PARTS()} picked={at} hovered={hovered} part={null} onHover={setHovered} onPick={(i) => setMonth(r.months[i]!)} onPart={() => {}} label={t("rpt.dp_chart")} />
        {r.lenders.length > 1 && (
          <div className="eo-kinds" role="group" aria-label={t("rpt.dp_lender")}>
            <button type="button" aria-pressed={own === null} onClick={() => setPicked(null)}>
              {t("rpt.eo_all")}
            </button>
            {r.lenders.map((l) => (
              <button type="button" key={l.name} aria-pressed={own === l} onClick={() => setPicked(own === l ? null : l.name)}>
                {l.name}
                <b className="num">{answerMoney(l.cents)}</b>
              </button>
            ))}
          </div>
        )}
        <LiveReadout text={`${kicker} ${answerMoney(litCents)}`} />
      </section>
      <Table<Lender> caption={t("rpt.dp_caption")} rows={[...r.lenders]} rowKey={(l) => l.name} columns={columns} search={false} toolbar={false} csv={false} />
    </div>
  );
}

export const section: ReportSection = {
  id: "lainojen-maksut",
  get title() {
    return t("rpt.dp_title");
  },
  // under Lainat: what was paid after what is owed
  order: 116,
  page: "balances",
  reports: ["loans"],
  // a household that paid no lender in the twelve months has nothing to show, and neither has an answer kept from before the picture was in it
  visible: (ctx) => (ctx.data.loans.paid?.lenders.length ?? 0) > 0,
  Component: DebtPaid,
};
