import { lazy, Suspense, useState } from "react";
import { query } from "../api.ts";
import { Coming } from "../components/home/Coming.tsx";
import { Numbers, type Selection, Spending } from "../components/home/Numbers.tsx";
import { Timeline } from "../components/home/Timeline.tsx";
import { firstFetchFailed, waitsForFirstFetch } from "../first-fetch.ts";
import { HomeSkeleton } from "../components/home/Skeleton.tsx";
import { ErrorCard } from "../components/ErrorCard.tsx";
import { Button } from "../components/ui/Button.tsx";
import { useApi } from "../hooks.ts";
import { periodRange } from "../period.ts";
import type { DashboardData, Meta, Scope } from "../types.ts";
import "../styles/home.css";
import { t } from "../text.ts";

const BankUpdates = lazy(() => import("../components/home/BankUpdates.tsx"));
const Entries = lazy(() => import("../components/home/Entries.tsx"));
const FirstFetch = lazy(async () => ({ default: (await import("../components/home/FirstFetch.tsx")).FirstFetch }));
const FirstRun = lazy(async () => ({ default: (await import("./FirstRun.tsx")).FirstRun }));

/** The balance over time and the actual month, then spending by category and upcoming payments.
 * If a balance is missing the month and both lists remain available. */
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
  // the line and the low figure follow one switch: the balance, or the balance less the cards' debt
  const [selected, select] = useState<{ key: string; value: Selection } | null>(null);
  const [withCard, setWithCard] = useState(false);
  const [showBanks, setShowBanks] = useState(false);
  const hasData = meta.accounts.length > 0 || (scope === "household" && meta.sharedAccounts.length > 0);
  // no request while there are no accounts: the first one after demo data or a sync is a fresh fetch
  const now = useApi<DashboardData>(hasData ? `/api/dashboard${query({ ...periodRange("month", meta.anchor), scope })}` : null, true);

  const fetching = waitsForFirstFetch(meta.connections, meta.accounts) || firstFetchFailed(meta.connections, meta.accounts, meta.lastSync);
  const status = fetching && <Suspense fallback={<p role="status">{t("load.loading")}</p>}><FirstFetch meta={meta} onReload={onReload} /></Suspense>;

  // a member who only sees accounts shared with them has nothing under "Oma"
  if (!hasData && meta.sharedAccounts.length > 0) {
    return (
      <>
        {status}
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
  if (!hasData) return <Suspense fallback={<HomeSkeleton />}><FirstRun view="overview" meta={meta} onDemo={onEmptyAction} onReload={onReload} /></Suspense>;
  if (now.error && !now.data) return <ErrorCard message={now.error} onRetry={now.reload} />;
  if (!now.data) return <HomeSkeleton />;

  const data = now.data;
  const key = scope + data.range.from + data.range.to;
  const figures = { data, today: meta.today, open: (value: Selection) => select({ key, value }) };
  const month = <Numbers {...figures} />;
  const banks = meta.freshness && (
    <button className="front-banks" type="button" aria-haspopup="dialog" onClick={() => setShowBanks(true)}>
      {t("sync.banks")}<span aria-hidden="true"> ›</span>
    </button>
  );
  return (
    <div className={`page-grid front${now.loading ? " loading" : ""}`}>
      {status}
      {data.timeline ? (
        <Timeline key={scope} timeline={data.timeline} today={meta.today} banks={banks} withCard={withCard} onWithCard={setWithCard}>{month}</Timeline>
      ) : (
        <div className="front-head">
          <h2 className="front-title">{t("nav.overview")}</h2>
          {banks}
        </div>
      )}
      {!data.timeline && month}
      <div className="front-lists">
        <Spending {...figures} />
        <Coming data={data} today={meta.today} />
      </div>
      {showBanks && meta.freshness && (
        <Suspense fallback={<p role="status">{t("load.loading")}</p>}>
          <BankUpdates freshness={meta.freshness} today={meta.today} close={() => setShowBanks(false)} />
        </Suspense>
      )}
      {selected?.key === key && (
        <Suspense fallback={<p role="status">{t("load.loading")}</p>}>
          <Entries selection={selected.value} scope={scope} range={data.range} today={meta.today} close={() => select(null)} />
        </Suspense>
      )}
    </div>
  );
}
