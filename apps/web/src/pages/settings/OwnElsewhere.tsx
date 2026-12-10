/**
 * Decision: which of the household's own accounts to connect next.
 *
 * The accounts the transfers show and no connection holds (core `ownAccountsElsewhere`): what went there and came
 * back, and the way to connect a bank. The server finds them; this only draws them.
 */
import { type Column, Table } from "../../components/table/Table.tsx";
import { money } from "../../format.ts";
import { CONNECT_BANK_HASH } from "../../routes.ts";
import { t, tn } from "../../text.ts";
import type { Meta } from "../../types.ts";

type Elsewhere = NonNullable<Meta["ownElsewhere"]>[number];

/** "Revolut", "Oma tili •••• 1234", or the own account whose number the bank did not give. */
const nameOf = (a: Elsewhere): string => a.name ?? (a.digits ? t("set.else.own_account_digits", { digits: a.digits }) : t("set.else.own_account"));

/** What moved, each direction only when money went that way. */
export function movedText(a: Pick<Elsewhere, "rows" | "outCents" | "inCents">): string {
  const parts = [a.outCents > 0 ? t("set.else.out", { amount: money(a.outCents) }) : "", a.inCents > 0 ? t("set.else.in", { amount: money(a.inCents) }) : ""].filter(Boolean);
  return [tn(a.rows, "set.else.rows_one", "set.else.rows_many"), ...parts].join(", ");
}

export function OwnElsewhere({ accounts }: { accounts: Meta["ownElsewhere"] }) {
  if (!accounts?.length) return null;
  const columns: Column<Elsewhere>[] = [
    {
      key: "name",
      label: t("set.acc.account"),
      kind: "text",
      rowHead: true,
      cell: (a) => (
        <>
          <div className="acc-name">{nameOf(a)}</div>
          <div className="sub acc-line">{movedText(a)}</div>
        </>
      ),
    },
    { key: "connect", label: t("set.acc.actions"), headHidden: true, kind: "text", className: () => "num", cell: () => <a href={CONNECT_BANK_HASH}>{t("set.else.connect")}</a> },
  ];
  return <Table<Elsewhere> caption={t("set.else.title")} captionVisible rows={accounts} rowKey={(a) => a.key} columns={columns} />;
}
