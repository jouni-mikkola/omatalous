import "../../styles/ops.css";
import { useEffect, useMemo, useState } from "react";
import { dateTime } from "../../format.ts";
import { clockGap, elapsed, queuedSentence, startTicker, stepTime, waitedMs } from "./ops-elapsed.ts";
import { S } from "./ops-strings.ts";
import type { OpsRequestView } from "./types.ts";
import { Button } from "../ui/Button.tsx";
import { Notice } from "../ui/Notice.tsx";
const RESULT: Record<string, string> = { ok: S.ok, failed: S.failed, expired: S.expired, cancelled: S.cancelled };

/**
 * The newest request: waiting, running (the app may restart meanwhile) or its result with the steps and the
 * log. Everything from the host is shown as text. The times the server wrote (the request's, the helper's) are measured
 * against the server's own clock: `serverNow` is its time when it answered, so a browser clock that is off shows no false wait.
 */
export function OpsProgress({ request, down, downSince, helperSeenAt, helperWakes = false, windows = false, serverNow = null, onCancel }: { request: OpsRequestView; down: boolean; downSince: number | null; helperSeenAt: number | null; helperWakes?: boolean; windows?: boolean; serverNow?: string | null; onCancel: (id: string) => void }) {
  // the logs action exists to show its log, so that one opens by itself
  const [log, setLog] = useState(request.action === "logs");
  useEffect(() => setLog(request.action === "logs"), [request.id, request.action]);
  const live = request.status === "queued" || request.status === "running";
  // the clock ticks only while the request is live
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    setNow(Date.now());
    return startTicker(() => setNow(Date.now()));
  }, [live]);
  // the gap between the server's clock and this browser's, taken when the answer came
  const receivedAt = useMemo(() => Date.now(), [serverNow]);
  const serverTime = now + clockGap(serverNow, receivedAt);
  const waited = waitedMs(request.requestedAt, serverNow, receivedAt, now);
  // the page's own timestamp of losing the app is on the browser's clock
  const downMs = downSince ? now - downSince : 0;
  // measured from when the helper took the request; a row recorded after an update made by hand has no start and no duration
  const took = request.finishedAt && request.startedAt ? Date.parse(request.finishedAt) - Date.parse(request.startedAt) : null;
  const tone = request.status === "ok" ? "good" : live ? "info" : "warning";
  return (
    <Notice tone={tone} role="status">
      <strong>{request.label.charAt(0).toUpperCase() + request.label.slice(1)}</strong>
      <span className="muted small"> {dateTime(request.requestedAt)}{request.by ? `, ${request.by}` : ""}</span>
      {live && (
        <p className="ops-line">
          {down ? `${S.restarting} ${S.waited(elapsed(downMs))}` : request.status === "queued" ? `${queuedSentence(helperSeenAt, serverTime, helperWakes)} ${S.waited(elapsed(waited))}` : S.runningFor(elapsed(waited))}
          {down && downMs > 180_000 && <span> {S.restartingLong(windows)}</span>}
        </p>
      )}
      {!live && (
        <p className="ops-line">
          <span className={`badge flush ${request.status === "ok" ? "good" : "warn"}`}>{RESULT[request.status]}</span> {request.summary}{took !== null && !Number.isNaN(took) && ` ${S.took(elapsed(took))}`}
        </p>
      )}
      {request.steps.length > 0 && (
        <ol className="ops-steps">
          {request.steps.map((s, i) => {
            const ms = stepTime(request, i, serverTime);
            return (
              <li key={`${s.n}-${s.text}`}><span className="muted">{S.stepNo(s.n, s.m)}</span> <span>{s.text}</span>{ms !== null && <span className="muted"> {elapsed(ms)}</span>}</li>
            );
          })}
        </ol>
      )}
      <div className="form-row">
        {request.status === "queued" && (
          <Button onClick={() => onCancel(request.id)}>
            {S.cancelRequest}
          </Button>
        )}
        {!live && (
          <Button aria-expanded={log} onClick={() => setLog(!log)}>
            {log ? S.hideLog : S.showLog}
          </Button>
        )}
      </div>
      {log && !live && <pre className="ops-log">{request.output || S.noLog}</pre>}
    </Notice>
  );
}
