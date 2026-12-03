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
  const { shown, partLoaded } = useCardsShown({ expected: 1 });
  useCardScroll(anchor, `${params.toString()}#${anchor}`, shown);
  const ops = useOpsState();
  return (
    <CardStack shown={shown}>
      <Maintenance ops={ops} form={<ServerSettings onChange={onChange} onLoaded={partLoaded} />} />
      {!addOnTargetOffered("admin") && <AddOn />}
    </CardStack>
  );
}
