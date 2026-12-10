/**
 * Asetukset > Lisäosa, offered while an add-on module is loaded (routes.ts `ADD_ON_TARGET`): the module's own cards
 * (extensions.ts `settingsCard`) and, for an admin, the add-on's code, version and state, so that whatever the module
 * asks of the household and what keeps it running are found under one name.
 */
import { ExtensionBoundary } from "../../components/ExtensionBoundary.tsx";
import { WEB_EXTENSIONS } from "../../extensions.ts";
import { AddOn } from "./AddOn.tsx";
import { CardStack } from "./CardStack.tsx";
import type { SettingsPageProps } from "./SettingsPage.ts";
import { useCardScroll, useCardsShown } from "./use-settings-page.ts";

export function AddOnPage({ meta, params, anchor }: SettingsPageProps) {
  // a module's card reads its own data and keeps its own placeholder; the add-on's own card reports in, so it is drawn with its lines and not before them
  const admin = meta.user.role === "admin";
  const { shown, partLoaded } = useCardsShown({ expected: admin ? 1 : 0 });
  useCardScroll(anchor, `${params.toString()}#${anchor}`, shown);
  return (
    <CardStack shown={shown}>
      {WEB_EXTENSIONS.map(
        (e) =>
          e.settingsCard && (
            <ExtensionBoundary key={e.id}>
              <e.settingsCard />
            </ExtensionBoundary>
          ),
      )}
      {admin && <AddOn onLoaded={partLoaded} />}
    </CardStack>
  );
}
