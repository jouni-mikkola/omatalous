/**
 * Asetukset > Palvelin ja ylläpito (admin): the status block, the server form, the maintenance and, while no add-on module is loaded, the add-on's code. A loaded module brings Asetukset > Lisäosa, and the code card is there.
 */
import { addOnTargetOffered } from "../../routes.ts";
import { AddOn } from "./AddOn.tsx";
import { CardStack } from "./CardStack.tsx";
import { Maintenance, useOpsState } from "./Maintenance.tsx";
import { ServerSettings } from "./Server.tsx";
import type { SettingsPageProps } from "./SettingsPage.ts";
import { useCardScroll, useCardsShown } from "./use-settings-page.ts";

export function ServerPage({ params, anchor, onChange }: SettingsPageProps) {
  const ops = useOpsState();
  // the status block is read before the cards are drawn: its lines would push the Palvelin card down when they came
  const { shown, partLoaded } = useCardsShown({ expected: 1, ready: ops.data !== undefined || !!ops.error });
  useCardScroll(anchor, `${params.toString()}#${anchor}`, shown);
  return (
    <CardStack shown={shown}>
      <Maintenance ops={ops} form={<ServerSettings onChange={onChange} onLoaded={partLoaded} />} />
      {!addOnTargetOffered("admin") && <AddOn />}
    </CardStack>
  );
}
