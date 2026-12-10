import { monthLong } from "../../format.ts";
import { t, tn } from "../../text.ts";
import type { ReportsData } from "../../types.ts";

type Window = ReportsData["spendingMonths"]["window"];

/**
 * The months the spending figures of Raportit count and the ones the period leaves out, said once: "11 päättynyttä
 * kuukautta, ei mukana syyskuu 2026 (tapahtumia puuttuu)". The month that has not ended is named too; its figure so far
 * stands beside the others (`window.runningCents`). Null in a window with no complete month: every row counts there.
 */
export function windowNote(w: Window | undefined): string | null {
  if (!w || w.fallback) return null;
  const counted = tn(w.months.length, "rpt.mf_base_one", "rpt.mf_base_many");
  if (w.left.length === 0) return counted;
  const left = w.left.map((m) => t(m.running ? "rpt.mf_left_running" : "rpt.mf_left_missing", { month: monthLong(m.month) })).join(", ");
  return t("rpt.mf_base_left", { base: counted, months: left });
}
