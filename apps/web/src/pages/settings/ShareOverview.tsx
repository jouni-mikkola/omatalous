/**
 * Asetukset > Pankit ja tilit, under the accounts: the accounts other members have shared with the viewer.
 * Decision: a member sees which accounts are another member's and read-only, so they know whose figures they may not change.
 */
import type { Meta } from "../../types.ts";
import { Table, type Column } from "../../components/table/Table.tsx";
import { t } from "../../text.ts";

type Shared = Meta["sharedAccounts"][number];

export function ShareOverview({ meta }: { meta: Meta }) {
  if (!meta.sharedAccounts.length) return null;
  const columns: Column<Shared>[] = [
    { key: "account", label: t("set.acc.account"), kind: "text", cell: (a) => a.name },
    { key: "owner", label: t("set.ash.owner"), kind: "text", cell: (a) => a.ownerName },
  ];
  return <Table<Shared> caption={t("set.ash.shared_read_only")} rows={meta.sharedAccounts} rowKey={(a) => a.id} columns={columns} />;
}
