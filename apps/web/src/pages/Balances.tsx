/**
 * Varat ja velat: what the accounts and cards hold and what is owed, a page of the header. It reads its sections of
 * `reports/sections/` (page `balances`): the first is the picture of the last twelve month ends with the lists of the accounts and
 * cards under it. The balance is today's and there is no period to pick. A household with no bank can still add a loan here.
 */
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { query } from "../api.ts";
import { ErrorCard } from "../components/ErrorCard.tsx";
import { PanelSkeleton } from "../components/PanelSkeleton.tsx";
import { useApi } from "../hooks.ts";
import { periodRange } from "../period.ts";
import { t } from "../text.ts";
import type { Meta, ReportsData, Scope } from "../types.ts";
import { reportContext } from "./reports/context.ts";
import { DebtFree } from "./DebtFree.tsx";
import { BALANCES_ID } from "./reports/sections/ids.ts";
// the two sections of this page by name: the registry would bring every section of Raportit with it
import { section as balancesSection } from "./reports/sections/Balances.tsx";
import { section as loansSection } from "./reports/sections/Loans.tsx";
import "../styles/reports.css";
import "../styles/report-balances.css";
import "../styles/report-debts.css";

const SECTIONS = [balancesSection, loansSection].sort((a, b) => a.order - b.order);
const REPORTS = [...new Set(SECTIONS.flatMap((s) => s.reports))];

export function Balances({ meta, scope, anchor, start }: { meta: Meta; scope: Scope; anchor?: string; start?: ReactNode }) {
  // the line ends on today, as the figure above it does: a balance has no running month that is less complete than the others
  const range = periodRange("12m", meta.today, "month");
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
  // the picture's panel at its size while the answer is on the way, so the page is not empty and the lists come under it where they will stand
  if (!data)
    return (
      <div className="q-page stack" aria-busy="true" aria-label={t("rpt.reports_loading")}>
        <PanelSkeleton tone="sand" className="balances-wait" />
      </div>
    );
  const ctx = { ...reportContext(data, meta, range, scope, reload), loanSaid, sayLoan };
  return (
    <div className={loading ? "loading" : undefined}>
      <div className="q-page stack">
        {start}
        {SECTIONS.filter((s) => s.visible?.(ctx) ?? true).map((s) => (
          <Fragment key={s.id}>
            <s.Component ctx={ctx} />
            {s.id === BALANCES_ID && <DebtFree ctx={ctx} />}
          </Fragment>
        ))}
      </div>
    </div>
  );
}
