import type { ReconcileState } from "../../../types.ts";
import { reconcileTitle } from "./holding-rows.ts";

/** The small mark before a balance (its glyph is drawn by the stylesheet): ✓ when the bank's balances are the sum of the rows, ! when they differ; nothing where it cannot be told. */
export function Tick({ state }: { state: ReconcileState | undefined }) {
  const title = state ? reconcileTitle(state) : null;
  if (!title) return null;
  return <span className={`holding-tick holding-tick-${state}`} role="img" aria-label={title} title={title} />;
}
