/**
 * Varat ja velat: what the accounts and cards hold, what is owed, and the loans, a page of the header. It reads its
 * sections of `reports/sections/` (page `balances`) and has no period switch: the balance is today's, the trend is the last
 * twelve months, or the days the address names (`from` and `to`, picked on the chart of Saldot). A household with no bank can still add a loan here.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { isRealDay } from "@banking/core";
import { query } from "../api.ts";
import { ErrorCard } from "../components/ErrorCard.tsx";
import { useApi } from "../hooks.ts";
import { periodRange } from "../period.ts";
import { t } from "../text.ts";
import type { Meta, ReportsData, Scope } from "../types.ts";
import { reportContext } from "./reports/context.ts";
import { BalancesHero } from "./reports/holdings/BalancesHero.tsx";
import { HoldingPanels } from "./reports/holdings/HoldingPanels.tsx";
import { DebtFree } from "./DebtFree.tsx";
import { REPORT_SECTIONS, visibleSections } from "./reports/registry.ts";
import { listsLoans } from "./reports/sections/Loans.tsx";
import "../styles/reports.css";
import "../styles/report-balances.css";
import "../styles/report-debts.css";

const SECTIONS = REPORT_SECTIONS.filter((s) => s.page === "balances");
const REPORTS = [...new Set(SECTIONS.flatMap((s) => s.reports))];

export function Balances({ meta, scope, anchor, params, start }: { meta: Meta; scope: Scope; anchor?: string; params?: URLSearchParams; start?: ReactNode }) {
  const from = params?.get("from") ?? "";
  const to = params?.get("to") ?? "";
  const spanned = isRealDay(from) && isRealDay(to) && from <= to;
  // the line ends on today, as the figure above it does: a balance has no running month that is less complete than the others
  const range = spanned ? { from, to } : periodRange("12m", meta.today, "month");
  const { data, error, loading, reload } = useApi<ReportsData>(`/api/reports${query({ ...range, scope, reports: REPORTS.join(",") })}`);
  const [loanSaid, sayLoan] = useState<string | null>(null);
  // an address names a section (#/balances#lainat): scroll to it once the sections are there
  const scrolledFor = useRef<string | null>(null);
  useEffect(() => {
    if (!anchor || !data || scrolledFor.current === anchor) return;
    scrolledFor.current = anchor;
    document.getElementById(anchor)?.scrollIntoView({ block: "start" });
  }, [anchor, data]);
  if (error && !data) return <ErrorCard message={error} onRetry={reload} />;
  if (!data) return <div className="stack" aria-busy="true" aria-label={t("rpt.reports_loading")} />;
  const ctx = { ...reportContext(data, meta, range, scope, reload), loanSaid, sayLoan, spanned };
  return (
    <div className={loading ? "loading" : undefined}>
      <div className="q-page stack">
        <header className="q-head">
          <h2 className="q-title">{t("rpt.page_balances")}</h2>
        </header>
        {start}
        <BalancesHero ctx={ctx} />
        <HoldingPanels holdings={data.balances.holdings} meta={meta} scope={scope} loansListed={listsLoans(data.loans)} />
        <DebtFree ctx={ctx} />
        {visibleSections(ctx, "balances").map((s) => (
          <s.Component key={s.id} ctx={ctx} />
        ))}
      </div>
    </div>
  );
}
