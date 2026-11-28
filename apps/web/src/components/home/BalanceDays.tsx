// Decision: on which day before the payday the money is tightest, and which bill takes it there
import type { Trial } from "@banking/core";
import { BalanceSteps, type KnownLowPoint, type PastPeriods, stepName } from "../../charts/forms/BalanceSteps.tsx";
import { dateRange, dayMonth } from "../../format.ts";
import { t } from "../../text.ts";
import { ChartWithTable } from "../table/selection.tsx";
import { type Column, Table } from "../table/Table.tsx";
import { TrialLevers } from "./TrialLevers.tsx";
import { type Levers, realSteps, shownBill, type TrialChoice } from "./trial.ts";

/** The levers of the trial and what the household has chosen: while `trial` is a walk the picture draws it and the table of the real walk is left out. */
interface TrialProps {
  levers: Levers;
  choice: TrialChoice;
  onChoice: (choice: TrialChoice) => void;
  trial: Trial | null;
  said: string;
}

interface DayRow {
  key: string;
  date: string;
  name: string;
  cents: number;
  afterCents: number;
}

/** The rows of the table in the order of the walk: the card debt, then for each step day its spending rows and its payments and pays. Core gives each its sum and the balance after it. */
function rowsOf(low: KnownLowPoint): DayRow[] {
  const rows: DayRow[] = [];
  if (low.cardDebtCents > 0 && low.steps.length > 0) rows.push({ key: "debt", date: low.line[0]!.date, name: t("home.ledger_cards"), cents: -low.cardDebtCents, afterCents: low.startCents });
  const dates = [...new Set(low.steps.map((s) => s.date))];
  for (const date of dates) {
    for (const [i, p] of low.spending.filter((p) => p.date === date).entries()) {
      const name = p.kind === "everyday" ? t("home.days_spent", { range: dateRange(p.since, p.until) }) : t("home.days_cards");
      rows.push({ key: `${date}:spent:${i}`, date: p.since, name, cents: p.cents, afterCents: p.afterCents });
    }
    for (const [i, s] of low.steps.entries()) if (s.date === date) rows.push({ key: `${date}:${i}`, date, name: stepName(s), cents: s.cents, afterCents: s.rowAfterCents });
  }
  return rows;
}

/**
 * Saldo päivä päivältä: the walk of core's `lowPoint` from today to the payday as a picture (BalanceSteps, each payment a dot with its name and sum), with its payments and pays folded
 * under it as a table, and the spending core takes off between them as rows of their own, so the balance of each row,
 * also each of several payments of one day, is the one before it plus its sum. It stands under the sum left on the payday on a wide screen and under the month's
 * figures on a phone (home.css). The household's past pay periods lie behind the line (`past`). Only while the lowest balance is known and the walk has a day to go.
 */
export function BalanceDays({ low, payday, past, tryOut }: { low: KnownLowPoint; payday: string | null; past: PastPeriods | null; tryOut?: TrialProps | null }) {
  const trial = tryOut?.trial ?? null;
  const picked = tryOut ? shownBill(tryOut.levers, tryOut.choice) : null;
  // a pick replaces the move: the bill comes back to its own day until a day is chosen for it
  const pick = tryOut
    ? {
        marks: realSteps(low.steps, trial?.steps ?? low.steps, tryOut.choice, tryOut.levers),
        picked: picked?.step ?? null,
        onPick: (step: number) => {
          if (step !== tryOut.choice.bill) tryOut.onChoice({ ...tryOut.choice, bill: step, to: null });
        },
      }
    : undefined;
  const rows = trial ? [] : rowsOf(low);
  const columns: Column<DayRow>[] = [
    { key: "day", label: t("home.days_col_day"), kind: "text", rowHead: true, cell: (r) => dayMonth(r.date) },
    { key: "payee", label: t("home.col_payee"), kind: "text", cell: (r) => r.name },
    { key: "sum", label: t("home.col_sum"), kind: "money", precision: "cents", cents: (r) => r.cents },
    { key: "after", label: t("home.days_balance"), kind: "money", main: true, precision: "cents", cents: (r) => r.afterCents },
  ];
  return (
    <section className="card home-days" aria-labelledby="home-days-h">
      <h2 id="home-days-h">{t("home.days_title")}</h2>
      <ChartWithTable
        title={t("home.days_table")}
        rows={rows.length}
        chart={
          <>
            <BalanceSteps low={trial ? { ...low, ...trial } : low} payday={payday} past={past} trial={trial !== null} pick={pick} />
            {tryOut && <TrialLevers {...tryOut} />}
          </>
        }
        table={rows.length > 0 ? <Table<DayRow> caption={t("home.days_title")} rows={rows} rowKey={(r) => r.key} columns={columns} toolbar={false} search={false} csv={false} /> : undefined}
      />
    </section>
  );
}
