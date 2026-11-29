// Decision: where the household's money stands below the payday card: its direction, its month so far and what it has and owes
import type { DashboardData } from "../../types.ts";
import { Direction } from "./Direction.tsx";
import { HoldingsRow } from "./HoldingsRow.tsx";
import { MonthSoFar } from "./MonthSoFar.tsx";

/** The three sections under the payday card, read from the dashboard answer as it is. */
export function Economy({ data, today }: { data: DashboardData; today: string }) {
  return (
    <>
      <Direction data={data} today={today} />
      <MonthSoFar data={data} today={today} />
      <HoldingsRow holdings={data.holdings} />
    </>
  );
}
