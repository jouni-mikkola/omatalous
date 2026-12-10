import { FirstRun } from "../pages/FirstRun.tsx";
import { Setup } from "../pages/Setup.tsx";
import { useShell } from "../shell-context.ts";

/** Aloitus; with no account there is nothing to ask, and the page says how to start. */
export function SetupView() {
  const { meta, noData, loadDemo, reloadMeta } = useShell();
  return noData ? <FirstRun view="overview" onDemo={loadDemo} meta={meta} onReload={reloadMeta} /> : <Setup meta={meta} onChange={reloadMeta} />;
}
