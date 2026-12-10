import { useState } from "react";
import { query } from "../api.ts";
import { Coming } from "../components/home/Coming.tsx";
import { Numbers } from "../components/home/Numbers.tsx";
import { Timeline } from "../components/home/Timeline.tsx";
import { FirstFetch } from "../components/home/FirstFetch.tsx";
import { HomeSkeleton } from "../components/home/Skeleton.tsx";
import { FirstRun } from "./FirstRun.tsx";
import { ErrorCard } from "../components/ErrorCard.tsx";
import { Button } from "../components/ui/Button.tsx";
import { useApi } from "../hooks.ts";
import { freshnessNotice, stampText } from "../open-sync.ts";
import { periodRange } from "../period.ts";
import type { DashboardData, Meta, Scope } from "../types.ts";
import "../styles/home.css";
import { t } from "../text.ts";

/**
 * Yhteenveto, one page of one picture: the balance as a line from 60 days back to 30 ahead with a fixed readout of the day
 * under the pointer (Timeline), under it four figures (Numbers) and the next five payments (Coming). Without a balance on
 * every counted account the line is left out and the figures and the list stay. No notice and no question stands here: the
 * notices are on Asetukset > Turvallisuus, the questions on Tarkistettavat. Every figure is a field of an answer; nothing
 * is added up here.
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
  // the line and the low figure follow one switch: the balance, or the balance less the cards' debt
  const [withCard, setWithCard] = useState(false);
  const hasData = meta.accounts.length > 0 || (scope === "household" && meta.sharedAccounts.length > 0);
  // no request while there are no accounts: the first one after demo data or a sync is a fresh fetch
  const now = useApi<DashboardData>(hasData ? `/api/dashboard${query({ ...periodRange("month", meta.anchor), scope })}` : null, true);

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
      {data.timeline ? (
        <Timeline timeline={data.timeline} today={meta.today} stamp={stamp} withCard={withCard} onWithCard={setWithCard} />
      ) : (
        <div className="front-head">
          <h2 className="front-title">{t("nav.overview")}</h2>
          {stamp && <p className="sync-stamp">{stamp}</p>}
        </div>
      )}
      <Numbers data={data} today={meta.today} withCard={withCard} />
      <Coming data={data} today={meta.today} />
    </div>
  );
}
