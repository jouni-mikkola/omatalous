import { EmptyStart } from "../components/EmptyStart.tsx";
import { Balances } from "../pages/Balances.tsx";
import { useShell } from "../shell-context.ts";

/** Varat ja velat; a household with no bank has it too, to add a loan of its own, under the same start card as the other pages. */
export function BalancesView() {
  const { meta, scope, anchor, params, noData, loadDemo, reloadMeta } = useShell();
  return (
    <Balances
      meta={meta}
      scope={scope}
      anchor={anchor}
      params={params}
      start={noData ? <EmptyStart onDemo={loadDemo} meta={meta} onReload={reloadMeta} /> : undefined}
    />
  );
}
