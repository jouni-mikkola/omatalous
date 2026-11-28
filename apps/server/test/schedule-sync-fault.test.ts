import { generateKeyPairSync, randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { writeFetchProblems } from "../src/connectors/fetch-problems.ts";
import { LINK_STATE_PREFIX } from "../src/connectors/link-state.ts";
import { accountsDueOutsideSyncHour } from "../src/services/catch-up.ts";
import { hourlyTick } from "../src/services/schedule.ts";
import { accountKey } from "../src/db/household-repo.ts";
import { mockBank } from "./mock-bank.ts";
import { NOW, setupApp, waitFor } from "./helpers.ts";

afterEach(() => vi.restoreAllMocks());

const usersDueOutsideSyncHour = async (s: Parameters<typeof accountsDueOutsideSyncHour>[0]) => [...(await accountsDueOutsideSyncHour(s)).keys()];

describe("hourlyTick when the fetch throws", () => {
  it("still does the rest of the tick and logs one line", async () => {
    const fetchMock = (async () => {
      return new Response("{}", { status: 503 });
    }) as typeof fetch;
    const t = await setupApp({}, fetchMock);
    const s = t.s;
    await s.instance.save({ syncHours: [13] }); // 10:00 UTC is 13:00 in Helsinki
    const now = s.now();
    await s.users.createSession("old-session", t.adminId, new Date(now.getTime() - 3600_000).toISOString(), null, new Date(now.getTime() - 86_400_000));
    await s.settings.set(`${LINK_STATE_PREFIX}old`, "x");
    const old = new Date(now.getTime() - 3 * 86_400_000).toISOString();
    await s.db.run("UPDATE settings SET updated_at = ? WHERE key = ?", [old, `${LINK_STATE_PREFIX}old`]);
    // the list of members cannot be read, so syncEveryone throws (a module mock does not hold in files that share modules)
    vi.spyOn(s.users, "usersWithActiveConnections").mockRejectedValue(new Error("members cannot be read"));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});

    const tick = await hourlyTick(s);

    expect(tick.synced).toBeNull();
    expect(tick.lookup).not.toBeNull();
    expect(await s.users.getSession("old-session")).toBeNull();
    expect(await s.settings.get(`${LINK_STATE_PREFIX}old`)).toBeNull();
    expect(err.mock.calls.filter((c) => String(c[0]).includes("scheduled fetch"))).toHaveLength(1);
  });
});

describe("a fetch outside the sync hours", () => {
  const pem = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();

  async function setup() {
    const bank = mockBank();
    const t = await setupApp({ EB_APP_ID: randomUUID(), EB_PRIVATE_KEY: pem }, bank.fetchMock);
    await t.admin.call("POST", "/api/connections/start", {});
    await t.admin.call("POST", "/api/connections/complete", { url: `https://x.example/cb?code=abc&state=${bank.state}` });
    await waitFor(async () => (await t.admin.call("GET", "/api/sync/runs")).body.runs.every((r: { status: string }) => r.status !== "running"));
    await t.s.instance.save({ syncHours: [6, 18] }); // 10:00 UTC is 13:00 in Helsinki: not a sync hour
    await t.s.db.run("DELETE FROM account_fetch");
    await t.s.db.run("DELETE FROM sync_runs");
    const balanceCalls = () => bank.calls.filter((c) => c.includes("/balances")).length;
    /** A scheduled run that failed `minutesAgo` before now, with the account's problem as a failed fetch leaves it. */
    const failedRun = async (minutesAgo: number) => {
      const at = new Date(NOW.getTime() - minutesAgo * 60_000).toISOString();
      await t.s.db.run("INSERT INTO sync_runs (user_id, trigger, started_at, finished_at, status, fetched, inserted) VALUES (?, 'schedule', ?, ?, 'failed', 0, 0)", [t.adminId, at, at]);
    };
    const accounts = await t.s.finance(t.adminId).listAccounts();
    await writeFetchProblems(t.s, t.adminId, { [accounts[0]!.id]: { kind: "failed", message: "x", transient: true } }, accounts.map((a) => a.id));
    return { ...t, bank, balanceCalls, failedRun, accounts };
  }

  it("makes up for a missed sync hour once an account is older than the longest gap and an hour", async () => {
    const { s, adminId, balanceCalls, accounts } = await setup();
    await s.settings.delete(`fetch_problems:${adminId}`);
    expect(await usersDueOutsideSyncHour(s)).toEqual([]); // fetched a moment ago
    const old = new Date(NOW.getTime() - 14 * 3600_000).toISOString(); // gap 12 h, plus an hour
    await s.db.run("UPDATE accounts SET last_synced_at = ? WHERE id = ?", [old, accounts[0]!.id]);
    const before = balanceCalls();
    const tick = await hourlyTick(s);
    expect(Object.keys(tick.synced ?? {})).toEqual([adminId]);
    expect(balanceCalls()).toBeGreaterThan(before);
    expect(await usersDueOutsideSyncHour(s)).toEqual([]);
  });

  it("makes up for nothing when no sync hour is set", async () => {
    const { s, accounts } = await setup();
    await s.instance.save({ syncHours: [] });
    await s.db.run("UPDATE accounts SET last_synced_at = ? WHERE id = ?", [new Date(NOW.getTime() - 40 * 3600_000).toISOString(), accounts[0]!.id]);
    expect(await usersDueOutsideSyncHour(s)).toEqual([]);
  });

  it("tries a failed fetch again after 1, 2 and 4 hours, then waits for the next sync hour", async () => {
    const { s, adminId, failedRun } = await setup();
    await failedRun(30);
    expect(await usersDueOutsideSyncHour(s)).toEqual([]); // one hour has not passed
    await s.db.run("DELETE FROM sync_runs");
    await failedRun(60);
    expect(await usersDueOutsideSyncHour(s)).toEqual([adminId]);
    await s.db.run("DELETE FROM sync_runs");
    await failedRun(180);
    await failedRun(60);
    expect(await usersDueOutsideSyncHour(s)).toEqual([]); // the second failure was 1 h ago: 2 h are due
    await failedRun(120);
    await s.db.run("DELETE FROM sync_runs WHERE started_at = ?", [new Date(NOW.getTime() - 60 * 60_000).toISOString()]);
    expect(await usersDueOutsideSyncHour(s)).toEqual([adminId]);
    await s.db.run("DELETE FROM sync_runs");
    for (const m of [420, 360, 240, 120]) await failedRun(m);
    expect(await usersDueOutsideSyncHour(s)).toEqual([]); // the original and three retries failed: no more until the next sync hour
  });

  it("fetches again only the failed account, and counts the whole day for it", async () => {
    const { s, adminId, accounts, failedRun, balanceCalls } = await setup();
    await failedRun(60);
    expect(accounts.length).toBeGreaterThan(1);
    expect((await accountsDueOutsideSyncHour(s)).get(adminId)).toEqual(new Set([accountKey(accounts[0]!)]));
    const before = balanceCalls();
    await hourlyTick(s);
    expect(balanceCalls() - before).toBe(1);
    // fetches 23.5 h ago are still inside the day: the fourth leaves no room
    await s.db.run("DELETE FROM sync_runs");
    await failedRun(60);
    await writeFetchProblems(s, adminId, { [accounts[0]!.id]: { kind: "failed", message: "x", transient: true } }, accounts.map((a) => a.id));
    await s.db.run("DELETE FROM account_fetch");
    for (const minutes of [1410, 1410, 1410]) await s.finance(adminId).recordFetch(accountKey(accounts[0]!), new Date(NOW.getTime() - minutes * 60_000), "schedule");
    expect(await usersDueOutsideSyncHour(s)).toEqual([adminId]);
    await s.finance(adminId).recordFetch(accountKey(accounts[0]!), new Date(NOW.getTime() - 1410 * 60_000), "schedule");
    expect(await usersDueOutsideSyncHour(s)).toEqual([]);
  });

  it("does not try again an account that is not linked, nor beyond the count of unattended fetches", async () => {
    const { s, adminId, accounts, failedRun } = await setup();
    await failedRun(90);
    await writeFetchProblems(s, adminId, { [accounts[0]!.id]: { kind: "not_linked", message: "x" } }, accounts.map((a) => a.id));
    expect(await usersDueOutsideSyncHour(s)).toEqual([]);
    await writeFetchProblems(s, adminId, { [accounts[0]!.id]: { kind: "action_required", message: "x" } }, accounts.map((a) => a.id));
    expect(await usersDueOutsideSyncHour(s)).toEqual([]);
    await writeFetchProblems(s, adminId, { [accounts[0]!.id]: { kind: "failed", message: "x" } }, accounts.map((a) => a.id));
    expect(await usersDueOutsideSyncHour(s)).toEqual([]);
    await writeFetchProblems(s, adminId, { [accounts[0]!.id]: { kind: "failed", message: "x", transient: true } }, accounts.map((a) => a.id));
    expect(await usersDueOutsideSyncHour(s)).toEqual([adminId]);
    for (let i = 0; i < 4; i++) await s.finance(adminId).recordFetch(accountKey(accounts[0]!), NOW, "schedule");
    expect(await usersDueOutsideSyncHour(s)).toEqual([]);
  });
});
