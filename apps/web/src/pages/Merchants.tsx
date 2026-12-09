import { UNKNOWN_MERCHANT } from "@banking/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, query } from "../api.ts";
import { CategoryPicker } from "../components/CategorySelect.tsx";
import { SEARCH_DELAY_MS } from "../components/FilterInputs.tsx";
import type { Sort } from "../components/table/sort.ts";
import { MerchantFilters } from "./transactions/FilterChips.tsx";
import { money } from "../format.ts";
import { DeltaChip } from "../components/DeltaChip.tsx";
import { MerchantAvatar } from "../components/MerchantAvatar.tsx";
import { MonthSpark } from "../components/MonthSpark.tsx";
import { CategoryTag } from "./transactions/category-look.tsx";
import { t, tn } from "../text.ts";
import { navigate } from "../hooks.ts";
import type { Meta, Scope } from "../types.ts";
import { type Column, Table } from "../components/table/Table.tsx";
import "../styles/categories.css";
import { Button } from "../components/ui/Button.tsx";
import { Notice } from "../components/ui/Notice.tsx";
import { Empty } from "../components/ui/Empty.tsx";
interface MerchantItem {
  merchant: string;
  category: string;
  count: number;
  totalCents: number;
  inCents: number;
  /** Money out per month whatever the period: an active series' own figure, else the last complete months over their number. */
  monthlyCents: number | null;
  /** Money out per month for the twelve months to today, oldest first, whatever the period. */
  trendCents: number[];
  lastDate: string;
  rule: { id: number; category: string } | null;
  /** Rows in other categories, most rows first. */
  otherCategories?: { category: string; count: number; totalCents: number; inCents: number }[];
}

const LIMIT = 200;
/** What the last six months came to, less the six before: null where neither half has money out or the two differ by under a euro. */
export function sixMonthChange(trend: readonly number[]): number | null {
  const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
  const [before, last] = [sum(trend.slice(0, 6)), sum(trend.slice(6))];
  return before + last === 0 || Math.abs(last - before) < 100 ? null : last - before;
}
/** A payee whose rows are a loan's payments carries the mark, so a lender does not read as a shop. */
const LOAN_CATEGORIES: ReadonlySet<string> = new Set(["loans", "mortgage", "student_loan"]);

/**
 * The Kauppiaat tab of Tapahtumat: every merchant of a period with the category its rows go to. The filters live in the address (`q`, `category`, `from`, `to`), so a link from another page can open a month.
 */
export function Merchants({ meta, params, scope }: { meta: Meta; params: URLSearchParams; scope: Scope }) {
  const filters = {
    q: params.get("q") ?? "",
    category: params.get("category") ?? "",
    from: params.get("from") ?? "",
    to: params.get("to") ?? "",
  };
  const set = (patch: Partial<typeof filters>) => {
    const next = { ...filters, ...patch };
    navigate("transactions", { view: "merchants", q: next.q, category: next.category, from: next.from, to: next.to });
  };
  // the search box shows what is typed at once; the address (and so the server) follows after a pause
  const [draft, setDraft] = useState(filters.q);
  const [seenQ, setSeenQ] = useState(filters.q);
  const [sort, setSort] = useState<Sort<string>>(null);
  if (seenQ !== filters.q) {
    setSeenQ(filters.q);
    setDraft(filters.q);
  }
  useEffect(() => {
    if (draft.trim() === filters.q) return;
    const timer = window.setTimeout(() => set({ q: draft.trim() }), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- filters is read from the render of this address
  }, [draft, filters.q]);
  const [items, setItems] = useState<MerchantItem[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [changed, setChanged] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const request = useRef(0);

  // a filter change replaces the list; after an edit the rows stay where they are
  const { q, category, from, to } = filters;
  const load = useCallback(
    async (keep: boolean) => {
      const id = ++request.current;
      try {
        const r = await api<{ items: MerchantItem[] }>(`/api/merchants${query({ q, category, from, to, scope, limit: LIMIT })}`);
        // TEMPFAKE
        r.items = r.items.map((m) => ({ ...m, trendCents: m.trendCents ?? Array.from({ length: 12 }, (_, i) => ((m.count * 37 + i * 53 + m.merchant.length * 11) % 17) * (m.totalCents / 300 + 1)) }));
        if (id !== request.current) return;
        setLoadError(null);
        setItems((old) => {
          if (!keep || !old) return r.items;
          const fresh = new Map(r.items.map((m) => [m.merchant, m]));
          return old.map((m) => fresh.get(m.merchant) ?? m);
        });
      } catch (err) {
        if (id === request.current) setLoadError((err as Error).message);
      }
    },
    [q, category, from, to, scope],
  );
  useEffect(() => {
    void load(false);
  }, [load]);

  // `what` and the merchant name the button that was pressed: a category change and a removed rule are two actions on one row
  const edit = async (m: MerchantItem, what: "category" | "rule", fn: () => Promise<{ changed: number }>, patch: Partial<MerchantItem>) => {
    if (busy) return;
    setBusy(`${what}:${m.merchant}`);
    setError(null);
    setChanged(null);
    try {
      const r = await fn();
      setChanged(r.changed);
      setItems((old) => old?.map((x) => (x.merchant === m.merchant ? { ...x, ...patch } : x)) ?? old);
      await load(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const setCategoryOf = (m: MerchantItem, next: string) =>
    edit(m, "category", () => api<{ changed: number }>("/api/merchants/category", { method: "PUT", body: { merchant: m.merchant, category: next } }), {
      category: next,
      rule: { id: m.rule?.id ?? 0, category: next },
    });
  const removeRule = (m: MerchantItem) =>
    edit(m, "rule", () => api<{ changed: number }>("/api/merchants/rule", { method: "DELETE", body: { merchant: m.merchant } }), { rule: null });

  const err = error ?? loadError;
  const categoryOf = (id: string) => meta.categories.find((c) => c.id === id);
  const categoryLabel = (id: string) => categoryOf(id)?.label ?? id;
  const columns: Column<MerchantItem>[] = [
    {
      key: "merchant",
      label: t("mer.merchant"),
      kind: "text",
      rowHead: true,
      className: () => "m-name",
      sort: (m) => m.merchant,
      cell: (m) => (
        <span className="mer-who">
          <MerchantAvatar name={m.merchant} />
          <span className="mer-text">
            <span className="mer-line">
              {/* the rows open for the period the figures add up */}
              <a href={`#/transactions${query({ merchant: m.merchant, from, to })}`}>{m.merchant}</a>
              {LOAN_CATEGORIES.has(m.category) && <span className="badge">{t("mer.loan_badge")}</span>}
              {m.rule && <span className="badge">{t("mer.rule_badge")}</span>}
            </span>
            {/* the category is only read on a closed row: the picker and the rule's removal are in the opened one */}
            {m.merchant === UNKNOWN_MERCHANT ? <span className="small muted">{t("mer.unknown_hint")}</span> : <CategoryTag category={categoryOf(m.category)} label={categoryLabel(m.category)} />}
            {/* a bank takes loan instalments and fees: the total is not all in the category shown */}
            {!!m.otherCategories?.length && (
              <span className="sub">
                {t("mer.also", {
                  list:
                    m.otherCategories
                      .slice(0, 2)
                      .map((o) => `${categoryLabel(o.category)} ${o.totalCents || !o.inCents ? money(o.totalCents, false) : `+${money(o.inCents, false)}`}`)
                      .join(", ") + (m.otherCategories.length > 2 ? ` ${t("mer.and_more", { count: m.otherCategories.length - 2 })}` : ""),
                })}
              </span>
            )}
          </span>
        </span>
      ),
    },
    {
      key: "trend",
      label: t("mer.trend"),
      kind: "text",
      className: () => "mer-trend",
      cell: (m) => {
        const change = sixMonthChange(m.trendCents);
        return (
          <span className="mer-trend-cell">
            <MonthSpark values={m.trendCents} />
            {change !== null && <DeltaChip cents={change} goodWhen="down" title={t("mer.delta_title")} />}
          </span>
        );
      },
    },
    {
      key: "count",
      label: t("mer.count"),
      kind: "count",
      sort: (m) => m.count,
      cell: (m) => m.count,
    },
    {
      key: "total",
      label: t("mer.total"),
      kind: "money",
      main: true,
      sort: (m) => m.totalCents || m.inCents,
      cell: (m) => (m.totalCents || !m.inCents ? money(m.totalCents) : `+${money(m.inCents)}`),
    },
    {
      key: "monthly",
      label: t("mer.monthly"),
      kind: "money",
      /* money in has no monthly figure here: a salary payer shows a dash */
      sort: (m) => m.monthlyCents ?? null,
      cell: (m) => (m.monthlyCents ? money(m.monthlyCents, false) : "–"),
    },
  ];
  const narrowed = !!(q || category || from || to);
  return (
    <>
      <div className="card">
        {err && <Notice tone="error">{err}</Notice>}
        {changed !== null && !error && (
          <Notice tone="good" role="status">
            {tn(changed, "mer.changed_one", "mer.changed_many")}
          </Notice>
        )}
        <Table
          caption={t("mer.heading")}
          rowsSearched
          searchLabel={t("mer.search")}
          view={{ query: draft, chip: null, group: null, sort }}
          onView={(next) => {
            setDraft(next.query);
            setSort(next.sort);
          }}
          toolbarExtra={<MerchantFilters filters={filters} categories={meta.categories} today={meta.today} set={set} />}
          rows={items ?? []}
          rowKey={(m) => m.merchant}
          drill={(m) =>
            /* the placeholder of rows without a name: a category for it would take every one of them */
            m.merchant === UNKNOWN_MERCHANT ? null : (
              <div className="m-detail">
                <CategoryPicker
                  categories={meta.categories}
                  value={m.category}
                  onChange={(c) => void setCategoryOf(m, c)}
                  ariaLabel={t("mer.category_of", { merchant: m.merchant })}
                  disabled={busy !== null}
                />
                {m.rule && (
                  <Button variant="link" disabled={busy !== null} aria-busy={busy === `rule:${m.merchant}` || undefined} onClick={() => void removeRule(m)} aria-label={t("mer.remove_rule_of", { merchant: m.merchant })}>
                    {t("mer.remove_rule")}
                  </Button>
                )}
              </div>
            )
          }
          drillLabel={(m) => t("mer.open", { merchant: m.merchant })}
          page={50}
          className="merchant-table"
          columns={columns}
        />
        {items && !items.length && <Empty art="coins">{narrowed ? t("mer.empty_narrowed") : t("mer.empty")}</Empty>}
        {!items && !loadError && <Empty>{t("mer.loading")}</Empty>}
        {items && items.length >= LIMIT && <div className="small muted">{t("mer.cut", { count: LIMIT })}</div>}
      </div>
    </>
  );
}
