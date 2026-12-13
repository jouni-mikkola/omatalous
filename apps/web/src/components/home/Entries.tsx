// Decision: which payments account for this figure and what did each contribute?
import type { DashboardEntries } from "@banking/core";
import { useId } from "react";
import { query } from "../../api.ts";
import { dateRange, dayMonth, rowMoney } from "../../format.ts";
import { useApi } from "../../hooks.ts";
import { t } from "../../text.ts";
import type { Scope } from "../../types.ts";
import { ErrorCard } from "../ErrorCard.tsx";
import { type Column, Table } from "../table/Table.tsx";
import { Button } from "../ui/Button.tsx";
import { useModal } from "../useModal.ts";
import type { Selection } from "./Numbers.tsx";
import "../../styles/home-entries.css";

type Row = DashboardEntries["rows"][number];

export default function Entries({ selection, scope, range: { from, to }, today, close }: {
  selection: Selection; scope: Scope; range: { from: string; to: string }; today: string; close: () => void;
}) {
  const ref = useModal();
  const id = useId();
  const { figure, category, label, cents } = selection;
  const { data, error, reload } = useApi<DashboardEntries>(`/api/dashboard/entries${query({ scope, from, to, figure, category })}`);
  const columns: Column<Row>[] = [
    {
      key: "name", label: t("home.entry"), kind: "text", rowHead: true,
      cell: (r) => (
        <>
          {r.name}
          <span className="entry-label"><time dateTime={r.date}>{dayMonth(r.date)}</time>{!category && r.label}</span>
        </>
      ),
    },
    { key: "amount", label: t("ui.amount"), kind: "money", main: true, cents: (r) => r.cents, cell: (r) => rowMoney(r.cents) },
  ];
  return (
    <dialog ref={ref} aria-labelledby={id} className="home-entries" onCancel={(e) => { e.preventDefault(); close(); }}>
      <header>
        <h2 id={id}>{label}</h2>
        <Button autoFocus onClick={close}>{t("ui.close")}</Button>
      </header>
      <div className="entry-total">
        <span>{dateRange(from, to, today)}</span>
        <b>{rowMoney(data?.totalCents ?? cents)}</b>
      </div>
      {error && <ErrorCard message={error} onRetry={reload} />}
      {!error && !data && <p role="status">{t("load.loading")}</p>}
      {data && (
        <>
          {data.totalCents !== cents && <p role="status">{t("home.entries_changed")}</p>}
          {data.rows.length ? (
            <Table<Row & { index: number }> caption={label} rows={data.rows.map((r, index) => ({ ...r, index }))} columns={columns} rowKey={(r) => String(r.index)} page={25} toolbar={false} csv={false} />
          ) : <p>{t("tx.no_match")}</p>}
          <a className="entry-link" href={`#/transactions${query({ from, to, category })}`}>{t(category ? "home.bank_category" : "home.bank_period")}</a>
        </>
      )}
    </dialog>
  );
}
