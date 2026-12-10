/** Asetukset > Palvelin (admin): the same settings as the first-run wizard. */
import { useState } from "react";
import { useApi } from "../../hooks.ts";
import { SETTINGS_ANCHOR } from "../../routes.ts";
import type { InstanceState } from "../../types.ts";
import { GeneralForm } from "./InstanceForms.tsx";
import { useReportLoaded } from "./use-settings-page.ts";
import { Notice } from "../../components/ui/Notice.tsx";
import { rich, t } from "../../text.ts";
export function ServerSettings({ onChange, onLoaded }: { onChange: () => void; onLoaded?: (failed?: boolean) => void }) {
  const loaded = useApi<InstanceState>("/api/admin/instance");
  const [state, setState] = useState<InstanceState | null>(null);
  const current = state ?? loaded.data;

  // the page scrolls to this card (#/settings/server#palvelin) and to the cards below it only after this one has its height
  useReportLoaded(current !== null || loaded.error !== null, onLoaded, loaded.error !== null);

  const update = (next: InstanceState) => {
    setState(next);
    onChange();
  };

  return (
    <div className="card" id={SETTINGS_ANCHOR.server}>
      <div className="card-head">
        <div>
          <h2>{t("set.sv.server")}</h2>
        </div>
      </div>
      {loaded.error && <Notice tone="warning">{loaded.error}</Notice>}
      {current && <GeneralForm state={current} submitLabel={t("set.sv.save")} onSaved={update} />}
      {current && (
        <p className="muted small">
          {current.otherNames?.length ? `${t("set.sv.other_names", { names: current.otherNames.join(", ") })} ` : null}
          {rich(current.windows ? "set.sv.add_name_windows" : "set.sv.add_name")}
        </p>
      )}
    </div>
  );
}
