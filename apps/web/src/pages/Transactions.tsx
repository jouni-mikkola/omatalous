import { MAX_LIST_ROWS, UNKNOWN_MERCHANT } from "@banking/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, query } from "../api.ts";
import { CardStatement, type SavedStatement } from "../components/cards/CardStatement.tsx";
import { ErrorCard } from "../components/ErrorCard.tsx";
import { count } from "../format.ts";
import { navigate, useApi } from "../hooks.ts";
import { t, tn } from "../text.ts";
import type { CategoryUndo, Meta, Scope } from "../types.ts";
import { Merchants } from "./Merchants.tsx";
import { Rules } from "./Rules.tsx";
import { type DaySum, type ListedRow, PAGE_ROWS, pageOf, pageOffsets, rowChips, RowsSkeleton, TxTable, usePhone } from "./TransactionRows.tsx";
import { listPeriodOf, periodOf, periodParams } from "./transactions/DateRange.tsx";
import { accountLooks } from "./transactions/Marks.tsx";
import { type Filters, hidesTransfers } from "./transactions/FilterChips.tsx";
import { AccountCard } from "./transactions/AccountCard.tsx";
import { previousPeriod } from "./transactions/previous-period.ts";
import { StripSkeleton, type Totals, TotalsStrip } from "./transactions/TotalsStrip.tsx";
import { FilterShortcut, TxBar } from "./transactions/TxBar.tsx";
import "../styles/transactions.css";
import "../styles/tx-bar.css";
import type { TableView } from "../components/table/Table.tsx";
import { loadTableParts } from "../components/table/use-markup.ts";
import { Button } from "../components/ui/Button.tsx";
import { IconButton } from "../components/ui/IconButton.tsx";
import { Notice } from "../components/ui/Notice.tsx";
import { ConfirmDialog } from "../components/ConfirmDialog.tsx";
import { Segmented } from "../components/ui/Segmented.tsx";
import { EmptyList } from "./transactions/EmptyList.tsx";
import { MerchantPanel } from "./transactions/MerchantPanel.tsx";
import { fetchSiblings, removeSiblings, type Siblings, SiblingsLine } from "./transactions/Siblings.tsx";
import { hashOf, RULES_ANCHOR, withParams } from "../routes.ts";

/**
 * Three views: the list of payments by day, which opens on the running month, the merchants (`?view=merchants`), the
 * one place that adds up the rows by merchant, and the rules (`?view=rules`). The merchant list takes a period
 * (`from`, `to`) that the list shares, so a merchant's rows open for the period its figures add up; the rules view
 * keeps it in the address for the way back.
 */
export function Transactions({ meta, params, scope }: { meta: Meta; params: URLSearchParams; scope: Scope }) {
  // the table parts load while the first answer is on its way, so the rows come with their toolbar
  useEffect(() => void loadTableParts(), []);
  const view = params.get("view") === "merchants" ? "merchants" : params.get("view") === "rules" ? "rules" : "transactions";
  // the period the open view shows; the other views open on the same one
  const range = view === "transactions" ? listPeriodOf(params, meta.today) : periodOf(params);
  return (
    <div className="stack">
      <Segmented
        className="view-tabs"
        label={t("tx.tabs")}
        value={view}
        options={[{ value: "transactions", label: t("tx.tab_list") }, { value: "merchants", label: t("tx.tab_merchants") }, { value: "rules", label: t("tx.tab_rules") }]}
        onChange={(v) => navigate("transactions", v === "transactions" ? periodParams(range) : { view: v, ...range })}
      />
      {view === "merchants" ? <Merchants meta={meta} params={params} scope={scope} /> : view === "rules" ? <Rules meta={meta} /> : <TransactionList meta={meta} params={params} scope={scope} />}
    </div>
  );
}

interface ListAnswer extends Totals {
  /** Rows the filter names that the list leaves out as transfers. */
  hidden?: number;
  /** The colour (1 to 6) of each category that has one, by id: the same on every page. */
  tints?: Record<string, number>;
  items: ListedRow[];
  daySums?: DaySum[];
}

function TransactionList({ meta, params, scope }: { meta: Meta; params: URLSearchParams; scope: Scope }) {
  const accounts = [...meta.accounts, ...(scope === "household" ? meta.sharedAccounts : [])];
  const filters: Filters = {
    q: params.get("q") ?? "",
    chip: rowChips().some((c) => c.key === params.get("chip")) ? params.get("chip")! : "",
    category: params.get("category") ?? "",
    kind: params.get("kind") === "income" ? "income" : "",
    transfers: params.get("transfers") === "1" ? "1" : "",
    // a shared account stays in the address after switching back to the own view
    accountId: accounts.some((a) => a.id === params.get("accountId")) ? params.get("accountId")! : "",
    merchant: params.get("merchant") ?? "",
    card: /^\d{4}$/.test(params.get("card") ?? "") ? params.get("card")! : "",
    ...listPeriodOf(params, meta.today),
  };
  // a filter in the address keeps the period it shows, the whole history included; no argument is the page as it opens
  const open = (next?: Partial<Filters>) => navigate("transactions", next ? { ...next, ...periodParams({ from: next.from ?? "", to: next.to ?? "" }) } : {});
  // a chip is made by the table from the rows it has, so under it the list is whole: every
  // page of the filter is fetched (up to MAX_LIST_ROWS rows) and there are no pages to turn
  const whole = filters.chip !== "";
  // the page of the list is in the address too (`?page=2`); a change of filter starts from the first again
  const pageNo = whole ? 1 : pageOf(params);
  const pageHref = (n: number) => hashOf({ page: "transactions", params: withParams(params, { page: n > 1 ? String(n) : undefined }) });
  const filterKey = `${scope}?${params.toString()}`;
  // a whole list stops at MAX_LIST_ROWS rows; "Näytä lisää" asks for as many again, for this filter only
  const [moreRows, setMoreRows] = useState<{ key: string; cap: number } | null>(null);
  const rowCap = moreRows?.key === filterKey ? moreRows.cap : MAX_LIST_ROWS;
  const phone = usePhone();
  const [remember, setRemember] = useState(true);
  const rememberRef = useRef(remember);
  rememberRef.current = remember;
  const [saving, setSaving] = useState<{ id: string; category: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [changed, setChanged] = useState<{ id: string; count: number; merchant: string; category: string; categoryId: string; rule: boolean; undo: CategoryUndo; siblings?: Siblings } | null>(null);
  // the answer to "Kumoa": the line that says the change is back, in the place of the one that offered it
  const [undone, setUndone] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [ownTransfer, setOwnTransfer] = useState<{ id: string; category: string } | null>(null);
  const [edits, setEdits] = useState(0);
  const [opened, setOpened] = useState<string | null>(null);
  // the chip narrows the rows the table has; the server does not know it
  const serverFilters = { ...filters, chip: undefined, transfers: undefined, hideTransfers: hidesTransfers(filters, meta.categories) ? "1" : undefined };
  // the period before, for the strip's chips: the server answers with the change of each sum against those days
  const before = previousPeriod({ from: filters.from, to: filters.to });
  const against = before && !whole ? { againstFrom: before.from, againstTo: before.to } : {};
  // a period that is one month from its first day also gets the running total set against two other months
  const oneMonth = filters.from.slice(8) === "01" && filters.from.slice(0, 7) === filters.to.slice(0, 7);
  const listPath = (offset: number, withAgainst = false) => `/api/transactions${query({ ...serverFilters, ...(withAgainst ? { ...against, ...(oneMonth ? { cumulative: "1" } : {}) } : {}), scope, limit: PAGE_ROWS, offset: offset || undefined })}`;
  const { data, error: listError, loading, reload } = useApi<ListAnswer>(listPath((pageNo - 1) * PAGE_ROWS, true));
  // the catalogue with the colour the server gives each category (the same on every page), for the chip and the picker
  const categories = useMemo(() => meta.categories.map((c) => ({ ...c, tint: data?.tints?.[c.id] ?? null })), [meta.categories, data?.tints]);
  // the page the answer on screen is of: while the next page is on its way the rows are still the page before's
  const answered = useRef<{ data: ListAnswer | null; page: number }>({ data: null, page: pageNo });
  if (answered.current.data !== data) answered.current = { data, page: pageNo };
  const shownPageNo = answered.current.page;
  /** The pages of the filter from the row `from` on, each asked for by itself, up to `rowCap` rows in all. */
  const pagesFrom = (from: number, total: number, cap = rowCap): Promise<ListAnswer[]> => {
    return Promise.all(pageOffsets(from, total, cap).map((offset) => api<ListAnswer>(listPath(offset))));
  };
  /** Rows of several answers; a row that came between two questions can be on two pages. */
  const joined = (lists: ListedRow[][]): ListedRow[] => {
    const seen = new Set<string>();
    return lists.flat().filter((t) => !seen.has(t.id) && seen.add(t.id));
  };
  /** Every row of the filter, for the file of a paged list. */
  const allRows = async (): Promise<ListedRow[] | null> => {
    try {
      return joined((await pagesFrom(0, data?.total ?? 0, MAX_LIST_ROWS)).map((a) => a.items));
    } catch (err) {
      setSaveError((err as Error).message);
      return null;
    }
  };
  // the pages after the first of a whole list, fetched page by page once the first says how many rows there are
  // "Näytä lisää" raises the cap only: the rows already there stay on screen and only the new pages are asked for
  const restKey = whole ? listPath(0) : null;
  const [rest, setRest] = useState<{ key: string; base: ListAnswer; end: number; items: ListedRow[]; daySums: DaySum[] } | null>(null);
  const [restError, setRestError] = useState<string | null>(null);
  useEffect(() => {
    setRestError(null);
    if (!restKey || !data || loading) return;
    let stale = false;
    // the same first answer: keep what was fetched and ask from where it ended; a new answer starts again
    const before = rest && rest.key === restKey && rest.base === data ? rest : null;
    const from = before?.end ?? PAGE_ROWS;
    const end = from + pageOffsets(from, data.total, rowCap).length * PAGE_ROWS;
    pagesFrom(from, data.total)
      .then((answers) => {
        if (stale) return;
        const items = [...(before?.items ?? []), ...answers.flatMap((a) => a.items)];
        setRest({ key: restKey, base: data, end, items, daySums: [...(before?.daySums ?? []), ...answers.flatMap((a) => a.daySums ?? [])] });
      })
      .catch((err: Error) => {
        if (!stale) setRestError(err.message);
      });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- listPath is the address restKey is made of
  }, [restKey, data, loading, rowCap]);
  const restOf = rest && rest.key === restKey ? rest : null;
  /** The table has every row it will show: a page, or all the pages of a whole list. */
  const ready = data !== null && (!whole || data.total <= PAGE_ROWS || restOf !== null);
  const error = listError ?? restError;
  const items = useMemo(() => {
    if (!data) return [];
    return restOf ? joined([data.items, restOf.items]) : data.items;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- joined reads nothing of the render
  }, [data, restOf]);
  const lastPage = data ? (whole ? 1 : Math.max(1, Math.ceil(data.total / PAGE_ROWS))) : null;
  // an address past the end (rows left the filter, or a typed number) opens the last page there is
  useEffect(() => {
    if (!loading && lastPage !== null && pageNo > lastPage) window.location.replace(pageHref(lastPage));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pageHref reads the address of this filterKey
  }, [loading, lastPage, pageNo, filterKey]);
  // the next page starts at its first row, not where the link stood at the end of the last one
  const shownPage = useRef(pageNo);
  useEffect(() => {
    if (shownPage.current !== pageNo) window.scrollTo(0, 0);
    shownPage.current = pageNo;
  }, [pageNo]);
  const statements = useApi<{ statements: SavedStatement[] }>("/api/statements");
  const [billOpen, setBillOpen] = useState<ListedRow | null>(null);
  const savedOf = (id: string) => statements.data?.statements?.find((s) => s.billId === id) ?? null;
  const transferIds = useRef(new Set<string>());
  transferIds.current = new Set(items.filter((t) => t.isTransfer).map((t) => t.id));
  const merchantOf = useRef(new Map<string, string>());
  merchantOf.current = new Map(items.map((t) => [t.id, t.merchant]));
  const looks = useMemo(() => accountLooks(meta), [meta]);
  const daySums = useMemo(() => new Map([...(data?.daySums ?? []), ...(restOf?.daySums ?? [])].map((d) => [d.date, d])), [data, restOf]);

  // a search being typed takes one place in the history: its first words open it, the rest of the typing replaces it
  // (the box's pause), and leaving the box or Enter closes it, so the next search is a place of its own
  const typing = useRef(false);
  const set = (patch: Partial<Filters>) => {
    typing.current = false;
    open({ ...filters, ...patch });
  };
  const onSearch = (q: string, settled: boolean) => {
    // a word typed on the page's own month stays in it: the address keeps only the period it already names
    if (q !== filters.q) navigate("transactions", { ...filters, q, from: params.get("from") ?? "", to: params.get("to") ?? "", period: params.get("period") ?? "" }, false, typing.current);
    typing.current = !settled;
  };
  const view: TableView = { query: "", chip: filters.chip || null, group: null, sort: null };
  const onView = (next: TableView) => {
    if ((next.chip ?? "") !== filters.chip) open({ ...filters, chip: next.chip ?? "" });
  };
  const categoryLabel = (id: string) => meta.categories.find((c) => c.id === id)?.label ?? id;

  // stable, so the rows (memo) do not re-render while the user types or ticks the box
  const recategorize = useCallback(
    async (id: string, category: string, confirmed = false) => {
      // an own transfer is neutral; giving it a spending category counts the money twice
      const kind = meta.categories.find((c) => c.id === category)?.kind;
      if (!confirmed && transferIds.current.has(id) && kind !== "transfer") {
        setOwnTransfer({ id, category });
        return;
      }
      const merchant = merchantOf.current.get(id) ?? "";
      // a row without a merchant name changes alone: its placeholder merchant stands for every unnamed row
      const createRule = rememberRef.current && merchant !== UNKNOWN_MERCHANT;
      setSaving({ id, category });
      setSaveError(null);
      setChanged(null);
      setUndone(false);
      try {
        const r = await api<{ changed?: number; undo: CategoryUndo }>(`/api/transactions/${encodeURIComponent(id)}`, { method: "PATCH", body: { category, createRule } });
        setChanged({
          id,
          undo: r.undo,
          count: typeof r?.changed === "number" ? r.changed : 1,
          merchant,
          category: meta.categories.find((c) => c.id === category)?.label ?? category,
          categoryId: category,
          rule: createRule,
        });
        if (createRule) void fetchSiblings(merchant, category).then((found) => found && setChanged((c) => (c?.id === id ? { ...c, siblings: found } : c)));
        setEdits((n) => n + 1);
        reload();
      } catch (err) {
        setSaveError((err as Error).message);
        setSaving(null);
      }
    },
    [reload, meta.categories],
  );
  const undoChange = async () => {
    if (!changed || undoing) return;
    setUndoing(true);
    setSaveError(null);
    try {
      if (changed.siblings?.applied) await removeSiblings(changed.siblings);
      await api(`/api/transactions/${encodeURIComponent(changed.id)}/undo-category`, { method: "POST", body: changed.undo });
      setChanged(null);
      setUndone(true);
      setEdits((n) => n + 1);
      reload();
    } catch (err) {
      setSaveError((err as Error).message);
    } finally {
      setUndoing(false);
    }
  };
  // the saved value shows until the reload settles; a failed reload must not leave the chip disabled
  useEffect(() => {
    if (!loading) setSaving(null);
  }, [loading]);
  // on a phone the answer to a change floats above the list (it would be off screen at the top), so it leaves by itself
  useEffect(() => {
    if (!phone || !changed) return;
    const timer = window.setTimeout(() => setChanged(null), 8000);
    return () => window.clearTimeout(timer);
  }, [phone, changed]);
  useEffect(() => {
    if (!phone || !undone) return;
    const timer = window.setTimeout(() => setUndone(false), 8000);
    return () => window.clearTimeout(timer);
  }, [phone, undone]);

  // nothing asked: the whole history and no limit, so an empty answer is an empty account, not an empty month
  const nothingAsked = !Object.values(filters).some(Boolean);
  const rowProps = (t: ListedRow) => ({
    t,
    categories,
    pending: saving?.id === t.id ? saving.category : null,
    onCategory: recategorize,
    onNoteSaved: reload,
    look: looks.get(t.accountId),
    account: looks.get(t.accountId)?.name ?? t.accountId,
    remember,
    onRemember: setRemember,
    explained: savedOf(t.id)?.read ? savedOf(t.id)!.explainedCents : null,
    onStatement: setBillOpen,
  });

  return (
    <div className="stack tx-page">
      {ownTransfer && (
        <ConfirmDialog
          title={t("tx.own_ask")}
          confirmLabel={t("tx.own_confirm")}
          onConfirm={() => {
            const { id, category } = ownTransfer;
            setOwnTransfer(null);
            void recategorize(id, category, true);
          }}
          onCancel={() => setOwnTransfer(null)}
        >
          <p>{t("tx.own_note")}</p>
        </ConfirmDialog>
      )}
      {billOpen && (
        <CardStatement
          key={billOpen.id}
          bill={{ id: billOpen.id, bookingDate: billOpen.bookingDate, amountCents: billOpen.amountCents, merchant: billOpen.merchant }}
          saved={savedOf(billOpen.id)}
          onClose={() => setBillOpen(null)}
          onChanged={() => {
            statements.reload();
            reload();
            setEdits((n) => n + 1);
          }}
        />
      )}
      <TxBar
        filters={filters}
        categories={categories}
        accounts={accounts}
        severalAccounts={accounts.length > 1}
        looks={looks}
        marks={rowChips().map(({ key, label }) => ({ key, label }))}
        today={meta.today}
        set={set}
        clear={() => open({ from: "", to: "" })}
        onSearch={onSearch}
      />
      {filters.merchant && <MerchantPanel merchant={filters.merchant} scope={scope} refresh={edits} categoryLabel={categoryLabel} />}
      {filters.accountId && <AccountCard accountId={filters.accountId} meta={meta} scope={scope} />}
      {!data && !error && !filters.chip && <StripSkeleton />}
      {/* a mark narrows the rows in the browser, so the server's sums would be of rows the list does not show */}
      {data && data.total > 0 && !filters.chip && (
        <div className="tx-totals-wrap">
          {/* the month's own payees are of the list as it opens: a search, a limit or another period asks about other rows */}
          <TotalsStrip totals={data} income={filters.kind === "income"} today={meta.today} onPick={(p) => set(p)} rows={items} />
        </div>
      )}

      {error && !data ? (
        <ErrorCard message={error} onRetry={reload} />
      ) : (
        <section className={`card tx-card ${loading || (data && !ready && !restError) ? "loading" : ""}`} aria-label={t("nav.transactions")}>
          {error && (
            <Notice tone="error">
              {error}{" "}
              <Button onClick={reload}>
                {t("load.retry")}
              </Button>
            </Notice>
          )}
          {/* on a phone this floats at the bottom of the screen: the row that was changed is far from the top of the card */}
          <div className="tx-feedback">
            {saveError && (
              <Notice tone="error">
                {saveError}
                {phone && (
                  <IconButton label={t("ui.close")} onClick={() => setSaveError(null)}>
                    ×
                  </IconButton>
                )}
              </Notice>
            )}
            {changed !== null && !saveError && (
              <Notice tone="good" role="status" action={<Button variant="link" busy={undoing} onClick={() => void undoChange()}>{t("bills.undo")}</Button>}>
                {changed.rule && changed.merchant
                  ? tn(changed.count, "tx.moved_rule_one", "tx.moved_rule_many", { merchant: changed.merchant, category: changed.category })
                  : t("tx.moved", { category: changed.category })}
                {changed.rule && changed.merchant && (
                  <>
                    {" "}
                    <a href={hashOf({ page: "transactions", params: new URLSearchParams(), anchor: RULES_ANCHOR })}>{t("tx.show_rule")}</a>
                  </>
                )}
                {changed.siblings && (
                  <SiblingsLine siblings={changed.siblings} categoryId={changed.categoryId} onError={setSaveError} onApplied={(siblings) => { setChanged({ ...changed, siblings }); setEdits((n) => n + 1); reload(); }} />
                )}
                {phone && (
                  <IconButton label={t("ui.close")} onClick={() => setChanged(null)}>
                    ×
                  </IconButton>
                )}
              </Notice>
            )}
            {undone && changed === null && !saveError && (
              <Notice tone="info" role="status">
                {t("tx.undone")}
                {phone && (
                  <IconButton label={t("ui.close")} onClick={() => setUndone(false)}>
                    ×
                  </IconButton>
                )}
              </Notice>
            )}
          </div>
          <div>
            {data && ready && items.length > 0 && <TxTable items={items} whole={data.total <= items.length} allRows={allRows} today={meta.today} daySums={daySums} rowProps={rowProps} scope={scope} open={opened} onOpen={setOpened} view={view} onView={onView} />}
            {/* before the first answer the page is loading, not empty: grey rows stand where the list will */}
            {(!data || (!ready && data.items.length > 0)) && !error && <RowsSkeleton />}
            {data && !data.items.length && <EmptyList hidden={data.hidden ?? 0} asked={!nothingAsked} onShowTransfers={() => set({ transfers: "1" })} onClear={() => open({ from: "", to: "" })} />}
          </div>
          {data && ready && whole && data.total > items.length && (
            <p className="small muted tx-cut">
              {t("tx.shown", { shown: count(items.length), total: count(data.total) })}{" "}
              <Button variant="link" onClick={() => setMoreRows({ key: filterKey, cap: rowCap + MAX_LIST_ROWS })}>
                {t("tx.more")}
              </Button>
            </p>
          )}
          {data && !whole && data.items.length > 0 && lastPage !== null && lastPage > 1 && (
            <p className="small muted tx-cut">
              {count((shownPageNo - 1) * PAGE_ROWS + 1)}–{count((shownPageNo - 1) * PAGE_ROWS + data.items.length)} / {count(data.total)}
              {shownPageNo < lastPage && (
                <>
                  {" "}
                  <Button variant="link" href={pageHref(shownPageNo + 1)} rel="next">
                    {t("bills.next")}
                  </Button>
                </>
              )}
            </p>
          )}
          <FilterShortcut />
        </section>
      )}
    </div>
  );
}
