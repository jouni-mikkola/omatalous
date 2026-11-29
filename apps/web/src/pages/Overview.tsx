import { useId, useState } from "react";
import { query } from "../api.ts";
import { BalanceDays } from "../components/home/BalanceDays.tsx";
import { Economy } from "../components/home/Economy.tsx";
import { Now, paydayOf } from "../components/home/Now.tsx";
import { leversOf, NO_TRIAL, trialOf } from "../components/home/trial.ts";
import { FirstFetch } from "../components/home/FirstFetch.tsx";
import { HomeSkeleton } from "../components/home/Skeleton.tsx";
import { FirstRun } from "./FirstRun.tsx";
import { ErrorCard } from "../components/ErrorCard.tsx";
import { Button } from "../components/ui/Button.tsx";
import { useApi } from "../hooks.ts";
import { periodRange } from "../period.ts";
import type { DashboardData, Meta, Scope } from "../types.ts";
import "../styles/home.css";
import { t } from "../text.ts";

type Data = DashboardData & { nyt: NonNullable<DashboardData["nyt"]> };

/**
 * The answer and the picture with the household's trial between them (Kokeilu): the choice lives here, in no store, so a
 * reload shows the real line, and both blocks read the one walk of core's `trialWalk` or the real one.
 */
function Front({ data }: { data: Data }) {
  const [choice, setChoice] = useState(NO_TRIAL);
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const { lowPoint, pastPeriods, runway } = data.home;
  const payday = paydayOf(data);
  const low = lowPoint?.known && lowPoint.line.length > 1 ? lowPoint : null;
  const levers = low && runway?.leftOnPayday.known ? leversOf(low, payday) : null;
  const trial = low ? trialOf(low, payday, choice, levers) : null;
  const toggle = () => {
    setOpen(!open);
    setChoice(NO_TRIAL);
  };
  // told when the verdict turns between enough and short, not at every step of the slider, which has its own value text
  const said = trial ? t(trial.leftOnPaydayCents < 0 ? "home.trial_short" : "home.trial_enough") : "";
  return (
    <>
      <Now data={data} trial={trial} />
      {levers && (
        <div className="home-try">
          <Button aria-expanded={open} aria-controls={panelId} onClick={toggle}>
            {t("home.trial_open")}
          </Button>
          {!open && <p className="home-detail">{t("home.trial_effect")}</p>}
        </div>
      )}
      {low && <BalanceDays low={low} payday={payday} past={pastPeriods} tryOut={levers && open ? { levers, choice, onChoice: setChoice, trial, said, panelId } : null} />}
    </>
  );
}

/**
 * Yhteenveto: what is left until the payday (Nyt, its parts behind the figure) and the balance of the days to it (BalanceDays),
 * then the household's economy (Economy): the direction of the complete months, the running month so far and the sums of
 * Varat ja velat. The coming months are on Laskut and every row on Tapahtumat. No
 * notice and no question stands here: the notices are on Asetukset > Turvallisuus, the questions on Tarkistettavat. Every
 * figure is a field of an answer; nothing is added up here. The page always tells today and the running month.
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
  const { nyt } = data;
  return (
    <div className={`page-grid front${now.loading ? " loading" : ""}`}>
      <FirstFetch meta={meta} onReload={onReload} />
      {nyt ? (
        <Front data={{ ...data, nyt }} />
      ) : (
        <p className="home-detail">{t("home.no_payments_shown")}</p>
      )}
      <Economy data={data} today={meta.today} />
    </div>
  );
}
