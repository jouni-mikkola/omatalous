/** A change runs as a view transition only where the browser has the API and the reader has not asked for less motion; elsewhere it is a plain call. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { withViewTransition } from "../src/view-transition.ts";

const doc = document as unknown as { startViewTransition?: unknown };

afterEach(() => {
  delete doc.startViewTransition;
  vi.unstubAllGlobals();
});

const reduced = (on: boolean) => vi.stubGlobal("matchMedia", () => ({ matches: on }));

describe("withViewTransition", () => {
  it("makes a plain call when the browser has no view transitions", () => {
    const update = vi.fn();
    withViewTransition(update);
    expect(update).toHaveBeenCalledOnce();
  });

  it("makes a plain call under reduced motion", () => {
    const start = vi.fn();
    doc.startViewTransition = start;
    reduced(true);
    const update = vi.fn();
    withViewTransition(update);
    expect(start).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledOnce();
  });

  it("runs the change inside the transition and holds the name only while it runs", () => {
    reduced(false);
    const row = document.createElement("tr");
    let finish = () => {};
    doc.startViewTransition = (update: () => void) => {
      update();
      return { finished: new Promise<void>((resolve) => (finish = resolve)) };
    };
    const update = vi.fn();
    withViewTransition(update, { from: row });
    expect(update).toHaveBeenCalledOnce();
    expect(row.style.getPropertyValue("view-transition-name")).toBe("moving");
    finish();
    return Promise.resolve().then(() => Promise.resolve()).then(() => expect(row.style.getPropertyValue("view-transition-name")).toBe(""));
  });
});
