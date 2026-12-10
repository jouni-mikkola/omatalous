// Decision: which kind of eating out to cut and which places the money goes to
import { useState } from "react";
import { query } from "../../../api.ts";
import { MonthStack, type StackMonth, type StackPart } from "../../../charts/forms/MonthStack.tsx";
import { LiveReadout } from "../../../charts/kit/Readout.tsx";
import { HeroFigure } from "../../../components/HeroFigure.tsx";
import { type Column, Table } from "../../../components/table/Table.tsx";
import { answerMoney, count, date, monthLabel, monthLong } from "../../../format.ts";
import { t } from "../../../text.ts";
import type { ReportsData } from "../../../types.ts";
import type { ReportSection, SectionProps } from "../types.ts";

type Report = NonNullable<ReportsData["eatingOut"]>;
type Kind = Report["kinds"][number]["kind"];
/** A row of the table: a place with its kinds, the largest sum first. */
type Place = Omit<Report["places"][number], "kind"> & { kinds: Kind[] };

/**
 * The places as the table lists them. With a kind picked, the rows of that kind; with none, one row for a place, so a
 * place with lunches and dinners is one name and one link, and its figures are those of all its rows.
 */
function placesOf(r: Report, kind: Kind | null): Place[] {
  if (kind !== null) return r.places.filter((p) => p.kind === kind).map((p) => ({ ...p, kinds: [p.kind] }));
  const byName = new Map<string, Place>();
  for (const p of r.places) {
    const was = byName.get(p.name);
    if (!was) {
      byName.set(p.name, { ...p, kinds: [p.kind] });
      continue;
    }
    was.kinds.push(p.kind);
    was.cents += p.cents;
    was.visits += p.visits;
    was.perVisitCents = was.visits ? Math.round(was.cents / was.visits) : null;
    if (p.lastDate > was.lastDate) was.lastDate = p.lastDate;
  }
  return [...byName.values()].sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
}

/** A kind has the same colour whatever kinds the period holds. */
const TINT: Record<Kind, number> = { lunch: 1, restaurant: 2, cafe: 3, fast_food: 4, delivery: 5, bar: 6 };
const KIND_LABEL: Record<Kind, () => string> = {
  lunch: () => t("rpt.eo_lunch"),
  restaurant: () => t("rpt.eo_restaurant"),
  cafe: () => t("rpt.eo_cafe"),
  fast_food: () => t("rpt.eo_fast_food"),
  delivery: () => t("rpt.eo_delivery"),
  bar: () => t("rpt.eo_bar"),
};

/** From 14 months on every other tick is named, as in Tulot ja menot. */
const tickOf = (month: string, i: number, n: number): string => (n > 13 && (n - 1 - i) % 2 === 1 ? "" : monthLabel(month));

/**
 * Ulkona syöminen: the months of the period as columns stacked by kind, the readout of the lit month above them, the
 * kinds as a row of switches and the places as one table. A kind picked in the row or on a column dims the others and
 * keeps only its places. Every figure is the answer's.
 */
function EatingOut({ ctx }: SectionProps) {
  const r = ctx.data.eatingOut;
  const [month, setMonth] = useState<string | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [picked, setPicked] = useState<Kind | null>(null);
  if (!r || r.kinds.length === 0) return null;
  const kind = picked !== null && r.kinds.some((k) => k.kind === picked) ? picked : null;
  const n = r.months.length;
  const at = month !== null && r.months.includes(month) ? r.months.indexOf(month) : n - 1;
  const parts: StackPart[] = r.kinds.map((k) => ({ key: k.kind, tint: TINT[k.kind], label: KIND_LABEL[k.kind]() }));
  const months: StackMonth[] = r.months.map((m, i) => ({
    month: m,
    tick: tickOf(m, i, n),
    name: `${monthLong(m)}, ${answerMoney(r.totals[i] ?? 0)}`,
    partial: m === ctx.running,
    cents: r.kinds.map((k) => k.values[i] ?? 0),
    income: null,
  }));
  const lit = hovered ?? at;
  const own = kind === null ? null : r.kinds.find((k) => k.kind === kind)!;
  const litCents = own ? (own.values[lit] ?? 0) : (r.totals[lit] ?? 0);
  const what = own ? KIND_LABEL[own.kind]() : section.title;
  const kicker = t("rpt.eo_of_month", { what, month: monthLong(r.months[lit]!) });
  const places = placesOf(r, kind);
  const largest = Math.max(1, ...places.map((p) => p.cents));
  const columns: Column<Place>[] = [
    { key: "name", label: t("rpt.eo_place"), kind: "text", rowHead: true, sort: (p) => p.name, cell: (p) => <a href={`#/transactions${query({ merchant: p.name, from: r.from, to: r.to })}`}>{p.name}</a>, csv: (p) => p.name },
    {
      key: "kind",
      label: t("rpt.eo_kinds"),
      kind: "text",
      cell: (p) => (
        <span className="eo-kind-set">
          {p.kinds.map((k) => (
            <span className="eo-kind" key={k}>
              <i className="ms-dot" data-tint={TINT[k]} aria-hidden="true" />
              {KIND_LABEL[k]()}
            </span>
          ))}
        </span>
      ),
      csv: (p) => p.kinds.map((k) => KIND_LABEL[k]()).join(", "),
    },
    { key: "visits", label: t("rpt.eo_visits"), kind: "count", sort: (p) => p.visits, cell: (p) => count(p.visits) },
    { key: "last", label: t("rpt.eo_last"), kind: "date", sort: (p) => p.lastDate, cell: (p) => date(p.lastDate, ctx.meta.today), csv: (p) => p.lastDate },
    { key: "per", label: t("rpt.eo_per_visit"), kind: "money", sort: true, precision: "cents", cents: (p) => p.perVisitCents, phone: "hide" },
    { key: "total", label: t("rpt.total"), kind: "money", main: true, sort: true, precision: "cents", cents: (p) => p.cents, bar: { tone: "spending", value: (p) => p.cents, max: largest } },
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
              <span>{t("rpt.period_total")}</span>
              <b className="num">{answerMoney(own ? own.totalCents : r.totalCents)}</b>
            </li>
            <li>
              <span>{t("rpt.eo_visits")}</span>
              <b className="num">{count(own ? own.visits : r.visits)}</b>
            </li>
            <li>
              <span>{t("rpt.eo_places")}</span>
              <b className="num">{count(own ? places.length : r.placeCount)}</b>
            </li>
          </ul>
        </div>
        <MonthStack
          months={months}
          parts={parts}
          picked={at}
          hovered={hovered}
          part={kind}
          onHover={setHovered}
          onPick={(i) => setMonth(r.months[i]!)}
          onPart={(key) => setPicked((was) => (was === key ? null : (key as Kind)))}
          label={t("rpt.eo_chart")}
        />
        <div className="eo-kinds" role="group" aria-label={t("rpt.eo_kinds")}>
          <button type="button" aria-pressed={kind === null} onClick={() => setPicked(null)}>
            {t("rpt.eo_all")}
          </button>
          {r.kinds.map((k) => (
            <button type="button" key={k.kind} aria-pressed={kind === k.kind} onClick={() => setPicked(kind === k.kind ? null : k.kind)}>
              <i className="ms-dot" data-tint={TINT[k.kind]} aria-hidden="true" />
              {KIND_LABEL[k.kind]()}
              <b className="num">{answerMoney(k.totalCents)}</b>
            </button>
          ))}
        </div>
        <LiveReadout text={`${kicker} ${answerMoney(litCents)}`} />
      </section>
      <Table<Place> caption={t("rpt.eo_places")} rows={places} rowKey={(p) => p.name} columns={columns} search={false} />
    </div>
  );
}

export const section: ReportSection = {
  id: "ulkona-syominen",
  get title() {
    return t("rpt.sec_eating");
  },
  order: 45,
  page: "reports",
  reports: ["eatingOut"],
  // a period with no meal out has nothing to show
  visible: (ctx) => (ctx.data.eatingOut?.kinds.length ?? 0) > 0,
  open: true,
  Component: EatingOut,
};
