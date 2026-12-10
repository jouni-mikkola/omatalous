import { S } from "./ops-strings.ts";
import type { OpsState } from "./types.ts";

/**
 * "Install a new version at night", on a Windows install only. Turning it on asks for the password (the page opens
 * the dialog), turning it off does not.
 */
export function AutoUpdateCard({ auto, disabled, onChange }: { auto: NonNullable<OpsState["autoUpdate"]>; disabled: boolean; onChange: (on: boolean) => void }) {
  if (!auto.offered) return null;
  return (
    <div className="card">
      <label>
        <input type="checkbox" checked={auto.on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /> {S.autoUpdate}
      </label>
      <div className="small muted">{S.autoUpdateHelp(auto.hour)}</div>
    </div>
  );
}
