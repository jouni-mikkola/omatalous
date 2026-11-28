import { flushSync } from "react-dom";
import { motion } from "./design/tokens.ts";

type Transitions = { startViewTransition?: (update: () => void) => { finished: Promise<unknown> } };

/** True where the browser can animate a change and the reader has not asked for less motion. */
export function transitionsOn(): boolean {
  if (motion.open <= 0 || typeof document === "undefined") return false;
  if (typeof (document as unknown as Transitions).startViewTransition !== "function") return false;
  return !(typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}

/** Only one thing moves at a time, so one name is enough (motion.css gives `[data-moving]` its view-transition-name); a name must be unique on the page while a transition runs. */
const name = (el: Element | null | undefined, on: boolean) => el?.toggleAttribute("data-moving", on);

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

const named = new Set<Element>();

/** Names an element while a transition the router runs for it is under way; `clearMoving` (the router's onResolved) takes the name off. */
export function nameWhileMoving(el: Element | null | undefined): void {
  if (!el || !transitionsOn()) return;
  clearMoving();
  name(el, true);
  named.add(el);
}

/** Takes the name off what `nameWhileMoving` named, once the running transition has finished (at once when none runs). */
export function clearMoving(): void {
  const active = (document as unknown as { activeViewTransition?: { finished: Promise<unknown> } }).activeViewTransition;
  const els = [...named];
  named.clear();
  const off = () => els.forEach((el) => name(el, false));
  if (active) void active.finished.finally(off);
  else off();
}
