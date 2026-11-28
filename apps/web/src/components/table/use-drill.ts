import { useState } from "react";
import { usePageAddress } from "../../page-address.ts";
import { DRILL_PARAM, readTableState, tableId, writeTableState } from "../../table-state.ts";
import { nameWhileMoving, transitionsOn, withViewTransition } from "../../view-transition.ts";

/**
 * The row a table has open, when the table itself holds it (a page that holds it passes `open`). In the address it
 * comes back with a reload and goes with a link; without an address it is state of the table. `row` is the table row
 * that opens or closes, which the view transition moves.
 */
export function useOpenRow(caption: string): [string | null, (key: string | null, row?: Element | null) => void] {
  const [own, setOwn] = useState<string | null>(null);
  const address = usePageAddress();
  if (!address) return [own, (key, row) => withViewTransition(() => setOwn(key), { from: row })];
  const table = tableId(caption);
  return [
    readTableState(address.search[DRILL_PARAM]).get(table) ?? null,
    (key, row) => {
      nameWhileMoving(row);
      address.change({ [DRILL_PARAM]: writeTableState(address.search[DRILL_PARAM], table, key) }, { viewTransition: transitionsOn() });
    },
  ];
}
