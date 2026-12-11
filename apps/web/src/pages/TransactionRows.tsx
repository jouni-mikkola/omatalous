import { isCardBill, UNKNOWN_MERCHANT } from "@banking/core";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import { query } from "../api.ts";
import { countryName } from "../country.ts";
import { date, dayHeading, money, moneyIn } from "../format.ts";
import { t as msg } from "../text.ts";
import { ExtensionRowParts } from "../components/ExtensionRowParts.tsx";
import { saveCsv, tableCsv } from "../components/table/csv.ts";
import { Button } from "../components/ui/Button.tsx";
import { type Column, Table, type TableView } from "../components/table/Table.tsx";
import { LONG_LIST_ROWS } from "../components/table/view.ts";
import { type Fact, KeyValue } from "../components/table/KeyValue.tsx";
import { partAnchor } from "../part.ts";
import { settingsCardHash } from "../routes.ts";
import type { Scope, TransactionItem } from "../types.ts";
import { CategoryLabel, CategoryMenu, SharedCategory } from "./transactions/CategoryChip.tsx";
import { type CategoryChoice, CategoryTag } from "./transactions/category-look.tsx";
import { MerchantAvatar } from "../components/MerchantAvatar.tsx";
import type { AccountLook } from "./transactions/Marks.tsx";
import { MerchantDrill } from "./transactions/MerchantDrill.tsx";
import { RememberLine } from "./transactions/RememberLine.tsx";
import { RowMenu } from "./transactions/RowMenu.tsx";
import { RowNote } from "./transactions/RowNote.tsx";
import { RowParts, RowSplit, splittable } from "./transactions/RowSplit.tsx";
// The rows of Tapahtumat: the shared table with a group for each day. A row says who and how much, with the category as a dot and its name under the payee. The one control is the chevron: it opens the row, which holds the row's one menu
// (the category and whether it becomes a rule, the payee's rows, the card bill's statement, whose share it is) and the payee's twelve months. The page, its filters and its saving are in Transactions.tsx.

/** The width under which the page floats its answers above the list (the width of the table's block layout). */
const PHONE = "(max-width: 600px)";
const onPhoneChange = (notify: () => void) => {
  const m = window.matchMedia(PHONE);
  m.addEventListener("change", notify);
  return () => m.removeEventListener("change", notify);
};
export function usePhone(): boolean {
  return useSyncExternalStore(onPhoneChange, () => window.matchMedia(PHONE).matches);
}

/** How many rows the list asks the server for at once: one page of it. */
export const PAGE_ROWS = 100;
/** The offsets of the pages from the row `from` on, up to `cap` rows of the `total` in all. */
export const pageOffsets = (from: number, total: number, cap: number): number[] => {
  const offsets: number[] = [];
  for (let offset = from; offset < Math.min(total, cap); offset += PAGE_ROWS) offsets.push(offset);
  return offsets;
};
/** The page of the list the address names (`?page=2`), from 1; anything that is no whole number above 1 is the first. */
export const pageOf = (params: URLSearchParams): number => {
  const n = Number(params.get("page"));
  return Number.isSafeInteger(n) && n > 1 ? n : 1;
};

/** Rows are newest first, so the days are runs of equal booking dates. */
function byDay<T extends TransactionItem>(items: T[]): { day: string; items: T[] }[] {
  const days: { day: string; items: T[] }[] = [];
  for (const t of items) {
    const last = days[days.length - 1];
    if (last?.day === t.bookingDate) last.items.push(t);
    else days.push({ day: t.bookingDate, items: [t] });
  }
  return days;
}

/** What all the filter's rows of one day add up to, the server's (`daySums`), also on a day the page limit cuts. */
export interface DaySum {
  date: string;
  inCents: number;
  outCents: number;
  /** What came in less what went out and what moved onto savings (negative: taken out), so it adds up with the day's rows. */
  netCents: number;
}

/** A row as /api/transactions gives it. In the own view a row of a joint account also carries the viewer's part of the bank's amount. */
export type ListedRow = TransactionItem & { partCents?: number };

/** The link of a row whose payer is not told: to the account's parts on Tilit, where the question is answered. null for a row with none open. */
export const ownerLink = (t: Pick<ListedRow, "openCents" | "accountId">): string | null => (t.openCents ? settingsCardHash(partAnchor(t.accountId)) : null);

/**
 * The row's figure: the viewer's part where the server gives one (a joint account's row in the own view), else the bank's
 * amount. The day's sums (`daySums`) are the day's money as the front page counts it, so with a card statement read a
 * bill's day holds what the bill leaves of it, and the day of a purchase the statement lists holds that purchase though no
 * row of the list is its own.
 */
const shownCents = (t: ListedRow): number => t.partCents ?? t.amountCents;
/** The bank's amount under a row whose figure is a part of it; null for a row that is all the viewer's. */
const wholeOfRow = (t: ListedRow): string | null => (t.partCents === undefined || t.partCents === t.amountCents ? null : msg("row.whole", { amount: signed(t.amountCents) }));
/** Money in wears its plus, as on the row's figure. */
const signed = (cents: number): string => (cents > 0 ? `+${money(cents)}` : money(cents));

const cardBill = (t: ListedRow): boolean => isCardBill({ category: t.category, spend: -t.amountCents });

/** The statement of a card bill row: its explained sum and the way to open it. */
interface StatementProps {
  explained?: number | null;
  onStatement?: (t: ListedRow) => void;
}

/** The quiet tags of a row: what the bank or the app says of it, in words, never by colour alone. "käsin" is the dot on the category chip, so it is not here. */
function Tags({ t, explained }: { t: ListedRow } & Pick<StatementProps, "explained">) {
  const company = t.industry ? [t.industry.companyName, t.industry.businessId, t.industry.label].filter(Boolean).join(", ") : null;
  return (
    <>
      {t.split && <span className="tx-tag">{msg("row.tag_parts", { n: String(t.split.length) })}</span>}
      {t.status === "pending" && <span className="tx-tag warn">{msg("row.tag_pending")}</span>}
      {t.categorySource === "match" && <span className="tx-tag">{msg("row.tag_refund")}</span>}
      {(t.categorySource === "guess" || t.categorySource === "fallback") && <span className="tx-tag">{msg("row.tag_guess")}</span>}
      {company && (
        <span className="tx-tag" title={company}>
          {msg("row.tag_register")}
        </span>
      )}
      {cardBill(t) && <span className="tx-tag">{explained ? msg("row.tag_itemised", { sum: money(explained) }) : msg("row.card_bill")}</span>}
    </>
  );
}

export interface RowProps extends StatementProps {
  t: ListedRow;
  categories: CategoryChoice[];
  pending: string | null;
  onCategory: (id: string, category: string) => void;
  /** The reader's note or split on a row was saved: the list is read again. */
  onNoteSaved: () => void;
  look?: AccountLook;
  account: string;
  /** The rule a change of category makes for the payee's other rows: on or off, set in the line of the opened row. */
  remember?: boolean;
  onRemember?: (on: boolean) => void;
}

/** The row's figure is plain text; its basis belongs to the opened detail. An own transfer is outside the day's sums, so its figure is quiet. */
function Amount({ t }: { t: ListedRow }) {
  return <span className={`tx-amount${t.isTransfer ? " moved" : t.amountCents > 0 ? " in" : ""}${t.status === "pending" ? " pending" : ""}`}>{signed(shownCents(t))}</span>;
}

/** The bank's amount under the viewer's part; the way to name the payer is in the detail. */
function Part({ t }: { t: ListedRow }) {
  const whole = wholeOfRow(t);
  return <>{whole && <span className="tx-part">{whole}</span>}{ownerLink(t) && <span className="tx-part">{msg("row.no_split")}</span>}</>;
}

/** The payee's name as the reader sees it: a row with no payee is stored under one fixed word, shown in the reader's language. */
const nameOf = (t: Pick<ListedRow, "merchant">): string => (t.merchant === UNKNOWN_MERCHANT ? msg("tx.unknown_merchant") : t.merchant);

/** The category under the payee on a closed row, a dot in its group's colour and its name; the opened row shows it as a chip, and the account. */
function CategoryWords({ t, categories, pending }: { t: ListedRow } & Pick<RowProps, "categories" | "pending">) {
  const shown = pending ?? t.category;
  const labelOf = (id: string) => categories.find((c) => c.id === id)?.label ?? id;
  return (
    <span className="tx-category">
      {t.split ? <span className="tx-cat-name">{[...new Set(t.split.map((p) => labelOf(p.category)))].join(", ")}</span> : <CategoryTag tint={t.tint} label={labelOf(shown)} />}
      {t.categorySource === "user" && <span className="tx-chip-manual" title={msg("tx.manual")}>
          <span className="sr-only">{msg("tx.manual")}</span>
        </span>}
    </span>
  );
}

/** The payee's name, the quiet tags and an add-on's mark. What the bank wrote is in the opened row (`rowFacts`), not on every closed one. */
function Who({ t, explained, categories, pending }: { t: ListedRow } & Pick<StatementProps, "explained"> & Pick<RowProps, "categories" | "pending">) {
  return (
    <span className="tx-who">
      <MerchantAvatar name={nameOf(t)} />
      <span className="tx-main">
        <span className="tx-line">
          <span className="tx-name">{nameOf(t)}</span>
          <Tags t={t} explained={explained} />
          <ExtensionRowParts row={t} mark />
        </span>
        <CategoryWords t={t} categories={categories} pending={pending} />
      </span>
    </span>
  );
}

/** Stands in the sentence of an own rule where its words go, so they can be a link. */
const RULE_WORDS_MARK = "\u0000";

/**
 * The way a row got its category, as a sentence with the evidence: the word or rule, the merchant code, the payee's other
 * rows, the register's trade. A shared row names only the source of a rule or a choice: those are the owner's.
 */
function whyCategory(t: ListedRow, categoryLabel: string): ReactNode {
  const category = categoryLabel;
  const merchant = nameOf(t);
  const incoming = t.amountCents > 0;
  switch (t.categorySource) {
    case "user":
      return msg(t.own ? "row.why_user" : "row.why_user_shared");
    case "rule":
      if (!t.own) return msg("row.why_rule_shared", { category });
      if (t.ownRule) {
        // the words are the way to the rule in Säännöt
        const [before, after] = msg("row.why_own_rule", { field: msg(`rule.field_${t.ownRule.field}`), words: RULE_WORDS_MARK, category }).split(RULE_WORDS_MARK);
        return (
          <>
            {before}
            <a href="#/transactions?view=rules">{t.ownRule.pattern}</a>
            {after}
          </>
        );
      }
      return t.builtinWord ? msg("row.why_rule_word", { word: t.builtinWord.toLocaleLowerCase("fi"), category }) : msg("row.why_rule", { category });
    case "mcc":
      return msg("row.why_mcc", { mcc: t.mcc ?? "–", category });
    case "merchant":
      return msg(incoming ? "row.why_merchant_in" : "row.why_merchant", { merchant, category });
    case "industry":
      return t.industry?.companyName ? (t.industry.label ? msg("row.why_industry", { company: t.industry.companyName, label: t.industry.label.toLocaleLowerCase("fi"), category }) : msg("row.why_industry_company", { company: t.industry.companyName, category })) : msg("row.why_industry_word", { category });
    case "guess":
      // what the guess read: a person both ways, a deposit machine, an agency, else the shape of a web purchase
      if (t.category === "p2p") return msg("row.why_guess_person", { merchant, category });
      if (incoming) return msg(t.category === "cash" ? "row.why_guess_cash" : "row.why_guess_agency", { merchant, category });
      return msg("row.why_guess", { merchant, category });
    case "fallback":
      return msg(incoming ? "row.why_fallback_in" : "row.why_fallback", { merchant, category });
    case "default":
      return msg(incoming ? "row.why_default_in" : "row.why_default", { merchant, category });
    case "transfer":
      return msg("row.why_transfer");
    case "match":
      return msg("row.why_match", { merchant, category });
    case "payer":
      return msg("row.why_payer", { merchant, category });
  }
}

/** What the bank sent of a row, each field by its name and whole, then why the row has its category (`categoryLabel` is the name of the row's stored category). */
export function rowFacts(t: ListedRow, account: string, categoryLabel: string): Fact[] {
  // a field the bank left out or empty is not listed
  const text = (name: string, s: string | null | undefined): Fact | null => (s?.trim() ? [name, s.trim()] : null);
  const incoming = t.amountCents > 0;
  const facts: (Fact | null)[] = [
    [msg("row.account"), account],
    text(incoming ? msg("row.bank_payer") : msg("row.bank_payee"), t.counterparty),
    text(incoming ? msg("row.payer_account") : msg("row.payee_account"), t.counterpartyIban),
    text(msg("row.message"), t.description),
    text(msg("row.reference"), t.reference),
    [msg("row.booked"), date(t.bookingDate)],
    t.purchaseDate && t.purchaseDate !== t.bookingDate ? [msg("row.purchase_date"), date(t.purchaseDate)] : null,
    t.valueDate && t.valueDate !== t.bookingDate && t.valueDate !== t.purchaseDate ? [msg("row.value_date"), date(t.valueDate)] : null,
    // the bank's type is the message of a row that has no other: it is said once
    t.bankType !== t.description ? text(msg("row.bank_type"), t.bankType) : null,
    t.cardRow?.country ? [msg("row.country"), countryName(t.cardRow)] : null,
    t.cardRow?.original ? [msg("row.original_sum"), moneyIn(Math.round(t.cardRow.original.amount * 100), t.cardRow.original.currency)] : null,
    // the card's own rows on this account: who paid on a joint account, and when a card was changed
    t.payingCard ? [msg("row.paying_card"), <a key="card" href={`#/transactions${query({ accountId: t.accountId, card: t.payingCard })}`}>{`•••• ${t.payingCard}`}</a>] : null,
    typeof t.balanceAfterCents === "number" ? [msg("row.balance_after"), money(t.balanceAfterCents)] : null,
    t.status === "pending" ? [msg("row.status"), msg("row.pending_fact")] : null,
    [msg("row.why"), whyCategory(t, categoryLabel)],
  ];
  return facts.filter((f): f is Fact => !!f);
}

/** What the opened row holds: what the bank sent, the row's menu, and the payee's months. */
function Detail({ t, categories, pending, onCategory, onNoteSaved, onStatement, scope, remember, onRemember, look, account }: RowProps & { scope: Scope }) {
  const owner = ownerLink(t);
  const text = signed(shownCents(t));
  const shown = pending ?? t.category;
  const categoryLabel = categories.find((c) => c.id === shown)?.label ?? shown;
  const [splitting, setSplitting] = useState(false);
  return (
    <div className="tx-detail">
      <KeyValue className="tx-detail-facts" items={rowFacts(t, `${account}${look?.short.startsWith("••") ? ` ${look.short}` : ""}`, categories.find((c) => c.id === t.category)?.label ?? t.category)} />
      <div className="tx-detail-acts">
        {t.own ? <CategoryLabel categories={categories} value={shown} manual={t.categorySource === "user"} /> : <SharedCategory categories={categories} value={t.category} manual={t.categorySource === "user"} />}
        <RowMenu
          label={msg("row.actions", { name: nameOf(t) })}
          panel={
            t.own
              ? {
                  key: "category",
                  label: msg("row.category", { category: categoryLabel }),
                  ariaLabel: msg("row.category_now", { name: nameOf(t), category: categoryLabel }),
                  title: msg("row.category_of", { name: nameOf(t) }),
                  render: (close) => (
                    <CategoryMenu
                      categories={categories}
                      value={pending ?? t.category}
                      onPick={(id) => {
                        close();
                        if (id !== (pending ?? t.category)) onCategory(t.id, id);
                      }}
                    />
                  ),
                }
              : null
          }
          items={[
            { key: "all", label: msg("row.all_of", { name: nameOf(t) }), href: `#/transactions?merchant=${encodeURIComponent(t.merchant)}` },
            ...(cardBill(t) && t.own && onStatement ? [{ key: "statement", label: msg("row.itemise"), onAction: () => onStatement(t) }] : []),
            ...(owner ? [{ key: "owner", label: msg("row.whose"), href: owner }] : []),
          ]}
        />
        {wholeOfRow(t) && shownCents(t) !== 0 && (
          <span>{msg("row.your_share")}: {text}</span>
        )}
        {!splitting && (t.split || splittable(t, categories)) && (
          <Button onClick={() => setSplitting(true)}>{msg(t.split ? "row.split_edit" : "row.split")}</Button>
        )}
      </div>
      {t.split && !splitting && <RowParts t={t} categories={categories} />}
      {splitting && <RowSplit t={t} categories={categories} onSaved={onNoteSaved} onClose={() => setSplitting(false)} />}
      {!splitting && t.own && onRemember && t.merchant !== UNKNOWN_MERCHANT && <RememberLine merchant={t.merchant} inCount={t.categorySource !== "user"} remember={remember ?? true} onRemember={onRemember} />}
      {t.own && <RowNote key={`${t.id}:${t.note ?? ""}`} id={t.id} note={t.note} onSaved={onNoteSaved} />}
      <ExtensionRowParts row={t} />
      <MerchantDrill merchant={t.merchant} category={t.category} scope={scope} />
    </div>
  );
}

/** The marks the filter menu names (Käsin luokitellut, Varaukset): rows the reader or the bank has marked. The table narrows the rows it has by them. */
export const rowChips = () => [
  { key: "manual", label: msg("row.chip_manual"), test: (t: ListedRow) => t.categorySource === "user" },
  { key: "pending", label: msg("row.chip_pending"), test: (t: ListedRow) => t.status === "pending" },
];

/** A day's net in its group row, what came in less what went out and what moved onto savings; nothing for a day of rows that count for none of them. */
function DaySums({ sum }: { sum: Pick<DaySum, "inCents" | "outCents" | "netCents"> | undefined }) {
  if (!sum || sum.netCents === 0) return null;
  const net = sum.netCents;
  return <span className={`rt-sub tx-day-net${net > 0 ? " in" : ""}`}>{signed(net)}</span>;
}

/**
 * The list: a day is a group, its row says the day and what the day's rows add up to (the server's). An amount is its figure and, on a joint row, the bank's sum under it. The rows stay newest first as the
 * server sends them. An opened row shows its payee's twelve months under it.
 */
export function TxTable({ items, whole = true, allRows, today, daySums, rowProps, scope, open, onOpen, view, onView }: { items: ListedRow[]; /** The rows are all the filter has (the default). A page of a longer list keeps the chosen mark (a row with the mark can be on another page), and its CSV link fetches the other pages too (`allRows`; null when they did not come). */ whole?: boolean; allRows?: () => Promise<ListedRow[] | null>; today: string; daySums: Map<string, DaySum>; rowProps: (t: ListedRow) => RowProps; scope: Scope; open: string | null; onOpen: (id: string | null) => void; view: TableView; onView: (next: TableView) => void }) {
  const days = byDay(items);
  // the page's bar has no note of its own, so a mark none of the rows has says so under the empty list
  const chosen = rowChips().find((c) => c.key === view.chip);
  const noMatch = !!chosen && !items.some(chosen.test);
  const columns: Column<ListedRow>[] = [
    // the marks Suodata names narrow the rows (view.chip); one no row has filters to nothing and the list says so
    { key: "who", label: msg("row.who"), kind: "text", rowHead: true, chips: rowChips(), csv: (t) => t.merchant, cell: (t) => <Who t={t} explained={rowProps(t).explained} categories={rowProps(t).categories} pending={rowProps(t).pending} /> },
    {
      key: "amount",
      label: msg("table.amount"),
      kind: "money",
      main: true,
      csv: (t) => shownCents(t) / 100,
      cell: (t) => (
        <>
          <Amount t={t} />
          <Part t={t} />
        </>
      ),
    },
  ];
  // the category has no column on the page; the file has it after the payee
  const categoryName = (t: ListedRow): string => {
    const p = rowProps(t);
    const id = p.pending ?? t.category;
    return p.categories.find((c) => c.id === id)?.label ?? id;
  };
  const fileColumns: Column<ListedRow>[] = [columns[0]!, { key: "category", label: msg("row.category_col"), kind: "text", csv: categoryName }, columns[1]!];
  const caption = msg("row.transactions");
  // the file of a paged list: every row of the filter by its day, as the table's own file of a whole list has them
  const saveAll = async () => {
    const mark = rowChips().find((c) => c.key === view.chip);
    const rows = whole ? (mark ? items.filter(mark.test) : items) : await allRows?.();
    if (rows) saveCsv(caption, tableCsv(fileColumns, rows, byDay(rows).map((d) => ({ key: d.day, title: d.day, rows: d.items }))));
  };
  return (
    <>
    <Table<ListedRow>
      caption={caption}
      className="tx-table"
      rows={items}
      rowKey={(t) => t.id}
      columns={columns}
      groups={days.map((d) => {
        const sum = daySums.get(d.day);
        return {
          key: d.day,
          title: dayHeading(d.day, today),
          figure: <DaySums sum={sum} />,
          figureSpan: 1,
          csv: d.day,
          rows: d.items,
        };
      })}
      // on a phone the whole row opens it (the chevron stays as the keyboard's and the screen reader's control); a control in the row keeps its own click
      rowProps={(t) => ({
        onClick: (e) => {
          if (!window.matchMedia(PHONE).matches || (e.target as HTMLElement).closest("a, button, input, select, [role=menuitem]")) return;
          onOpen(open === t.id ? null : t.id);
        },
      })}
      open={open}
      onOpen={onOpen}
      drill={(t) => <Detail {...rowProps(t)} scope={scope} />}
      drillLabel={(r) => msg("row.open_months", { name: nameOf(r) })}
      // the page's own bar (TxBar) holds the search and the filters; the server searches, so the table does not
      toolbar={false}
      rowsSearched
      view={view}
      onView={onView}
    />
    {noMatch && <p className="tx-no-match">{msg("table.no_match")}</p>}
    {(whole ? items.length > LONG_LIST_ROWS : !!allRows && items.length > 0) && (
      <p className="rt-csv">
        <Button variant="link" onClick={() => void saveAll()}>
          {msg("table.csv")}
        </Button>
      </p>
    )}
    </>
  );
}

/** The table before the first answer: a day's row and four rows, grey bars where the payee and the figure will stand. */
export function RowsSkeleton() {
  return (
    <div className="tx-skel-rows" role="status" aria-live="polite">
      <span className="sr-only">{msg("load.loading")}</span>
      <span className="tx-skel-group" aria-hidden="true">
        <span className="sk-bar sk-label" />
      </span>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="tx-skel-row" aria-hidden="true">
          <span className="sk-bar sk-name" />
          <span className="sk-bar sk-num" />
        </span>
      ))}
    </div>
  );
}
