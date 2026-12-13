/**
 * The frame of every page once someone is signed in: the header with navigation, the scope switch and the user menu, the
 * notices, the period switch of a page that has presets of the shell's own (Raportit draws its own), and the outlet where the router puts the open page (router.tsx). It reads what every
 * page needs once (meta, the count of open questions), works out the scope and the period, and hands them to the views
 * through `ShellContext`.
 */
import { Outlet, useNavigate, useRouterState, useSearch } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { api } from "./api.ts";
import { CONTROL_PANEL, consentNoticeText, consentNotices, consentTone } from "./consent-notices.ts";
import { dateTime, count, initialsOf } from "./format.ts";
import { MetaContext, navigate, useApi } from "./hooks.ts";
import { markAllCurrent, holdFiguresFor, forgetFigures, useFiguresFrom } from "./offline.ts";
import { footText, freshnessNotice, holdsPage } from "./open-sync.ts";
import { PageLink, readScope, useSetupAfterFirstFetch } from "./shell-parts.tsx";
import { NAV, namesItself, readsScope, REPORTS_ID, REVIEW, SETTINGS, SETUP } from "./nav.ts";
import { addOnLoadFailed, extensionPages } from "./extensions.ts";
import { ErrorCard } from "./components/ErrorCard.tsx";
import { NotFound } from "./NotFound.tsx";
import { Loading } from "./components/Loading.tsx";
import { Mark } from "./components/Mark.tsx";
import { NavIcon } from "./components/NavIcon.tsx";
import { StaleAnswer } from "./components/StaleAnswer.tsx";
import { useNoticeNews } from "./components/Notices.tsx";
import { readWizardClosed, wizardDue, writeWizardClosed } from "./wizard-due.ts";
import { type PageAddress, PageAddressContext } from "./page-address.ts";
import { viewsParts } from "./part.ts";
import { useOpenSync } from "./use-open-sync.ts";
import { periodFor, periodRange, shellPeriodsOf } from "./period.ts";
import { dropAnswers, META_PATH } from "./query-client.ts";
import { t, tn } from "./text.ts";
import { pageTitle } from "./page-title.ts";
import { newWord, openWord, reviewTitle, useReviewCount } from "./review-count.ts";
import { paramsOf } from "./search.ts";
import { CONNECT_BANK_HASH, SETTINGS_ANCHOR, settingsCardHash, settingsHash } from "./routes.ts";
import { LANGUAGE_NAME } from "./components/ui/DeviceLanguage.tsx";
import { connectionHealth, LANGUAGES, type Language } from "@banking/core";
import { type ShellState, ShellContext, useSession } from "./shell-context.ts";
import type { Meta, Scope } from "./types.ts";
import { Button } from "./components/ui/Button.tsx";
import { PeriodSwitch } from "./components/PeriodSwitch.tsx";
import { openSearch } from "./open-search.ts";
import { SearchEntry } from "./components/SearchEntry.tsx";
import { Segmented } from "./components/ui/Segmented.tsx";
import { Notice } from "./components/ui/Notice.tsx";

// the wizard (and the bank app set-up it carries) is for one admin on one day, so it is not part of the entry
const FirstRunWizard = lazy(async () => {
  const { firstRunWizard } = await import("./pages/Wizard.tsx");
  return { default: (o: Parameters<typeof firstRunWizard>[0]) => firstRunWizard(o) };
});

export function Shell() {
  const { user, onSignedOut } = useSession();
  // the address the page on show was loaded for: `location` moves at the start of a load, before an old address has been
  // rewritten, and reading it would send an old address to the overview before its redirect is done
  const location = useRouterState({ select: (s) => s.resolvedLocation ?? s.location });
  const search = useSearch({ strict: false }) as Record<string, string | undefined>;
  const params = paramsOf(search);
  const anchor = location.hash || undefined;
  const requested = location.pathname.split("/")[1] ?? "";
  const meta = useApi<Meta>("/api/meta", true);
  // the page of an add-on module is a tab after the four, at every width
  const extensions = extensionPages();
  const pages: { id: string; label: string }[] = [...NAV, ...extensions.map((e) => ({ id: e.id, label: e.page!.label })), REVIEW, SETUP, SETTINGS];
  // an unknown address shows the not-found page; an old one was rewritten by the router before it got here
  const known = pages.some((e) => e.id === requested);
  const page = known ? requested : "overview";
  // the open questions: only their count, in the header of every page and read again when a page opens, since any page can answer one (a rule, a mark, a loan); the queue is Tarkistettavat's own
  const { count: open, fresh, known: askedKnown, reload: reloadReview } = useReviewCount();
  // a notice of the server that is news (a state that needs the admin, an event not seen) is a dot on the user menu and a line of Turvallisuus
  const news = useNoticeNews();
  const shownPage = useRef(page);
  useEffect(() => {
    if (shownPage.current !== page) reloadReview();
    shownPage.current = page;
  }, [page, reloadReview]);
  // an unknown address names itself: the tab title and the heading say so, and no tab is the current one
  const pageName = known ? pages.find((e) => e.id === page)?.label : t("notfound.title");
  // Tarkistettavat carries its count in the title and the heading, the same one the header's mark shows
  // what a choice of the user menu (the language, signing out) could not do
  const [reportQuestion, setReportQuestion] = useState<string | null>(null);
  // Raportit and Asetukset name their open tab or section, so two tabs of the browser tell apart
  const pageLabel = pageName && page === REVIEW.id ? reviewTitle(pageName, open) : pageTitle(pageName, page, reportQuestion, location.pathname.split("/")[2]);
  // a page whose cards are named has its name as a hidden heading; any other shows the name the menu gives it as a title. The accessible name adds the open tab or section, as the title of the browser tab does
  const titleShown = pageName ?? "";
  const [scope, setScopeState] = useState<Scope | null>(() => readScope(user.id));
  const [wizardClosed, setWizardClosed] = useState(() => readWizardClosed(user.id));
  const [menuError, setMenuError] = useState<string | null>(null);
  const [changingLanguage, setChangingLanguage] = useState(false);
  // the server build this page was loaded against; a different one later means an upgrade happened
  const [loadedBuild, setLoadedBuild] = useState<string | null>(null);
  const reloadMeta = meta.reload;
  const userMenu = useRef<HTMLDetailsElement>(null);
  // rows that arrived while the page was open: the open page is drawn again from new requests (a new key)
  const navigateTo = useNavigate();
  const [pageKey, setPageKey] = useState(0);
  const [arrived, setArrived] = useState(0);
  const showArrived = () => {
    setArrived(0);
    setPageKey((k) => k + 1);
    // new rows can change any answer: the open ones are read again, and meta with them
    void dropAnswers();
  };
  const openSync = useOpenSync((inserted) => {
    // not under the user's hands: a field, an open dialog or a picked file keeps what is typed until the user asks
    if (holdsPage(document)) setArrived((n) => n + inserted);
    else showArrived();
  });
  const now = new Date();
  // the time of the figures when the server cannot be reached and the page shows what the device kept (offline.ts)
  const figuresFrom = useFiguresFrom();
  const fetchAgain = () => {
    markAllCurrent();
    showArrived();
    reloadReview();
  };
  // Hae nyt of the notice about old data: the fetch of Asetukset, then the page reads its answers again
  const [fetching, setFetching] = useState(false);
  const fetchNow = async () => {
    setFetching(true);
    try {
      await api("/api/sync", { method: "POST" });
      fetchAgain();
    } catch (e) {
      setMenuError((e as Error).message);
    } finally {
      setFetching(false);
    }
  };

  // the tab title tells which page is open (history, screen readers, many tabs)
  useEffect(() => {
    document.title = pageLabel ? `${pageLabel} · Omatalous` : "Omatalous";
  }, [pageLabel]);

  // a native <details> only closes from its summary; a menu should also close on Escape or a click elsewhere
  useEffect(() => {
    const close = (e: KeyboardEvent | PointerEvent) => {
      const menu = userMenu.current;
      if (!menu?.open) return;
      if (e instanceof KeyboardEvent) {
        if (e.key !== "Escape") return;
        // keep keyboard focus on the menu button instead of losing it to the page
        if (menu.contains(document.activeElement)) menu.querySelector("summary")?.focus();
      } else if (menu.contains(e.target as Node)) {
        return;
      }
      menu.open = false;
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", close);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", close);
    };
  }, []);

  useEffect(() => {
    if (meta.data && loadedBuild === null) setLoadedBuild(meta.data.version.build);
  }, [meta.data, loadedBuild]);

  // the data changed under the cached answers (a sync, another tab, another member's share): they are read again
  const seenVersion = useRef<string | null>(null);
  useSetupAfterFirstFetch(meta.data);
  const dataVersion = meta.data?.dataVersion;
  useEffect(() => {
    if (dataVersion === undefined) return;
    if (seenVersion.current !== null && seenVersion.current !== dataVersion) void dropAnswers(META_PATH);
    seenVersion.current = dataVersion;
  }, [dataVersion]);

  // coming back to the tab: fresh sync status, consents and version
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && reloadMeta();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reloadMeta]);

  // a line that is in progress: its figures are read again every few seconds while one is shown, and it goes when the work is done
  const inProgress = meta.data?.attention.some((a) => a.progress === true) === true;
  useEffect(() => {
    if (!inProgress) return;
    const timer = setInterval(() => document.visibilityState === "visible" && reloadMeta(), 4000);
    return () => clearInterval(timer);
  }, [inProgress, reloadMeta]);

  // the network is back, or the tab is: ask for the figures again, and the notice goes when the server answers
  useEffect(() => {
    if (!figuresFrom) return;
    const again = () => document.visibilityState === "visible" && fetchAgain();
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [figuresFrom !== null]);

  const setScope = (next: Scope) => {
    setScopeState(next);
    try {
      localStorage.setItem(`scope:${user.id}`, next);
    } catch {
      // private mode: the choice is not remembered
    }
  };

  if (!meta.data) {
    return (
      <div className="app">
        {meta.error ? (
          <ErrorCard message={meta.error} onRetry={reloadMeta} />
        ) : (
          <Loading />
        )}
      </div>
    );
  }

  const m = meta.data;
  const foot = footText(openSync, now);
  const consents = consentNotices(m.connections, m.accounts);
  // one notice for old data (it leaves out an account a consent notice speaks for)
  const oldNotice = freshnessNotice(m.freshness, openSync);
  // the fetch failed twice in a row; an old-data notice already says the fetch failed or the figures are old
  const failingSync = !oldNotice && connectionHealth(m.lastRuns).length > 0;
  // first-run setup for the admin: address, schedule and the shared bank app
  if (wizardDue({ role: user.role, meta: m, closed: wizardClosed })) {
    return (
      <Suspense fallback={null}>
        <FirstRunWizard role={user.role} meta={m} closed={wizardClosed} close={() => {
          writeWizardClosed(user.id);
          setWizardClosed(true);
        }} reloadMeta={meta.reload} goToSettings={() => navigate("settings", { add: "1" })} />
      </Suspense>
    );
  }
  // Koko talous exists for whoever shares accounts with others, and for whoever has a part of a joint account
  const hasHousehold = m.sharedAccounts.length > 0 || viewsParts(m);
  const noData = m.accounts.length === 0 && !hasHousehold;
  const loadDemo = async () => {
    await api("/api/demo", { method: "POST" });
    meta.reload();
  };
  // someone with only shared accounts would start on an empty page
  const effectiveScope: Scope = hasHousehold ? (scope ?? (m.accounts.length ? "own" : "household")) : "own";
  const period = periodFor(page, params.get("period"), m.opening);
  const range = periodRange(period, m.anchor, m.opening);
  const presets = !known ? [] : shellPeriodsOf(page, m.anchor, reportQuestion ?? params.get("q"));
  // whoever can open the Enable Banking application: an admin for the shared one, the user for their own
  const canLinkAccounts = user.role === "admin" || m.bank.source === "user";

  const shell: ShellState = {
    meta: m,
    scope: effectiveScope,
    period,
    range,
    params,
    anchor,
    noData,
    loadDemo,
    showHousehold: () => setScope("household"),
    reloadMeta: meta.reload,
    setReportQuestion,
    open,
  };
  // the state a component keeps in the address (the order of a table): a change replaces the entry, it adds no step to Back
  const address: PageAddress = {
    search,
    // the page stays where the reader is: the router puts every navigation at the top unless it is told not to
    change: (patch, options) =>
      void navigateTo({ to: ".", search: (prev: Record<string, string | undefined>) => ({ ...prev, ...patch }), hash: true, replace: true, resetScroll: false, viewTransition: options?.viewTransition }),
  };

  // only a confirmed logout ends the session: the cookie is HttpOnly, so a failed request would leave it alive
  const signOut = async () => {
    // the figures kept on the device go first, whether or not the server can be asked: this is the person's way to take them off
    await forgetFigures();
    try {
      await api("/api/auth/logout", { method: "POST" });
      // the cached answers are forgotten by the app once this page is gone (App.tsx `enter`)
      onSignedOut();
    } catch {
      // still signed in, so the figures go on being kept from the next answer
      holdFiguresFor(user);
      setMenuError(t("shell.sign_out_failed"));
    }
  };

  // a choice reloads the page, so every text and figure is made again in the new language
  const otherLanguage: Language = LANGUAGES.find((l) => l !== user.language) ?? user.language;
  const chooseLanguage = async (language: Language) => {
    if (changingLanguage) return;
    setChangingLanguage(true);
    try {
      await api("/api/language", { method: "PUT", body: { language } });
      window.location.reload();
    } catch (e) {
      setMenuError((e as Error).message);
      setChangingLanguage(false);
    }
  };

  return (
    <MetaContext.Provider value={m}>
      <ShellContext.Provider value={shell}>
      <PageAddressContext.Provider value={address}>
      <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById("main")?.focus(); }}>
        {t("shell.skip")}
      </a>
      <header className="topbar">
        <div className="topbar-in">
          <PageLink id="overview" className="brand" current={known && page === "overview"}>
            <span className="brand-mark" aria-hidden="true">
              <Mark />
            </span>
            <span className="brand-word">Omatalous</span>
          </PageLink>
          {/* on a phone the band names the open page; the heading below stays the page's name for a screen reader */}
          <nav className="nav" aria-label={t("shell.main_menu")}>
            {NAV.map((e) => (
              <PageLink key={e.id} id={e.id} current={known && page === e.id} data-short={e.short} aria-label={e.short ? e.label : undefined}>
                <NavIcon id={e.id} />
                <span className="nav-label">{e.label}</span>
              </PageLink>
            ))}
            {extensions.map((e) => (
              <PageLink key={e.id} id={e.id} current={known && page === e.id}>
                <NavIcon id={e.id} />
                <span className="nav-label">{e.page!.label}</span>
              </PageLink>
            ))}
          </nav>
          <SearchEntry />
          <span className="spacer" />
          {hasHousehold && known && readsScope(page) && (
            <Segmented
              className="scope-toggle"
              label={t("shell.scope")}
              value={effectiveScope}
              options={[{ value: "own", label: t("shell.scope_own") }, { value: "household", label: t("shell.scope_household") }]}
              onChange={setScope}
            />
          )}
          {/* away from Tarkistettavat the mark counts the items that came after the last visit; on the page, the title, the heading and the mark count every open one */}
          {/* the link goes only when the server has said that nothing is open: not while the count loads or when it failed; the page stays reachable by its address and shows while it is open */}
          {(open > 0 || !askedKnown || page === REVIEW.id) && (
            <PageLink id={REVIEW.id} className="review-link" current={page === REVIEW.id}>
              {REVIEW.label}
              {(page === REVIEW.id ? open : fresh) > 0 && (
                <span className="nav-count">
                  {page === REVIEW.id ? open : fresh}
                  <span className="sr-only"> {page === REVIEW.id ? openWord() : newWord()}</span>
                </span>
              )}
            </PageLink>
          )}
          <details className="user-menu" ref={userMenu}>
            <summary>
              <span className="sr-only">{t("shell.user_menu")} </span>
              <span className="user-name" title={user.displayName}>{user.displayName}</span>
              <span className="user-initials" aria-hidden="true">{initialsOf(user.displayName)}</span>
              {news > 0 && <span className="notice-dot" aria-hidden="true" />}
              {news > 0 && <span className="sr-only">{" "}{tn(news, "notice.news_one", "notice.news_many")} </span>}
              <svg className="user-chevron" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false">
                <path d="M2 4.5 6 8.5 10 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </summary>
            {/* choosing an item closes the menu */}
            <div className="menu" onClick={(e) => ((e.currentTarget.parentElement as HTMLDetailsElement).open = false)}>
              <div className="muted">
                {user.username} · {user.role === "admin" ? t("shell.role_admin") : t("shell.role_member")}
              </div>
              <button type="button" disabled={changingLanguage} onClick={() => void chooseLanguage(otherLanguage)} lang={otherLanguage}>
                {LANGUAGE_NAME[otherLanguage]}
              </button>
              <button type="button" className="menu-search" onClick={openSearch}>{t("search.open")}</button>
              {news > 0 && <a href={settingsCardHash(SETTINGS_ANCHOR.notices)}>{tn(news, "notice.news_one", "notice.news_many")}</a>}
              <PageLink id={SETTINGS.id} current={page === SETTINGS.id}>
                {SETTINGS.label}
              </PageLink>
              <button type="button" onClick={signOut}>
                {t("shell.sign_out")}
              </button>
            </div>
          </details>
        </div>
      </header>

      <div className="app">
        {figuresFrom && (
          <Notice tone="warning" role="status">
            {t("shell.offline_kept", { time: dateTime(figuresFrom) })}{" "}
            <Button variant="link" onClick={fetchAgain}>
              {t("shell.fetch_again")}
            </Button>
          </Notice>
        )}
        {meta.error && <Notice tone="warning">{t("shell.offline_old")}</Notice>}
        {/* the dev server never serves a module's files, so a page of it has none to fail to load */}
        {import.meta.env.PROD && addOnLoadFailed() && <Notice tone="warning">{t("shell.addon_failed")}</Notice>}
        {oldNotice && (
          <Notice tone="warning" title={oldNotice.name}>
            {oldNotice.text}{" "}
            {oldNotice.kind === "action" ? (
              <a href={CONNECT_BANK_HASH}>{t("shell.reconnect")}</a>
            ) : oldNotice.kind === "shared" || oldNotice.limited ? null : (
              <Button variant="link" disabled={fetching} onClick={() => void fetchNow()}>
                {fetching ? t("set.conn.fetching") : t("set.conn.fetch_now")}
              </Button>
            )}
          </Notice>
        )}
        {failingSync && (
          <Notice tone="warning">
            {t("sync.failing")} <a href={settingsHash("banks")}>{t("sync.see_details")}</a>
          </Notice>
        )}
        {m.attention.map((a) => (
          <Notice key={a.id} tone="warning">
            {a.text} <a href={a.href}>{t("sync.see_details")}</a>
          </Notice>
        ))}
        {menuError && <Notice tone="warning">{menuError}</Notice>}
        <StaleAnswer />
        {loadedBuild && m.version.build !== loadedBuild && (
          <Notice tone="good">
            {t("shell.new_version", { version: m.version.app })}{" "}
            <Button variant="link" onClick={() => window.location.reload()}>
              {t("shell.reload")}
            </Button>
          </Notice>
        )}
        {arrived > 0 && (
          <Notice tone="good">
            {arrived === 1 ? t("shell.rows_arrived_one", { count: count(arrived) }) : t("shell.rows_arrived_many", { count: count(arrived) })}.{" "}
            <Button variant="link" onClick={showArrived}>
              {t("shell.show")}
            </Button>
          </Notice>
        )}
        {consents.map((n) => (
          <Notice key={n.id} tone={consentTone(n)}>
            {consentNoticeText(n)}{" "}
            {n.kind === "left_out" && canLinkAccounts && (
              <>
                <a href={CONTROL_PANEL} target="_blank" rel="noopener noreferrer">
                  {t("shell.open_control_panel")}
                </a>{" "}
              </>
            )}
            <a href={CONNECT_BANK_HASH}>{t("shell.reconnect")}</a>
          </Notice>
        ))}

        <main id="main" tabIndex={-1}>
        {namesItself(page) ? (
          <h1 className="sr-only">{pageLabel}</h1>
        ) : (
          <h1 className="page-title" aria-label={pageLabel}>
            {titleShown}
          </h1>
        )}
        {/* Raportit draws its own in the row of its tabs (pages/reports/Frame.tsx) */}
        {presets.length > 0 && page !== REPORTS_ID && (m.accounts.length > 0 || hasHousehold) && <PeriodSwitch presets={presets} period={period} range={range} />}

        <div className="sheet" key={pageKey}>
          {known ? <Outlet /> : <NotFound />}
        </div>
        </main>
        <footer className="sheet-foot">{foot && <span aria-live="polite">{foot}</span>}</footer>
      </div>
      </PageAddressContext.Provider>
      </ShellContext.Provider>
    </MetaContext.Provider>
  );
}
