import { EmptyStart } from "../components/EmptyStart.tsx";
import { More } from "../pages/reports/More.tsx";
import { YearStory } from "../pages/reports/YearStory.tsx";
import { useShell } from "../shell-context.ts";

/** Raportit, or the year's cards (`?story=1`); with no account there is nothing to report on, and the start card opens Pankit ja tilit. */
export function ReportsView() {
  const { meta, range, scope, params, anchor, noData, loadDemo, reloadMeta, setReportQuestion } = useShell();
  if (noData) return <EmptyStart onDemo={loadDemo} meta={meta} onReload={reloadMeta} />;
  if (params.get("story") === "1") return <YearStory meta={meta} scope={scope} />;
  return <More meta={meta} range={range} scope={scope} params={params} anchor={anchor} onQuestion={setReportQuestion} />;
}
