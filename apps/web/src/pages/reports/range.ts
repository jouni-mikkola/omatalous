import { periodFor, periodRange } from "../../period.ts";
import type { Meta } from "../../types.ts";
import { REPORT_PAGES } from "./registry.ts";
import { TAX_YEAR_ID } from "./sections/ids.ts";
import type { ReportRange } from "./types.ts";

/** Resolve an old section link before choosing the range, even if the answer later hides its question. */
export function requestedQuestion(asked: string | null, anchor: string | undefined): string | null {
  const page = anchor && REPORT_PAGES.find((p) => p.sections.some((s) => s.id === anchor));
  return page ? page.id : asked;
}

/** A file ending years ago keeps its two years. A running year covers the days through today. */
export function annualRange(open: URLSearchParams, anchor: string | undefined, meta: Pick<Meta, "today" | "anchor">): ReportRange | null {
  if (requestedQuestion(open.get("q"), anchor) !== TAX_YEAR_ID) return null;
  const end = meta.anchor.slice(0, 4) + "-12-31";
  return periodRange(periodFor("reports", open.get("period"), "month", TAX_YEAR_ID), end < meta.today ? end : meta.today);
}
