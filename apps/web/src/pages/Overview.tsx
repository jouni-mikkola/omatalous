import { query } from "../api.ts";
import { AverageMonth } from "../components/home/AverageMonth.tsx";
import { Categories } from "../components/home/Categories.tsx";
import { Insights } from "../components/home/Insights.tsx";
import { ComingMonths } from "../components/home/ComingMonths.tsx";
import { Payday } from "../components/home/Payday.tsx";
import { Latest } from "../components/home/Latest.tsx";
import { Month } from "../components/home/Month.tsx";
import { Months } from "../components/home/Months.tsx";
import { Upcoming } from "../components/home/Upcoming.tsx";
import { FirstFetch } from "../components/home/FirstFetch.tsx";
import { HomeSkeleton } from "../components/home/Skeleton.tsx";
import { FirstRun } from "./FirstRun.tsx";
import { Holdings } from "./reports/holdings/Holdings.tsx";
import { ErrorCard } from "../components/ErrorCard.tsx";
import { Button } from "../components/ui/Button.tsx";
import { useApi } from "../hooks.ts";
import { freshnessNotice, stampText } from "../open-sync.ts";
import { periodRange } from "../period.ts";
import type { DashboardData, Meta, Scope } from "../types.ts";
import "../styles/home.css";
import { t } from "../text.ts";

/**
 * Yhteenveto, a grid of panels: what is left on the payday with the balance of the next 30 days as a line (Payday), the
 * findings that stand out (Insights, drawn only when there are some), the running month with its pace (Month), the next payments as an agenda (Upcoming), the month's largest categories
 * (Categories), the accounts, cards and loans (Holdings), the last twelve months as bars (Months), the usual month
 * (AverageMonth), the latest rows (Latest) and the coming months (ComingMonths). On a wide screen the panels stand in
 * two columns (the month's, and the coming and what there is); on a phone one under the other in the order a reader
 * asks: the pay, this month, what is coming, where it goes, what there is. No notice and no question stands here: the notices are on Asetukset > Turvallisuus, the
 * questions on Tarkistettavat. Every figure is a field of an answer; nothing is added up here. The page always tells
 * today and the running month.
 */
export function Overview({
  meta,
  scope,
  onEmptyAction,
  onShowHousehold,
  onReload,
}: {
  meta: Meta;
  scope: Scope;
  onEmptyAction: () => Promise<void>;
  onShowHousehold: () => void;
  /** Reads the meta again: the first fetch of a new bank ends there. */
  onReload?: () => void;
}) {
  const hasData = meta.accounts.length > 0 || (scope === "household" && meta.sharedAccounts.length > 0);
  // no request while there are no accounts: the first one after demo data or a sync is a fresh fetch
  const now = useApi<DashboardData>(hasData ? `/api/dashboard${query({ ...periodRange("month", meta.today), scope })}` : null, true);

  // a member who only sees accounts shared with them has nothing under "Oma"
  if (!hasData && meta.sharedAccounts.length > 0) {
    return (
      <>
        <FirstFetch meta={meta} onReload={onReload} />
        <section className="card empty">
          <h2>{t("home.no_own_accounts")}</h2>
          <p>{t("home.shared_see_household")}</p>
          <Button variant="primary" onClick={onShowHousehold}>
            {t("home.show_household")}
          </Button>
        </section>
      </>
    );
  }
  if (!hasData) return <FirstRun view="overview" meta={meta} onDemo={onEmptyAction} onReload={onReload} />;
  if (now.error && !now.data) return <ErrorCard message={now.error} onRetry={now.reload} />;
  if (!now.data) return <HomeSkeleton />;

  const data = now.data;
  const opened = new Date();
  // the quiet line of the heading while the figures are current: an old-data warning of the frame tells the same time instead
  const stamp = freshnessNotice(meta.freshness, null, opened)?.kind === "late" ? null : stampText(meta.freshness, opened);
  return (
    <div className={`page-grid front${now.loading ? " loading" : ""}`}>
      <FirstFetch meta={meta} onReload={onReload} />
      <div className="front-head">
        <p className="front-title">{t("nav.overview")}</p>
        {stamp && <p className="sync-stamp">{stamp}</p>}
      </div>
      <Payday data={data} today={meta.today} />
      <div className="front-col front-col-main">
        <Insights data={data} />
        <Month data={data} today={meta.today} />
        <Categories data={data} today={meta.today} />
        <Months data={data} today={meta.today} />
        <Latest data={data} />
      </div>
      <div className="front-col front-col-side">
        <Upcoming data={data} today={meta.today} />
        <div className="front-holdings">
          <Holdings holdings={data.holdings} meta={meta} />
        </div>
        <AverageMonth data={data} />
        <ComingMonths data={data} />
      </div>
    </div>
  );
}
