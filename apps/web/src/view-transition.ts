import { flushSync } from "react-dom";
import { motion } from "./design/tokens.ts";

/** Only one thing moves at a time, so one name is enough; a name must be unique on the page while a transition runs. */
const MOVING = "moving";

type Transitions = { startViewTransition?: (update: () => void) => { finished: Promise<unknown> } };

/** True where the browser can animate a change and the reader has not asked for less motion. */
export function transitionsOn(): boolean {
  if (motion.open <= 0 || typeof document === "undefined") return false;
  if (typeof (document as unknown as Transitions).startViewTransition !== "function") return false;
  return !(typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

const name = (el: Element | null | undefined, on: boolean) => {
  if (el instanceof HTMLElement) el.style.setProperty("view-transition-name", on ? MOVING : "");
};

/**
 * Runs a state change as a view transition, so what opens grows from where it was. Without the browser API, or under
 * reduced motion, it is a plain call. `from` is the element that moves into the change, `to` finds the element that
 * stands for it afterwards (a panel that replaces its figure); each holds the name only while the transition runs.
 */
export function withViewTransition(update: () => void, mark?: { from?: Element | null; to?: () => Element | null }): void {
  if (!transitionsOn()) {
    update();
    return;
  }
  const from = mark?.from ?? null;
  let to: Element | null = null;
  name(from, true);
  const run = (document as unknown as { startViewTransition: (update: () => void) => { finished: Promise<unknown> } }).startViewTransition(() => {
    flushSync(update);
    if (mark?.to) {
      name(from, false);
      to = mark.to();
      name(to, true);
    }
  });
  void run.finished.finally(() => {
    name(from, false);
    name(to, false);
  });
}

/** Names an element while a transition the router runs for it is under way (the router gives no hook for its end). */
export function nameWhileMoving(el: Element | null | undefined): void {
  if (!el || !transitionsOn()) return;
  name(el, true);
  setTimeout(() => name(el, false), motion.open * 2);
}
