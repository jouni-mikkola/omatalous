// Decision: which bank figures are current, and whose connection needs attention?
import type { BankFreshness } from "@banking/core";
import { useId } from "react";
import { dateTime } from "../../format.ts";
import { settingsHash } from "../../routes.ts";
import { t } from "../../text.ts";
import { type Column, Table } from "../table/Table.tsx";
import { Button } from "../ui/Button.tsx";
import { useModal } from "../useModal.ts";
import "../../styles/home-entries.css";

type Account = BankFreshness["accounts"][number];

export default function BankUpdates({ freshness, today, close }: { freshness: BankFreshness; today: string; close: () => void }) {
  const ref = useModal();
  const id = useId();
  const title = t("sync.accounts");
  const columns: Column<Account>[] = [
    {
      key: "account", label: t("row.account"), kind: "text", rowHead: true,
      cell: (a) => (
        <>
          {a.name}
          {a.shared && <span className="entry-label">{t("sync.shared")}</span>}
          {a.state !== "current" && <span className="entry-label">{t(a.state === "late" ? "sync.delayed" : a.shared ? "sync.shared_request" : "sync.check")}</span>}
        </>
      ),
    },
    { key: "last", label: t("sync.last"), kind: "text", cell: (a) => <time dateTime={a.lastSyncedAt}>{dateTime(a.lastSyncedAt, today)}</time> },
  ];
  return (
    <dialog ref={ref} aria-labelledby={id} className="home-entries bank-updates" onCancel={(e) => { e.preventDefault(); close(); }}>
      <header>
        <h2 id={id}>{title}</h2>
        <Button autoFocus onClick={close}>{t("ui.close")}</Button>
      </header>
      <Table caption={title} rows={freshness.accounts} columns={columns} rowKey={(a) => a.id} toolbar={false} csv={false} />
      {freshness.accounts.some((a) => !a.shared) && <a className="entry-link" href={settingsHash("banks")}>{t("set.tab.banks")}</a>}
    </dialog>
  );
}
