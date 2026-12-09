/**
 * Decision: whether the server needs the admin's attention now. The version, the last update and check, the helper and
 * the disk as one list, with the actions that belong to them in the head. A colour appears only on a part that is wrong.
 */
import { useState } from "react";
import { clockTime, dateTime } from "../../format.ts";
import { KeyValue, type Fact } from "../table/KeyValue.tsx";
import { Button } from "../ui/Button.tsx";
import { Notice } from "../ui/Notice.tsx";
import { diskItem, resultFact } from "./ops-last.ts";
import { S } from "./ops-strings.ts";
import type { OpsRequestView, OpsState } from "./types.ts";
import { t } from "../../text.ts";

/** An update or a check that ended fine says so in its row; the progress block is for the rest. */
export const settledInStatus = (r: OpsRequestView | undefined): r is OpsRequestView => r !== undefined && r.status === "ok" && (r.action === "update" || r.action === "check-update");

function statusFacts(data: OpsState): Fact[] {
  const { state, helper, last } = data;
  // commits waiting are an offer whatever update_available says: an install that is behind is never called up to date
  const offered = state.update_available === true || (state.behind_commits ?? []).length > 0;
  const facts: Fact[] = [];
  const version = (
    <>
      {/* the build id is for support, so it stays out of sight until asked for */}
      <span title={state.commit ?? data.build}>{data.version}</span>
      {offered ? `, ${S.newVersion(state.latest_version)}` : state.checked_at ? `, ${S.upToDate}` : ""}
    </>
  );
  facts.push([S.version, version]);
  const updated = last["update"] ? resultFact(last["update"]) : null;
  if (updated) facts.push([S.updated, updated.text, updated.bad ? "bad" : undefined]);
  // a restore stays in view after a newer request, and says the newer version no longer runs
  const restored = last["rollback"] ? resultFact(last["rollback"]) : null;
  if (restored) facts.push([S.restored, restored.text, restored.bad ? "bad" : undefined]);
  if (state.checked_at) facts.push([S.lastCheck, dateTime(state.checked_at)]);
  const seen = helper.seenAt ?? "";
  if (helper.status === "ok") facts.push([S.helper, S.helperRowOk(clockTime(seen))]);
  else if (helper.status === "slow") facts.push([S.helper, S.helperRowSlow(dateTime(seen)), "bad"]);
  else facts.push([S.helper, S.helperRowOff, "bad"]);
  // an unknown disk says nothing the admin can act on, so the row is left out
  const disk = diskItem(state.doctor);
  if (disk) facts.push([t("set.status.disk"), disk.level === "ok" ? t("set.status.enough") : disk.level === "warn" ? t("set.status.low") : t("set.status.full"), disk.level === "ok" ? undefined : "bad"]);
  return facts;
}

export function OpsStatus({ data, disabled, needsHelper, onCheck, onRollback }: { data: OpsState; disabled: boolean; needsHelper: boolean; onCheck: () => void; onRollback: () => void }) {
  const [log, setLog] = useState(false);
  const latest = data.requests[0];
  const logOf = settledInStatus(latest) ? latest : null;
  const facts = statusFacts(data);
  // a helper that is off, slow or outdated has its own notice under the head (HelperStatus), so the banner would be a second one
  const helperNotice = data.helper.status !== "ok" || data.helper.outdated;
  const wrong = facts.some((f) => f[2] === "bad") || (data.state.doctor?.items ?? []).some((i) => i.level === "error");
  return (
    <>
      <div className="card-head">
        <h2>{S.title}</h2>
        <div className="form-row settings-flush">
          {needsHelper && (
            <span className="muted small" id="update-needs-helper">
              {S.needsHelper}
            </span>
          )}
          <Button disabled={disabled} onClick={onCheck} aria-describedby={needsHelper ? "update-needs-helper" : undefined}>
            {S.checkUpdates}
          </Button>
          {logOf && (
            <Button aria-expanded={log} onClick={() => setLog(!log)}>
              {log ? S.hideLog : S.showLog}
            </Button>
          )}
          {data.state.can_rollback && (
            <Button disabled={disabled} onClick={onRollback}>
              {S.rollback}
            </Button>
          )}
        </div>
      </div>
      {!helperNotice && <Notice tone={wrong ? "warning" : "good"}>{wrong ? t("set.status.attention") : t("set.status.fine")}</Notice>}
      <KeyValue items={facts} />
      {log && logOf && <pre className="ops-log">{logOf.output || S.noLog}</pre>}
    </>
  );
}
