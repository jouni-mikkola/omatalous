import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { OpsState } from "../src/components/ops/types.ts";
import { ServerStatusLine } from "../src/pages/settings/ServerStatusLine.tsx";

const ops = (items: { title: string; level: "ok" | "warn" | "error" }[]) =>
  ({ state: { doctor: { at: "2026-01-01T00:00:00Z", items: items.map((i, n) => ({ id: `i${n}`, detail: "", hint: "", ...i })) } } }) as unknown as OpsState;

describe("the server status line", () => {
  it("shows the disk when the check knows it", () => {
    const html = renderToStaticMarkup(createElement(ServerStatusLine, { ops: ops([{ title: "Levy (data)", level: "ok" }]) }));
    expect(html).toContain("Levy");
    expect(html).toContain("riittää");
  });

  it("draws nothing when the disk is unknown", () => {
    expect(renderToStaticMarkup(createElement(ServerStatusLine, { ops: ops([]) }))).toBe("");
  });
});
