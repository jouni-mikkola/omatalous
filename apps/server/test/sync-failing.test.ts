/**
 * Two failed fetches in a row put `lastRuns` in `GET /api/meta` and an item in Tarkistettavat; an add-on module's
 * `attention` lines are in `meta.attention` under its id. Made up here.
 */
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EXTENSIONS } from "../src/extensions.ts";
import { setupApp } from "./helpers.ts";

afterEach(() => {
  EXTENSIONS.splice(0);
  vi.restoreAllMocks();
});

describe("a failing fetch", () => {
  it("shows in meta and Tarkistettavat after two failed runs, and goes when a run does not fail", async () => {
    const { admin, s, adminId } = await setupApp();
    const repo = s.finance(adminId);
    const run = async (status: "ok" | "failed") => repo.finishSyncRun(await repo.startSyncRun("manual"), { status, fetched: 0, inserted: 0, message: null });
    const kinds = async () => ((await admin.call("GET", "/api/review")).body.items as { kind: string }[]).map((i) => i.kind);

    await run("failed");
    expect(await kinds()).not.toContain("sync_failing");
    await run("failed");
    expect((await admin.call("GET", "/api/meta")).body.lastRuns.map((r: { status: string }) => r.status)).toEqual(["failed", "failed"]);
    expect(await kinds()).toContain("sync_failing");

    await run("ok");
    expect(await kinds()).not.toContain("sync_failing");
  });
});

describe("an add-on module's attention lines", () => {
  it("are in meta under the module's id, and a failing module or a link outside the app adds none", async () => {
    const { admin } = await setupApp();
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    EXTENSIONS.push(
      {
        id: "broken",
        routes: () => new Hono(),
        attention: async () => {
          throw new Error("boom");
        },
      },
      {
        id: "example",
        routes: () => new Hono(),
        attention: async () => [
          { id: "login", text: "Kirjaudu uudelleen.", href: "#/settings" },
          { id: "away", text: "Ulos.", href: "https://example.com" as `#/${string}` },
        ],
      },
    );
    expect((await admin.call("GET", "/api/meta")).body.attention).toEqual([{ id: "example:login", text: "Kirjaudu uudelleen.", href: "#/settings" }]);
    expect(error).toHaveBeenCalledWith("attention of broken failed:", "Error");
  });
});
