// Decision: which payments leave the accounts before the payday, so the household sees what the sum left is made of
import { dayMonth } from "../../format.ts";
import { hashOf } from "../../routes.ts";
import { t } from "../../text.ts";
import type { DashboardData } from "../../types.ts";
import { type Column, Table } from "../table/Table.tsx";

export type KnownLowPoint = Extract<NonNullable<DashboardData["home"]["lowPoint"]>, { known: true }>;
type Step = KnownLowPoint["steps"][number];

/** The payments shown before a link to the rest. */
const SHOWN = 6;

/** Laskut at its table, where the bills the sum takes off stand by month. */
export const billsHref = hashOf({ page: "bills", params: new URLSearchParams(), anchor: "laskut-taulukko" });

/** The payments of the walk of core's `lowPoint` before the payday: what pays out, a card's whole debt taken off today apart (the card line tells it). */
export function paymentsOf(low: KnownLowPoint | null): Step[] {
  return low ? low.steps.filter((s) => s.cents < 0 && !s.cardDebt) : [];
}

const columns: Column<Step>[] = [
  { key: "day", label: t("home.days_col_day"), kind: "text", rowHead: true, cell: (s) => dayMonth(s.date) },
  { key: "payee", label: t("home.col_payee"), kind: "text", cell: (s) => (s.estimate ? t("home.days_estimate", { payee: s.payee }) : s.payee) },
  { key: "sum", label: t("home.col_sum"), kind: "money", main: true, precision: "cents", cents: (s) => s.cents },
];

/**
 * The payments before the payday as a short list: date, payee and sum, each a step of core's walk. At most six, then a link
 * to Laskut. Nothing is added up here.
 */
export function Payments({ payments }: { payments: Step[] }) {
  if (payments.length === 0) return null;
  const shown = payments.slice(0, SHOWN);
  return (
    <div className="home-payments">
      <Table<Step> caption={t("home.payments_caption")} captionVisible rows={shown} rowKey={(s) => `${shown.indexOf(s)}:${s.date}:${s.payee}:${s.cents}`} columns={columns} toolbar={false} search={false} csv={false} />
      {payments.length > SHOWN && (
        <p className="home-detail">
          <a href={billsHref}>{t("home.payments_all")}</a>
        </p>
      )}
    </div>
  );
}
