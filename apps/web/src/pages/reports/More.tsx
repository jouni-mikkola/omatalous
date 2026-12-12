/**
 * Raportit: one question page of `reports/pages/`, the first with something to show for a bare address. It stands in the frame
 * (`reports/Frame.tsx`) beside the list of the four reports. The address names the question (`?q=erittely`), the comparison (`compare=previous`) and the
 * period (`period=12m`). An anchor in an old address (`#kuukaudet`) opens the page that holds that section.
 */
import { t } from "../../text.ts";
import { periodFor, periodRange, shellPeriodsOf } from "../../period.ts";
import { QUESTIONS, type QuestionId } from "@banking/core";
import { type ReactNode, useEffect, useRef } from "react";
import { query } from "../../api.ts";
import { ErrorCard } from "../../components/ErrorCard.tsx";
import { PanelSkeleton } from "../../components/PanelSkeleton.tsx";
import { PeriodSwitch } from "../../components/PeriodSwitch.tsx";
import { useApi } from "../../hooks.ts";
import type { Meta, ReportsData, Scope } from "../../types.ts";
import { TAX_YEAR_ID } from "./sections/ids.ts";
import { reportContext } from "./context.ts";
import { Frame } from "./Frame.tsx";
import { REPORT_PAGES, reportPage, reportsOfPage, visiblePageSections } from "./registry.ts";
import type { ReportContext, ReportRange } from "./types.ts";
import { FoldContext } from "../../components/Section.tsx";
import "../../styles/reports.css";

/** Loading: the frame's own bar with the period switch, and the first panel in its tone at the size it will have, with no figures. */
function ReportsSkeleton({ periodSwitch }: { periodSwitch?: ReactNode }) {
  return (
    <div className="q-frame" aria-busy="true" aria-label={t("rpt.reports_loading")}>
      <div className="q-bar">
        <div className="q-tabs q-tabs-wait" />
        {periodSwitch}
      </div>
      <PanelSkeleton tone="lime" className="reports-wait" />
    </div>
  );
}

/** The questions that have a section to show for this answer, in the order of the list. */
const openQuestions = (ctx: ReportContext): QuestionId[] => REPORT_PAGES.filter((p) => visiblePageSections(ctx, p).length > 0).map((p) => p.id);

/**
 * The question to open: the page that holds the anchored section, else the one `q` names when it has something to show,
 * else the first in the order of the list.
 */
export function questionOf(open: readonly QuestionId[], asked: string | null, anchor: string | undefined): QuestionId {
  const byAnchor = anchor ? REPORT_PAGES.find((p) => open.includes(p.id) && p.sections.some((s) => s.id === anchor))?.id : undefined;
  return byAnchor ?? open.find((id) => id === asked) ?? open[0] ?? QUESTIONS[0];
}

type ReportsProps = { meta: Meta; range: ReportRange; scope: Scope; params?: URLSearchParams; anchor?: string; onQuestion?: (question: string | null) => void };

/** The calendar year follows today, even when the last file import stops in an earlier year. */
export function annualRange(open: URLSearchParams, anchor: string | undefined, today: string): ReportRange | null {
  const section = anchor && REPORT_PAGES.find((p) => p.sections.some((s) => s.id === anchor));
  if ((section ? section.id : open.get("q")) !== TAX_YEAR_ID) return null;
  return periodRange(periodFor("reports", open.get("period"), "month", TAX_YEAR_ID), today);
}

/** A switch of report within one range needs no new answer. */
const reportsPath = (range: ReportRange, scope: Scope): string => `/api/reports${query({ ...range, scope, reports: [...new Set(REPORT_PAGES.flatMap(reportsOfPage))].join(",") })}`;

export function More({ meta, range: selected, scope, params, anchor, onQuestion }: ReportsProps) {
  const open = new URLSearchParams(params);
  const annual = annualRange(open, anchor, meta.today);
  if (annual) open.set("q", TAX_YEAR_ID);
  const range = annual ?? selected;
  const { data, error, loading, reload } = useApi<ReportsData>(reportsPath(range, scope));
  // an address names a section (#/reports?period=12m#kuukaudet from Yhteenveto): scroll to it once the sections are there
  const scrolledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!anchor || !data || scrolledFor.current === anchor) return;
    scrolledFor.current = anchor;
    document.getElementById(anchor)?.scrollIntoView({ block: "start" });
  }, [anchor, data]);
  const ctx = data ? { ...reportContext(data, meta, range, scope, reload), compare: open.get("compare"), address: open } : null;
  const questions = ctx ? openQuestions(ctx) : [];
  const shown = ctx ? questionOf(questions, open.get("q"), anchor) : null;
  useEffect(() => {
    onQuestion?.(shown);
    return () => onQuestion?.(null);
  }, [shown, onQuestion]);
  // the switch stays while the first answer loads and when it fails, so the period can still be changed
  const periodSwitch = (question: string | null): ReactNode => {
    const presets = shellPeriodsOf("reports", meta.today, question);
    if (!presets.length) return undefined;
    const period = periodFor("reports", open.get("period"), meta.opening, question);
    const tax = question === TAX_YEAR_ID;
    return <PeriodSwitch presets={presets} period={period} range={tax && data ? data.taxYear.range : range} question={tax ? TAX_YEAR_ID : undefined} />;
  };
  if (error && !data) {
    return (
      <div className="stack">
        {periodSwitch(open.get("q"))}
        <ErrorCard message={error} onRetry={reload} />
      </div>
    );
  }
  if (!ctx || !shown) return <ReportsSkeleton periodSwitch={periodSwitch(open.get("q"))} />;
  const page = reportPage(shown);
  const sections = visiblePageSections(ctx, page);

  return (
    <div className={loading ? "loading" : undefined}>
      <Frame current={page.id} title={page.title} lead={page.Lead && <page.Lead ctx={ctx} />} pages={questions.map(reportPage)} params={open} period={periodSwitch(shown)} year={meta.today.slice(0, 4)}>
        {sections.map((s) =>
          page.fold && !s.open ? (
            <FoldContext.Provider key={s.id} value={{ open: s.id === anchor }}>
              <s.Component ctx={ctx} />
            </FoldContext.Provider>
          ) : (
            <s.Component key={s.id} ctx={ctx} />
          ),
        )}
      </Frame>
    </div>
  );
}
