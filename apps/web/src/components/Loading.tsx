import { useEffect, useRef, useState } from "react";
import { t } from "../text.ts";
import { Empty } from "./ui/Empty.tsx";

/** How soon after one loader left the next one counts as the same wait (the sign-in state, the shell and the page follow each other on a slow start). */
const SAME_WAIT_MS = 150;
/** When a loader that had shown its frame last left the page; null while none has. */
let frameLeftAt: number | null = null;

/**
 * Placeholder while a page's data is on its way. Silent for the first moment so a fast
 * answer does not flash, a hint when the wait gets long. The frames are the page's own panels at their final size,
 * with grey bars where the name, the figures and the rows will stand, so nothing moves when the answer lands (VD0).
 * `shape` "overview" adds the key figures strip above them and puts the chart first, as Yhteenveto has it.
 * A loader that follows another at once starts with its frame on show, so a slow start does not blink the frame out between
 * its steps. The frame says nothing in words until the wait is long; a screen reader hears the wait from the first frame.
 */
export function Loading({ shape }: { shape?: "overview" } = {}) {
  const [stage, setStage] = useState(() => (frameLeftAt !== null && performance.now() - frameLeftAt < SAME_WAIT_MS ? 1 : 0));
  const shown = useRef(stage > 0);
  useEffect(() => {
    const show = () => {
      shown.current = true;
      setStage((now) => Math.max(now, 1));
    };
    const a = window.setTimeout(show, 250);
    const b = window.setTimeout(() => setStage(2), 6000);
    return () => {
      window.clearTimeout(a);
      window.clearTimeout(b);
      frameLeftAt = shown.current ? performance.now() : null;
    };
  }, []);
  const plotCard = (
    <div className="card skeleton skeleton-tall" aria-hidden="true">
      <span className="sk-bar sk-head" />
      <span className="sk-bar sk-plot" />
    </div>
  );
  return (
    <div className={stage ? "stack" : "stack stack-hidden"} role="status" aria-live="polite">
      {shape === "overview" && (
        <div className="key-figures sk-strip" aria-hidden="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="kf">
              <span className="sk-bar sk-label" />
              <span className="sk-bar sk-fig" />
              <span className="sk-bar sk-sub" />
            </div>
          ))}
        </div>
      )}
      {/* Yhteenveto opens on its chart of twelve months, then the panels of rows */}
      {shape === "overview" && plotCard}
      <div className="card skeleton" aria-hidden="true">
        <span className="sk-bar sk-head" />
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="sk-row">
            <span className="sk-bar sk-name" />
            <span className="sk-bar sk-num" />
          </span>
        ))}
      </div>
      {shape !== "overview" && plotCard}
      {stage === 2 ? <Empty>{t("load.slow")}</Empty> : <span className="sr-only">{t("load.loading")}</span>}
    </div>
  );
}
