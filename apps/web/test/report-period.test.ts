import { describe, expect, it } from "vitest";
import { QUESTIONS, type QuestionId, type ReportId } from "@banking/core";
import { periodRange, PERIOD_FREE_QUESTIONS } from "../src/period.ts";
import { REPORT_PAGES, reportsOfPage } from "../src/pages/reports/registry.ts";

/**
 * Decision: whether a report page draws the period switch. Each page asks for its reports for 3 and 12 months. A page
 * whose figures are the same for both is listed in `PERIOD_FREE_QUESTIONS` (no switch), and a listed page must not
 * change, so the switch shows exactly where it does something. A report is left out only when every section of the page that reads it lists it in `ofToday` (a section that reads it for the period keeps it in).
 */
const TODAY = "2026-10-09";

describe("the period switch of a report page", () => {
  it("is drawn only where a figure of the page changes with the period", async () => {
    const { setupApp } = await import("../../server/test/helpers.ts");
    const app = await setupApp({}, undefined, { now: () => new Date(`${TODAY}T10:00:00Z`) });
    expect((await app.admin.call("POST", "/api/demo")).status).toBe(200);
    expect(REPORT_PAGES.map((p) => p.id)).toEqual([...QUESTIONS]);
    const ask = async (id: QuestionId, period: string) => {
      const page = REPORT_PAGES.find((p) => p.id === id)!;
      const today = new Set(reportsOfPage(page).filter((r) => page.sections.filter((s) => s.reports.includes(r)).every((s) => s.ofToday?.includes(r))));
      // a page that reads no report has nothing of the period to change (an empty list asks the server for every report)
      if (reportsOfPage(page).length === 0) return [];
      const { from, to } = periodRange(period, TODAY, "last-month");
      const res = await app.admin.call("GET", `/api/reports?from=${from}&to=${to}&scope=own&reports=${reportsOfPage(page).join(",")}`);
      expect(res.status).toBe(200);
      return Object.entries(res.body as Record<string, unknown>).filter(([k]) => !today.has(k as ReportId));
    };
    // The annual sheet compares calendar years.
    const yearOnly: QuestionId[] = ["verovuosi"];
    const changing: string[] = [];
    for (const id of QUESTIONS) if (JSON.stringify(await ask(id, "3m")) !== JSON.stringify(await ask(id, "12m"))) changing.push(id);
    expect(QUESTIONS.filter((id) => !PERIOD_FREE_QUESTIONS.includes(id) && !yearOnly.includes(id))).toEqual(changing);
    for (const id of yearOnly) {
      expect(PERIOD_FREE_QUESTIONS, id).not.toContain(id);
      expect(await ask(id, "year")).not.toEqual(await ask(id, "last-year"));
    }
  }, 60_000);
});
