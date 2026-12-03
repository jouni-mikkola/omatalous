import { S } from "./ops-strings.ts";
import type { OpsSnapshot } from "./types.ts";
import { Button } from "../ui/Button.tsx";
/** What the status block leaves out: the install's mode, address and update channel. Shown in the fold of technical details. */
export function VersionFacts({ state }: { state: OpsSnapshot }) {
  const mode = [state.mode, state.address].filter(Boolean).join(" · ");
  if (!mode && !state.channel) return null;
  return (
    <div className="card">
      {mode && <div className="card-sub">{mode}</div>}
      {state.channel && <div className="card-sub">{S.channel(state.channel)}</div>}
    </div>
  );
}

/** The offer of a new version: what changes and the button. Nothing is drawn while there is nothing to offer. */
export function UpdateOffer({ state, disabled, onUpdate }: { state: OpsSnapshot; disabled: boolean; onUpdate: () => void }) {
  const behind = state.behind_commits ?? [];
  // commits waiting are an offer whatever update_available says: the page never calls an install up to date that is behind
  if (state.update_available !== true && behind.length === 0) return null;
  return (
    <div className="card">
      <p>
        <strong>{S.updateAvailable(state.latest_version)}</strong>
      </p>
      {behind.length > 0 && (
        <>
          <div className="field-label">{S.changes}</div>
          <ul className="ops-commits">
            {behind.map((c) => (
              <li key={c.hash}>
                <code>{c.hash}</code> {c.subject}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="form-row">
        <Button variant="primary" disabled={disabled} onClick={onUpdate}>
          {S.update}
        </Button>
      </div>
    </div>
  );
}
