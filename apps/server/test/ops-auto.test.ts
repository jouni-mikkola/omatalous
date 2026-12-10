/**
 * "Install a new version at night" (services/ops-auto.ts): off by default, turned on with the password on a Windows
 * install only, and then the hourly tick asks for the update once in the night, through the queue of the page.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { runCli } from "../src/cli.ts";
import { autoUpdateTick } from "../src/services/ops-auto.ts";
import { APP_VERSION } from "../src/version.ts";
import { setupApp } from "./helpers.ts";

type Services = Awaited<ReturnType<typeof setupApp>>["s"];
const PASSWORD = "aino-salasana-123";
const NEWER = "99.0.0";

/** The helper's side: one `ops` command with its JSON on stdin, the JSON it prints. */
async function helper(s: Services, version: string, command: string, payload: unknown = {}) {
  const lines: string[] = [];
  const spy = vi.spyOn(console, "log").mockImplementation((m: string) => void lines.push(m));
  try {
    expect(await runCli(s, ["ops", command, "--helper", version], { readStdin: async () => JSON.stringify(payload) })).toBe(0);
  } finally {
    spy.mockRestore();
  }
  return JSON.parse(lines[0]!);
}
const WINDOWS = "6-windows";
const offer = { version: APP_VERSION, channel: "release", update_available: true, latest_version: NEWER, can_rollback: false };

afterEach(() => vi.restoreAllMocks());

async function world(helperVersion = WINDOWS, state: Record<string, unknown> = offer) {
  const app = await setupApp();
  await helper(app.s, helperVersion, "state", state);
  const auto = async () => (await app.admin.call("GET", "/api/ops/state")).body.autoUpdate as { offered: boolean; on: boolean; hour: number };
  const queued = async () => ((await app.admin.call("GET", "/api/ops/state")).body.requests as { action: string; status: string; by: string }[]).filter((r) => r.action === "update");
  const turnOn = () => app.admin.call("POST", "/api/ops/auto-update", { on: true, password: PASSWORD });
  return { ...app, auto, queued, turnOn };
}

describe("install a new version at night", () => {
  it("is off until an admin turns it on with the password, and nothing is asked for while it is off", async () => {
    const { s, admin, auto, queued, turnOn, member } = await world();
    expect(await auto()).toEqual({ offered: true, on: false, hour: 3 });
    expect(await autoUpdateTick(s, 3, "2026-10-10")).toBe(false);
    expect(await queued()).toEqual([]);

    expect((await admin.call("POST", "/api/ops/auto-update", { on: true })).status).toBe(403);
    expect((await admin.call("POST", "/api/ops/auto-update", { on: true, password: "väärä" })).status).toBe(403);
    expect((await admin.call("POST", "/api/ops/auto-update", { on: "yes", password: PASSWORD })).status).toBe(400);
    expect((await admin.call("POST", "/api/ops/auto-update", { on: true, password: PASSWORD, hour: 5 })).status).toBe(400);
    expect((await (await member("matti")).call("POST", "/api/ops/auto-update", { on: true, password: "matti-uusi-salasana" })).status).toBe(403);
    expect((await auto()).on).toBe(false);

    expect((await turnOn()).body).toEqual({ on: true });
    expect((await auto()).on).toBe(true);
    expect((await admin.call("POST", "/api/ops/auto-update", { on: false })).body).toEqual({ on: false });
    expect((await auto()).on).toBe(false);
    const events = ((await admin.call("GET", "/api/ops/audit")).body.events as { action: string; outcome: string }[]).filter((e) => e.action === "Yöasennus").map((e) => e.outcome);
    expect(events).toEqual(["pois", "käytössä", "kielletty, salasana", "kielletty, salasana"]);
  });

  it("is not offered and cannot be turned on where the helper is not the Windows one", async () => {
    const { admin, s, auto, turnOn } = await world("6");
    expect(await auto()).toEqual({ offered: false, on: false, hour: 3 });
    expect((await turnOn()).status).toBe(409);
    expect(await autoUpdateTick(s, 3, "2026-10-10")).toBe(false);
    // turning it off is always allowed
    expect((await admin.call("POST", "/api/ops/auto-update", { on: false })).status).toBe(200);
  });

  it("asks for the update once in the night, in the name of the admin who turned it on, and the helper gets it as any request", async () => {
    const { s, queued, turnOn, admin } = await world();
    await turnOn();
    for (const hour of [0, 2, 5, 12, 23]) expect(await autoUpdateTick(s, hour, "2026-10-10")).toBe(false);
    expect(await autoUpdateTick(s, 3, "2026-10-10")).toBe(true);
    expect(await queued()).toMatchObject([{ action: "update", status: "queued", by: "aino" }]);
    // the same night's next hour, and a second tick of the same hour, ask for nothing more
    expect(await autoUpdateTick(s, 3, "2026-10-10")).toBe(false);
    expect(await autoUpdateTick(s, 4, "2026-10-10")).toBe(false);
    expect(await queued()).toHaveLength(1);

    const polled = (await helper(s, WINDOWS, "poll")).request as { id: string; action: string };
    expect(polled.action).toBe("update");
    const events = ((await admin.call("GET", "/api/ops/audit")).body.events as { action: string; outcome: string }[]).map((e) => `${e.action}: ${e.outcome}`);
    expect(events).toContain(`Yöasennus: päivitys versioon ${NEWER} alkoi itsestään`);
    expect(events.filter((line) => line.endsWith(": jonossa"))).toHaveLength(1);
  });

  it("asks for nothing when no newer version is known, when the helper is silent, or when another change is under way", async () => {
    const quiet = await world(WINDOWS, { ...offer, update_available: false, latest_version: APP_VERSION });
    await quiet.turnOn();
    expect(await autoUpdateTick(quiet.s, 3, "2026-10-10")).toBe(false);
    // the release is found at half past three: four o'clock installs it
    await helper(quiet.s, WINDOWS, "state", offer);
    expect(await autoUpdateTick(quiet.s, 4, "2026-10-10")).toBe(true);

    const busy = await world();
    await busy.turnOn();
    expect((await busy.admin.call("POST", "/api/ops/request", { action: "restart" })).status).toBe(200);
    expect(await autoUpdateTick(busy.s, 3, "2026-10-10")).toBe(false);
    expect(await busy.queued()).toEqual([]);
    // the restart ends: the next night hour asks
    const restart = (await helper(busy.s, WINDOWS, "poll")).request as { id: string };
    await helper(busy.s, WINDOWS, "report", { id: restart.id, status: "ok", exit_code: 0, summary: "Sovellus käynnistyi uudelleen.", output: "" });
    vi.spyOn(busy.s, "now").mockReturnValue(new Date(busy.s.now().getTime() + 3600_000));
    expect(await autoUpdateTick(busy.s, 4, "2026-10-10")).toBe(true);

    const silent = await world();
    await silent.turnOn();
    vi.spyOn(silent.s, "now").mockReturnValue(new Date(silent.s.now().getTime() + 2 * 24 * 3600_000));
    expect(await autoUpdateTick(silent.s, 3, "2026-10-12")).toBe(false);
  });

  it("leaves a version that did not install in three nights to the admin, and starts again with the next version", async () => {
    const { s, turnOn, queued } = await world();
    await turnOn();
    let now = s.now().getTime();
    const night = async (day: number) => {
      now += 24 * 3600_000;
      vi.spyOn(s, "now").mockReturnValue(new Date(now));
      // the helper is there, and the version is still on offer
      await helper(s, WINDOWS, "state", offer);
      const asked = await autoUpdateTick(s, 3, `2026-10-${day}`);
      if (asked) {
        const request = (await helper(s, WINDOWS, "poll")).request as { id: string };
        await helper(s, WINDOWS, "report", { id: request.id, status: "failed", exit_code: 1, summary: "Päivitetty sovellus ei vastaa. Edellinen versio palautettiin.", output: "", state: offer });
      }
      return asked;
    };
    expect([await night(11), await night(12), await night(13), await night(14), await night(15)]).toEqual([true, true, true, false, false]);
    expect(await queued()).toHaveLength(3);
    now += 24 * 3600_000;
    vi.spyOn(s, "now").mockReturnValue(new Date(now));
    await helper(s, WINDOWS, "state", { ...offer, latest_version: "99.0.1" });
    expect(await autoUpdateTick(s, 3, "2026-10-16")).toBe(true);
  });

  it("goes off with the admin who turned it on", async () => {
    const { s, admin, adminId, turnOn, auto, queued } = await world();
    await turnOn();
    await s.db.run("UPDATE users SET role = 'member' WHERE id = ?", [adminId]);
    expect(await autoUpdateTick(s, 3, "2026-10-10")).toBe(false);
    await s.db.run("UPDATE users SET role = 'admin' WHERE id = ?", [adminId]);
    expect((await auto()).on).toBe(false);
    expect(await queued()).toEqual([]);
    expect(await autoUpdateTick(s, 4, "2026-10-10")).toBe(false);
    expect((await admin.call("GET", "/api/ops/audit")).body.events.map((e: { outcome: string }) => e.outcome)).toContain("pois (käyttöön ottanut ylläpitäjä on poistunut)");
  });
});
