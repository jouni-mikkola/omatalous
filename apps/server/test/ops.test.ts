import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { runCli } from "../src/cli.ts";
import {
  ACTION_SINCE,
  HELPER_MIN_VERSION,
  helperHasTools,
  helperKnows,
  helperStatus,
  LOGS_MAX_BYTES,
  LOGS_MAX_LINES,
  normaliseState,
  OPS_ACTIONS,
  parseOpsRequest,
  parseSteps,
  READ_ONLY,
  sanitiseOutput,
} from "../src/services/ops-validate.ts";
import { noticesFor } from "../src/services/security.ts";
import { NOW, setupApp } from "./helpers.ts";

const PASSWORD = "aino-salasana-123";
const XSS = ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', "javascript:alert(1)", '"><svg onload=alert(1)>'];

/** A clock the test can move. */
function clock() {
  let t = NOW.getTime();
  return { now: () => new Date(t), advance: (ms: number) => void (t += ms) };
}

/** Runs the ops CLI the way the helper does and returns the one JSON line it prints. */
async function cli(s: Awaited<ReturnType<typeof setupApp>>["s"], args: string[], stdin = "") {
  const lines: string[] = [];
  const spy = vi.spyOn(console, "log").mockImplementation((m: string) => void lines.push(m));
  try {
    const code = await runCli(s, ["ops", ...args], { readStdin: async () => stdin });
    expect(code).toBe(0);
  } finally {
    spy.mockRestore();
  }
  expect(lines).toHaveLength(1);
  return JSON.parse(lines[0]!);
}

const helperOn = (s: Awaited<ReturnType<typeof setupApp>>["s"], version = "2") => cli(s, ["state", "--helper", version], "{}");
const ROUTES: [string, string, unknown?][] = [
  ["GET", "/api/ops/state"],
  ["GET", "/api/ops/audit"],
  ["POST", "/api/ops/request", { action: "doctor" }],
  ["POST", "/api/ops/cancel/op_0123456789abcdef", {}],
];

describe("ops: validation", () => {
  it("accepts every action by its name alone and nothing else", () => {
    for (const action of ["update", "rollback", "restart", "doctor", "check-update", "logs", "prune", "helper-renew"]) expect(parseOpsRequest({ action }).action).toBe(action);
    // a retired action is no action, however it is asked for
    for (const bad of [{ action: "logs", params: { service: "banking" } }, { action: "prune", params: { all: true } }, { action: "helper-renew", params: { args: "--ops-policy" } }, { action: "Logs" }, { action: "helper_renew" }, { action: "access" }, { action: "access", params: { want: "lan" } }, { action: "port" }, { action: "rm -rf /" }, { action: "update; id" }, { action: 1 }, {}, { action: "update", extra: 1 }, { action: "update", params: { ref: "main" } }, { action: "update", params: [] }, { action: "update", password: 5 }]) {
      expect(() => parseOpsRequest(bad), JSON.stringify(bad)).toThrow();
    }
  });

  it("ACTION_SINCE gives every action the helper version that first knows it, and the helper script is at least that new", () => {
    expect(Object.keys(ACTION_SINCE).sort()).toEqual([...OPS_ACTIONS].sort());
    const helperVersion = Number(/^OPS_HELPER_VERSION=(\d+)$/m.exec(readFileSync(new URL("../../../scripts/ops-helper.sh", import.meta.url), "utf8"))![1]);
    for (const [action, since] of Object.entries(ACTION_SINCE)) {
      expect(Number.isInteger(since) && since >= HELPER_MIN_VERSION, action).toBe(true);
      expect(since, `${action} is newer than the helper script (OPS_HELPER_VERSION=${helperVersion})`).toBeLessThanOrEqual(helperVersion);
    }
  });

  it("helperKnows: an action needs a helper at least as new as its entry; the oldest version needs no version at all", () => {
    expect(helperKnows(null, "update")).toBe(true);
    expect(helperKnows("1", "restart")).toBe(true);
    expect(helperKnows("garbage", "doctor")).toBe(true);
    for (const action of ["logs", "prune", "helper-renew"] as const) {
      expect(helperKnows("1", action), action).toBe(false);
      expect(helperKnows(null, action), action).toBe(false);
      expect(helperKnows("garbage", action), action).toBe(false);
      expect(helperKnows("2", action), action).toBe(true);
      expect(helperKnows("10", action), action).toBe(true);
    }
    expect(helperHasTools("1")).toBe(false);
    expect(helperHasTools("2")).toBe(true);
    // a retired action is known to no helper
    expect(helperKnows("10", "access" as never)).toBe(false);
    expect(helperKnows("10", "prerelease-on" as never)).toBe(false);
  });

  it("the read-only set is one list: the index that keeps one mutating request active names the same actions", async () => {
    const { s } = await setupApp();
    const index = await s.db.first<{ sql: string }>("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_ops_one_active'");
    const named = [...(/NOT IN \(([^)]*)\)/.exec(index!.sql)![1]!).matchAll(/'([a-z-]+)'/g)].map((m) => m[1]!).sort();
    expect(named).toEqual([...READ_ONLY].sort());
    for (const action of READ_ONLY) expect(OPS_ACTIONS).toContain(action);
  });

  it("scrubs output: ANSI, control characters, keys, tokens, the app secret, and keeps the tail", () => {
    const key = "-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n-----END PRIVATE KEY-----";
    const out = sanitiseOutput(
      `\x1b[31mred\x1b[0m\x07bell\nTUNNEL_TOKEN=abc\nAuthorization: Bearer xyz\n${key}\nrun ${"A".repeat(50)} end\nmy-very-long-app-secret-value`,
      ["my-very-long-app-secret-value"],
    );
    expect(out).toContain("redbell");
    expect(out).not.toMatch(/\x1b|\x07/);
    expect(out).not.toMatch(/abc|Bearer|MIIEv|AAAAA|app-secret/);
    expect(out).toContain("TUNNEL_TOKEN=[piilotettu]");
    const long = Array.from({ length: 500 }, (_, i) => `line ${i}`).join("\n");
    const cut = sanitiseOutput(long);
    expect(cut.split("\n")).toHaveLength(200);
    expect(cut.endsWith("line 499")).toBe(true);
    expect(Buffer.byteLength(sanitiseOutput("ä".repeat(30000)))).toBeLessThanOrEqual(16 * 1024);
  });

  it("hides bearer tokens and Enable Banking JWTs, also short ones", () => {
    const jwt = "eyJhbGciOiJSUzI1NiJ9.eyJpc3MiOiJlbmFibGViYW5raW5nLmNvbSJ9.c2ln";
    const out = sanitiseOutput(`GET /x Bearer abc.def\nsession ${jwt} ok\nid eyJhbGciOiJSUzI1NiJ9 done\nplain line`);
    expect(out).not.toMatch(/abc\.def|eyJ|c2ln/);
    expect(out).toContain("plain line");
  });

  it("the logs action may return more than the 200 lines other actions keep", () => {
    const text = Array.from({ length: 400 }, (_, i) => `line ${i}`).join("\n");
    expect(sanitiseOutput(text, [], { lines: LOGS_MAX_LINES, bytes: LOGS_MAX_BYTES }).split("\n")).toHaveLength(LOGS_MAX_LINES);
    expect(sanitiseOutput(text).split("\n")).toHaveLength(200);
  });

  it("reads STEP lines", () => {
    expect(parseSteps("noise\nSTEP: 2/6 Varmuuskopio\nSTEP: x/y no\n")).toEqual([{ n: 2, m: 6, text: "Varmuuskopio" }]);
  });

  it("helper status at the 3 minute and 24 hour edges", () => {
    const at = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
    expect(helperStatus(null, NOW)).toEqual({ status: "off", reason: "never" });
    expect(helperStatus(at(179_000), NOW).status).toBe("ok");
    expect(helperStatus(at(180_000), NOW).status).toBe("slow");
    expect(helperStatus(at(24 * 3600_000), NOW).status).toBe("slow");
    expect(helperStatus(at(24 * 3600_000 + 1000), NOW)).toEqual({ status: "off", reason: "stale" });
  });

  it("normalises a snapshot from outside: unknown keys, bad shapes and long text are dropped or cut", () => {
    const s = normaliseState({
      version: "0.4.0",
      evil: "x",
      commit: "not hex",
      update_available: "yes",
      behind_commits: [{ hash: "abc1234", subject: `${XSS[0]} ${"x".repeat(300)}` }, { hash: "../../", subject: "bad" }],
      backups: [{ name: "../x.db.gz", size: 1, at: "2026-10-09T10:00:00Z", kind: "daily" }, { name: "a.db.gz", size: 5, at: "2026-10-09T10:00:00Z", kind: "other" }],
      doctor: { at: "2026-10-09T10:00:00Z", items: [{ id: "a", level: "nope", title: "T", detail: "d", hint: "h" }] },
    });
    expect(s.version).toBe("0.4.0");
    expect(s).not.toHaveProperty("evil");
    expect(s.commit).toBeUndefined();
    expect(s.update_available).toBeUndefined();
    expect(s.behind_commits).toHaveLength(1);
    expect(s.behind_commits![0]!.subject.length).toBeLessThanOrEqual(100);
    expect(s.backups).toEqual([{ name: "a.db.gz", size: 5, at: "2026-10-09T10:00:00Z", kind: "manual" }]);
    expect(s.doctor!.items[0]!.level).toBe("warn");
  });
});

describe("ops: access", () => {
  it("every route refuses members (403) and anonymous (401)", async () => {
    const { member, client } = await setupApp();
    const eero = await member("eero");
    const anon = client();
    for (const [method, path, payload] of ROUTES) {
      expect((await eero.call(method, path, payload)).status, `member ${method} ${path}`).toBe(403);
      expect((await anon.call(method, path, payload)).status, `anonymous ${method} ${path}`).toBe(401);
    }
  });

  it("a member cannot queue anything, and nothing is written", async () => {
    const { member, s } = await setupApp();
    await helperOn(s);
    const eero = await member("eero");
    expect((await eero.call("POST", "/api/ops/request", { action: "restart" })).status).toBe(403);
    expect(await s.ops.recent(5)).toEqual([]);
  });

  it("state changes need the CSRF header, a same-site origin and a JSON body", async () => {
    const { admin, s } = await setupApp();
    await helperOn(s);
    expect((await admin.call("POST", "/api/ops/request", { action: "doctor" }, { "X-Requested-With": "" })).status).toBe(403);
    expect((await admin.call("POST", "/api/ops/request", { action: "doctor" }, { Origin: "https://evil.example" })).status).toBe(403);
    const form = await admin.call("POST", "/api/ops/request", undefined, { "Content-Type": "application/x-www-form-urlencoded" });
    expect(form.status).toBe(415);
    expect((await admin.call("POST", "/api/ops/request", { action: "doctor" })).status).toBe(200);
  });

  it("answers with the content security policy and no-store", async () => {
    const { admin } = await setupApp();
    const r = await admin.call("GET", "/api/ops/state");
    expect(r.res.headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(r.res.headers.get("cache-control")).toBe("no-store");
  });
});

describe("ops: requests", () => {
  it("is refused with a clear message while the helper has never been seen, and audited", async () => {
    const { admin } = await setupApp();
    const state = (await admin.call("GET", "/api/ops/state")).body;
    expect(state.helper.status).toBe("off");
    expect(state.helper.enableCommand).toBe("./scripts/install.sh --ops-helper");
    const r = await admin.call("POST", "/api/ops/request", { action: "doctor" });
    expect(r.status).toBe(409);
    expect(r.body.error).toContain("Ylläpitoapuri");
    const audit = (await admin.call("GET", "/api/ops/audit")).body.events;
    expect(audit[0]).toMatchObject({ action: "järjestelmän tarkistus", outcome: "kielletty, apuri ei käytössä" });
  });

  it("update and rollback need the password again; a wrong one is 403, audited, and the 6th is 429", async () => {
    const { admin, s } = await setupApp();
    await helperOn(s);
    expect((await admin.call("POST", "/api/ops/request", { action: "update" })).status).toBe(403);
    for (let i = 0; i < 5; i++) expect((await admin.call("POST", "/api/ops/request", { action: "update", password: "väärä" })).status).toBe(403);
    const sixth = await admin.call("POST", "/api/ops/request", { action: "update", password: "väärä" });
    expect(sixth.status).toBe(429);
    expect(sixth.res.headers.get("retry-after")).toBeTruthy();
    // even the right password waits out the lockout
    expect((await admin.call("POST", "/api/ops/request", { action: "update", password: PASSWORD })).status).toBe(429);
    const events = (await admin.call("GET", "/api/ops/audit")).body.events as { outcome: string }[];
    // the call without a password and the five wrong ones
    expect(events.filter((e) => e.outcome === "kielletty, salasana")).toHaveLength(6);
    expect(await s.ops.recent(5)).toEqual([]);
  });

  it("queues an update with the password, audits it and tells the other admins", async () => {
    const { admin, s, adminId } = await setupApp();
    await helperOn(s);
    const created = await admin.call("POST", "/api/users", { username: "kaisa", displayName: "Kaisa", role: "admin" });
    expect(created.status).toBe(201);
    const r = await admin.call("POST", "/api/ops/request", { action: "update", password: PASSWORD });
    expect(r.status).toBe(200);
    expect(r.body.request).toMatchObject({ action: "update", status: "queued", by: "aino" });
    expect(r.body.request.id).toMatch(/^op_[0-9a-f]{16}$/);
    expect(JSON.stringify(r.body)).not.toContain(PASSWORD);
    const audit = (await admin.call("GET", "/api/ops/audit")).body.events;
    expect(audit[0]).toMatchObject({ username: "aino", action: "päivitys", outcome: "jonossa" });
    // the notice goes to the other admin, not to the one who asked
    expect((await s.security.noticeEvents(adminId, "")).filter((e) => e.kind === "ops_notice")).toHaveLength(0);
    const kaisa = (await s.users.findForLogin("kaisa"))!;
    const notices = await s.security.noticeEvents(kaisa.id, "");
    expect(notices.map((e) => e.kind)).toEqual(["ops_notice"]);
    expect(notices[0]!.detail).toContain("Aino käynnisti toiminnon: päivitys");
  });

  it("rollback needs the word PALAUTA and a stored previous version", async () => {
    const { admin, s } = await setupApp();
    await helperOn(s);
    const noWord = await admin.call("POST", "/api/ops/request", { action: "rollback", password: PASSWORD });
    expect(noWord.status).toBe(400);
    expect(noWord.body.error).toContain("PALAUTA");
    const nothing = await admin.call("POST", "/api/ops/request", { action: "rollback", password: PASSWORD, confirm: "PALAUTA" });
    expect(nothing.status).toBe(400);
    await cli(s, ["state"], JSON.stringify({ can_rollback: true }));
    expect((await admin.call("POST", "/api/ops/request", { action: "rollback", password: PASSWORD, confirm: "palauta" })).status).toBe(400);
    expect((await admin.call("POST", "/api/ops/request", { action: "rollback", password: PASSWORD, confirm: "PALAUTA" })).status).toBe(200);
  });

  it("restart, doctor and check-update need no password", async () => {
    const { admin, s } = await setupApp();
    await helperOn(s);
    expect((await admin.call("POST", "/api/ops/request", { action: "doctor" })).status).toBe(200);
    expect((await admin.call("POST", "/api/ops/request", { action: "check-update" })).status).toBe(200);
    expect((await admin.call("POST", "/api/ops/request", { action: "restart" })).status).toBe(200);
  });

  it("logs, prune and helper-renew go through the same flow: no password, the helper must be on, one mutating at a time", async () => {
    const { admin, s } = await setupApp();
    const off = await admin.call("POST", "/api/ops/request", { action: "logs" });
    expect(off.status).toBe(409);
    await helperOn(s);
    // logs only reads: it runs beside a mutating request and does not take the slot
    expect((await admin.call("POST", "/api/ops/request", { action: "prune" })).status).toBe(200);
    expect((await admin.call("POST", "/api/ops/request", { action: "logs" })).status).toBe(200);
    expect((await admin.call("POST", "/api/ops/request", { action: "helper-renew" })).status).toBe(409);
    expect((await admin.call("POST", "/api/ops/request", { action: "prune" })).status).toBe(409);
    const state = (await admin.call("GET", "/api/ops/state")).body;
    expect(state.requests.map((r: { label: string }) => r.label)).toEqual(["lokien luku", "levyn siivous"]);
    expect(state.requests.map((r: { action: string }) => r.action)).toEqual(["logs", "prune"]);
    // the helper gets them in order, with the usual exact shape
    expect(await cli(s, ["poll", "--helper", "2", "--done", ""])).toMatchObject({ request: { action: "prune", params: {}, secret: null } });
    const audit = (await admin.call("GET", "/api/ops/audit")).body.events as { action: string; outcome: string }[];
    expect(audit.filter((e) => e.outcome === "jonossa").map((e) => e.action)).toEqual(["lokien luku", "levyn siivous"]);
  });

  it("a version 1 helper does not know the new actions: refused up front, the old ones still work", async () => {
    const { admin, s } = await setupApp();
    await helperOn(s, "1");
    for (const action of ["logs", "prune", "helper-renew"]) {
      const r = await admin.call("POST", "/api/ops/request", { action });
      expect(r.status, action).toBe(409);
      expect(r.body.error).toContain("./scripts/install.sh --ops-helper");
    }
    expect(await s.ops.recent(5)).toEqual([]);
    expect((await admin.call("GET", "/api/ops/state")).body.helper).toMatchObject({ tools: false, outdated: false });
    expect((await admin.call("POST", "/api/ops/request", { action: "doctor" })).status).toBe(200);
    await helperOn(s);
    expect((await admin.call("GET", "/api/ops/state")).body.helper.tools).toBe(true);
    expect((await admin.call("POST", "/api/ops/request", { action: "logs" })).status).toBe(200);
  });

  it("access is gone and port stays refused", async () => {
    const { admin, s } = await setupApp();
    await helperOn(s, "4");
    for (const action of ["access", "port"]) {
      expect((await admin.call("POST", "/api/ops/request", { action, password: PASSWORD })).status, action).toBe(400);
      expect(await s.db.first("SELECT id FROM ops_requests WHERE action = ?", [action]), action).toBeFalsy();
    }
    expect(await s.ops.recent(5)).toEqual([]);
  });

  it("helper-renew follows a finished prune, and a stored row of each new action is accepted by the table", async () => {
    const { admin, s, adminId } = await setupApp();
    await helperOn(s);
    for (const action of ["logs", "prune", "helper-renew"]) {
      const id = (await admin.call("POST", "/api/ops/request", { action })).body.request.id;
      await cli(s, ["poll", "--helper", "2"]);
      await cli(s, ["report"], JSON.stringify({ id, status: "ok", exit_code: 0, summary: "Valmis.", output: "x" }));
      expect((await s.ops.get(id))!.status).toBe("ok");
      s.opsLimiter.reset(`ops:${adminId}`);
      await s.db.run("UPDATE ops_requests SET requested_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", [id]);
    }
  });

  it("the logs report keeps 300 lines and hides tokens; other actions keep the last 200", async () => {
    const { admin, s } = await setupApp();
    await helperOn(s);
    const logs = Array.from({ length: 300 }, (_, i) => `banking-1  | line ${i}`).concat(["banking-1  | call with Bearer abc123 and eyJhbGciOiJSUzI1NiJ9.eyJ4IjoxfQ.sig"]).join("\n");
    const id = (await admin.call("POST", "/api/ops/request", { action: "logs" })).body.request.id;
    await cli(s, ["poll", "--helper", "2"]);
    await cli(s, ["report"], JSON.stringify({ id, status: "ok", exit_code: 0, summary: "Lokit luettu.", output: logs }));
    const row = (await s.ops.get(id))!;
    expect(row.output!.split("\n")).toHaveLength(301);
    expect(row.output).not.toMatch(/abc123|eyJ/);
    const id2 = (await admin.call("POST", "/api/ops/request", { action: "prune" })).body.request.id;
    await cli(s, ["poll", "--helper", "2"]);
    await cli(s, ["report"], JSON.stringify({ id: id2, status: "ok", exit_code: 0, summary: "Valmis.", output: logs }));
    expect((await s.ops.get(id2))!.output!.split("\n")).toHaveLength(200);
  });

  it("one mutating request at a time (409); read-only ones run beside it", async () => {
    const { admin, s } = await setupApp();
    await helperOn(s);
    expect((await admin.call("POST", "/api/ops/request", { action: "restart" })).status).toBe(200);
    const second = await admin.call("POST", "/api/ops/request", { action: "helper-renew" });
    expect(second.status).toBe(409);
    expect(second.body.error).toBe("Toinen toiminto on kesken.");
    expect((await admin.call("POST", "/api/ops/request", { action: "doctor" })).status).toBe(200);
    // the unique index backs this up when two requests race
    expect(await s.ops.insert({ id: "op_aaaaaaaaaaaaaaaa", action: "helper-renew", requestedBy: "x", at: NOW.toISOString() })).toBe(false);
  });

  it("a queued request can be cancelled, a running one cannot", async () => {
    const t = clock();
    const { admin, s } = await setupApp({}, undefined, { now: t.now });
    await helperOn(s);
    const id = (await admin.call("POST", "/api/ops/request", { action: "restart" })).body.request.id;
    expect((await admin.call("POST", "/api/ops/cancel/not-an-id", {})).status).toBe(400);
    expect((await admin.call("POST", `/api/ops/cancel/${id}`, {})).status).toBe(200);
    expect((await s.ops.get(id))!.status).toBe("cancelled");
    t.advance(61_000);
    await helperOn(s);
    const id2 = (await admin.call("POST", "/api/ops/request", { action: "restart" })).body.request.id;
    await cli(s, ["poll", "--helper", "1"]);
    expect((await admin.call("POST", `/api/ops/cancel/${id2}`, {})).status).toBe(400);
  });

  it("rate limits: one mutating request a minute, 20 requests an hour", async () => {
    const t = clock();
    const { admin, s } = await setupApp({}, undefined, { now: t.now });
    await helperOn(s);
    const first = (await admin.call("POST", "/api/ops/request", { action: "restart" })).body.request.id;
    await cli(s, ["poll", "--helper", "1"]);
    await cli(s, ["report"], JSON.stringify({ id: first, status: "ok", exit_code: 0 }));
    t.advance(30_000);
    await helperOn(s);
    const quick = await admin.call("POST", "/api/ops/request", { action: "restart" });
    expect(quick.status).toBe(429);
    expect(quick.res.headers.get("retry-after")).toBe("60");
    t.advance(31_000);
    await helperOn(s);
    expect((await admin.call("POST", "/api/ops/request", { action: "restart" })).status).toBe(200);
    // fill the hour with read-only requests
    let n = 2;
    for (; n < 20; n++) {
      await helperOn(s);
      expect((await admin.call("POST", "/api/ops/request", { action: "doctor" })).status, `request ${n + 1}`).toBe(200);
    }
    const over = await admin.call("POST", "/api/ops/request", { action: "doctor" });
    expect(over.status).toBe(429);
    t.advance(3600_000);
    await helperOn(s);
    expect((await admin.call("POST", "/api/ops/request", { action: "doctor" })).status).toBe(200);
  });

  it("buttons stay off when the helper has been silent for a day, and requests expire after 10 minutes", async () => {
    const t = clock();
    const { admin, s } = await setupApp({}, undefined, { now: t.now });
    await helperOn(s);
    t.advance(4 * 60_000);
    expect((await admin.call("GET", "/api/ops/state")).body.helper.status).toBe("slow");
    const id = (await admin.call("POST", "/api/ops/request", { action: "restart" })).body.request.id;
    t.advance(11 * 60_000);
    const state = (await admin.call("GET", "/api/ops/state")).body;
    expect(state.requests[0]).toMatchObject({ id, status: "expired", summary: "Apuri ei ottanut pyyntöä vastaan." });
    expect(state.active).toBe(false);
    t.advance(25 * 3600_000);
    const r = await admin.call("POST", "/api/ops/request", { action: "restart" });
    expect(r.status).toBe(409);
  });
});

describe("ops: the notice of a new version", () => {
  const offer = (latest: string, extra: object = {}) => ({ channel: "release", update_available: true, latest_version: latest, ...extra });
  const texts = async (s: Awaited<ReturnType<typeof setupApp>>["s"], user: { id: string; role: string }) => (await noticesFor(s, user)).filter((n) => n.kind === "update_available").map((n) => n.text);

  it("tells an admin once for each new version, nobody else, and goes when the check says current", async () => {
    const { s, adminId, member } = await setupApp();
    const admin = { id: adminId, role: "admin" };
    const matti = await member("matti");
    expect(await texts(s, admin)).toEqual([]);
    await cli(s, ["state", "--helper", "2"], JSON.stringify(offer("99.0.0")));
    await cli(s, ["state", "--helper", "2"], JSON.stringify(offer("99.0.0", { checked_at: "2026-11-14T10:00:00Z" })));
    expect(await texts(s, admin)).toEqual(["Uusi versio 99.0.0 on saatavilla. Päivitä kohdassa Asetukset > Palvelin ja ylläpito."]);
    expect(await texts(s, { id: matti.id, role: "member" })).toEqual([]);
    await cli(s, ["state", "--helper", "2"], JSON.stringify(offer("99.1.0")));
    expect(await texts(s, admin)).toEqual(["Uusi versio 99.1.0 on saatavilla. Päivitä kohdassa Asetukset > Palvelin ja ylläpito."]);
    await cli(s, ["state", "--helper", "2"], JSON.stringify({ update_available: false, latest_version: "99.1.0" }));
    expect(await texts(s, admin)).toEqual([]);
  });

  it("is not told for the version the install runs or for a source install", async () => {
    const { s, adminId } = await setupApp();
    const admin = { id: adminId, role: "admin" };
    await cli(s, ["state", "--helper", "2"], JSON.stringify(offer(s.build.version)));
    expect(await texts(s, admin)).toEqual([]);
    await cli(s, ["state", "--helper", "2"], JSON.stringify({ channel: "source", update_available: true, latest_version: "99.0.0" }));
    expect(await texts(s, admin)).toEqual([]);
  });
});

describe("ops: the helper's CLI", () => {
  it("poll hands out the oldest queued request once, with the exact shape, and marks it running", async () => {
    const { admin, s } = await setupApp();
    await helperOn(s);
    expect(await cli(s, ["poll", "--helper", "1"])).toEqual({ request: null });
    const id = (await admin.call("POST", "/api/ops/request", { action: "check-update" })).body.request.id;
    const polled = await cli(s, ["poll", "--helper", "1", "--done", ""]);
    expect(polled).toEqual({ request: { id, action: "check-update", params: {}, secret: null } });
    expect((await s.ops.get(id))!.status).toBe("running");
    expect(await cli(s, ["poll", "--helper", "1"])).toEqual({ request: null });
    expect(await s.settings.get("ops_helper_version")).toBe("1");
  });

  it("schema_changed from the helper reaches the page for the rollback dialog, and a later false clears it", async () => {
    const { admin, s } = await setupApp();
    await cli(s, ["state", "--helper", "2"], JSON.stringify({ can_rollback: true, schema_changed: true }));
    expect((await admin.call("GET", "/api/ops/state")).body.state).toMatchObject({ can_rollback: true, schema_changed: true });
    await cli(s, ["state", "--helper", "2"], JSON.stringify({ can_rollback: false, schema_changed: false }));
    expect((await admin.call("GET", "/api/ops/state")).body.state).toMatchObject({ can_rollback: false, schema_changed: false });
    // anything but a boolean is dropped, so the old value stays
    await cli(s, ["state", "--helper", "2"], JSON.stringify({ schema_changed: "yes" }));
    expect((await admin.call("GET", "/api/ops/state")).body.state.schema_changed).toBe(false);
  });

  it("latest_version is kept only as X.Y.Z", () => {
    expect(normaliseState({ latest_version: "0.8.5" }).latest_version).toBe("0.8.5");
    for (const bad of ["v0.8.5", "0.8", "0.8.5-rc1", "0.8.5\n", " 0.8.5", "0.8.5.1", "latest", "", 85, null, ["0.8.5"]]) {
      expect(normaliseState({ latest_version: bad }), JSON.stringify(bad)).not.toHaveProperty("latest_version");
    }
  });

  it("an update answer that is not newer than the running version is served as no update", async () => {
    // A 0.8.4 helper runs the 0.8.5 update after a check that said "available" and never checks again.
    const { admin, s } = await setupApp();
    const [major, minor, patch] = s.build.version.split(".").map(Number) as [number, number, number];
    const served = async (snapshot: Record<string, unknown>) => {
      await cli(s, ["state", "--helper", "2"], JSON.stringify(snapshot));
      return (await admin.call("GET", "/api/ops/state")).body.state;
    };
    // nothing to compare: the stored answer stays
    expect(await served({ update_available: true })).toMatchObject({ update_available: true });
    expect(await served({ update_available: true, latest_version: "latest" })).toMatchObject({ update_available: true });
    expect((await served({ update_available: true, latest_version: "latest" })).latest_version).toBeUndefined();
    // a newer release is still on offer
    expect(await served({ update_available: true, latest_version: `${major}.${minor}.${patch + 1}` })).toMatchObject({ update_available: true });
    expect(await served({ update_available: true, latest_version: `${major + 1}.0.0` })).toMatchObject({ update_available: true });
    // the version that runs, or an older one, is not an update
    expect(await served({ update_available: true, latest_version: s.build.version })).toMatchObject({ update_available: false, latest_version: s.build.version });
    expect(await served({ update_available: true, latest_version: "0.0.1" })).toMatchObject({ update_available: false });
    // only what is served changes: the stored answer is still the helper's
    expect(JSON.parse((await s.settings.get("ops_state")) ?? "{}")).toMatchObject({ update_available: true, latest_version: "0.0.1" });
    // a helper that says no stays no, whatever the latest version is
    expect(await served({ update_available: false, latest_version: `${major + 1}.0.0` })).toMatchObject({ update_available: false });
  });

  it("a source or private install keeps its offer of commits whatever version an earlier release check named", async () => {
    const { admin, s } = await setupApp();
    const served = async (snapshot: Record<string, unknown>) => {
      await cli(s, ["state", "--helper", "2"], JSON.stringify(snapshot));
      return (await admin.call("GET", "/api/ops/state")).body.state;
    };
    const commits = [{ hash: "abc1234", subject: "Fix a figure" }];
    for (const channel of ["source", "private"]) {
      expect(await served({ channel, update_available: true, latest_version: "0.0.1", behind_commits: commits }), channel).toMatchObject({ update_available: true, behind_commits: commits });
    }
    // the next source answer carries no release, so the earlier one is gone from the stored snapshot too
    await served({ channel: "source", update_available: true, behind_commits: commits });
    expect(JSON.parse((await s.settings.get("ops_state")) ?? "{}")).not.toHaveProperty("latest_version");
    // a release install that is current has no commits to show
    expect(await served({ channel: "release", update_available: true, latest_version: s.build.version, behind_commits: commits })).toMatchObject({ update_available: false });
    expect((await served({ channel: "release", update_available: true, latest_version: s.build.version, behind_commits: commits })).behind_commits).toBeUndefined();
  });

  it("a system check from another version than the build is served as stale", async () => {
    const { admin, s } = await setupApp();
    const doctor = { at: "2026-11-14T10:00:00Z", items: [{ id: "v", level: "ok", title: "Versio", detail: "", hint: "" }] };
    const served = async (snapshot: Record<string, unknown>) => {
      await cli(s, ["state", "--helper", "2"], JSON.stringify(snapshot));
      return (await admin.call("GET", "/api/ops/state")).body.state;
    };
    expect(await served({ doctor, doctor_version: "0.0.1" })).toMatchObject({ doctor_stale: true });
    expect(await served({ doctor, doctor_version: s.build.version })).not.toHaveProperty("doctor_stale");
    // a result with no version named is not judged
    const bare = await setupApp();
    await cli(bare.s, ["state", "--helper", "2"], JSON.stringify({ doctor }));
    expect((await bare.admin.call("GET", "/api/ops/state")).body.state).not.toHaveProperty("doctor_stale");
  });

  it("an older helper is not handed an action it does not know, and the row does not hold the slot", async () => {
    // queued for a version 2 helper, which was then rolled back to a version 1 one (the helper is part of the checkout)
    const { admin, s } = await setupApp();
    await helperOn(s, "2");
    const id = (await admin.call("POST", "/api/ops/request", { action: "prune" })).body.request.id;
    expect(await cli(s, ["poll", "--helper", "1", "--done", ""])).toEqual({ request: null });
    const row = (await s.ops.get(id))!;
    expect(row.status).toBe("failed");
    expect(row.summary).toBe("Apuri ei tue tätä toimintoa.");
    // the mutating slot is free again (the old row is moved out of the one-a-minute window)
    await s.db.run("UPDATE ops_requests SET requested_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", [id]);
    expect((await admin.call("POST", "/api/ops/request", { action: "restart" })).status).toBe(200);
    // a helper that knows the action still gets it
    await s.db.run("DELETE FROM ops_requests");
    await helperOn(s, "2");
    const r2 = await admin.call("POST", "/api/ops/request", { action: "prune" });
    const again = r2.body.request.id;
    expect(await cli(s, ["poll", "--helper", "2", "--done", ""])).toEqual({ request: { id: again, action: "prune", params: {}, secret: null } });
  });

  it("a version 1 helper is never handed a version 2 action, a version 2 one gets the usual shape, and a queued access request ends", async () => {
    const { s, adminId } = await setupApp();
    const queued = async (id: string, action: string) => {
      expect(await s.ops.insert({ id, action, requestedBy: adminId, at: s.now().toISOString() })).toBe(true);
      return id;
    };
    await helperOn(s, "2");
    const id = await queued("op_00000000000000a1", "helper-renew");
    // the helper went back to version 1 with the checkout
    expect(await cli(s, ["poll", "--helper", "1", "--done", ""])).toEqual({ request: null });
    expect((await s.ops.get(id))!).toMatchObject({ status: "failed", summary: "Apuri ei tue tätä toimintoa." });
    await s.db.run("DELETE FROM ops_requests");
    await helperOn(s, "2");
    const again = await queued("op_00000000000000a2", "helper-renew");
    expect(await cli(s, ["poll", "--helper", "2", "--done", ""])).toEqual({ request: { id: again, action: "helper-renew", params: {}, secret: null } });
    // a request for the retired action, queued by an older version, is ended and never handed out
    await s.db.run("DELETE FROM ops_requests");
    const old = await queued("op_00000000000000a3", "access");
    expect(await cli(s, ["poll", "--helper", "2", "--done", ""])).toEqual({ request: null });
    expect((await s.ops.get(old))!).toMatchObject({ status: "failed" });
  });

  it("a restored database does not bring a handled request back to life", async () => {
    const t = clock();
    const { admin, s } = await setupApp({}, undefined, { now: t.now });
    await helperOn(s);
    const id = (await admin.call("POST", "/api/ops/request", { action: "restart" })).body.request.id;
    expect(await cli(s, ["poll", "--helper", "1", "--done", `${id},garbage,../x`])).toEqual({ request: null });
    const row = (await s.ops.get(id))!;
    expect(row.status).toBe("failed");
    // and it no longer blocks the next one
    t.advance(61_000);
    await helperOn(s);
    expect((await admin.call("POST", "/api/ops/request", { action: "restart" })).status).toBe(200);
  });

  it("refuses a row that is not one of the allowed shapes", async () => {
    const { s, adminId } = await setupApp();
    await helperOn(s);
    await s.db.run("INSERT INTO ops_requests (id, action, params, requested_by, requested_at) VALUES ('op_0000000000000001','access','{\"mode\":\"lan\"}',?,?)", [adminId, NOW.toISOString()]);
    expect(await cli(s, ["poll", "--helper", "1"])).toEqual({ request: null });
    expect((await s.ops.get("op_0000000000000001"))!.summary).toBe("Virheellinen pyyntö.");
    await s.db.run("INSERT INTO ops_requests (id, action, params, requested_by, requested_at) VALUES ('op_0000000000000002','restart','{\"x\":1}',?,?)", [adminId, NOW.toISOString()]);
    expect(await cli(s, ["poll", "--helper", "1"])).toEqual({ request: null });
    expect((await s.ops.get("op_0000000000000002"))!.status).toBe("failed");
  });

  it("report stores a scrubbed result, is idempotent and updates the state", async () => {
    const { admin, s } = await setupApp();
    await helperOn(s);
    const id = (await admin.call("POST", "/api/ops/request", { action: "restart" })).body.request.id;
    await cli(s, ["poll", "--helper", "1"]);
    const payload = JSON.stringify({
      id,
      status: "ok",
      exit_code: 0,
      summary: `Valmis ${"B".repeat(60)}`,
      output: `STEP: 1/2 Haku\nSTEP: 2/2 Käynnistys\nTUNNEL_TOKEN=secretvalue\n${XSS[0]}`,
      state: { version: "0.4.0", update_available: true, behind_commits: [{ hash: "abc1234", subject: XSS[1] }], can_rollback: true },
    });
    expect(await cli(s, ["report"], payload)).toEqual({ ok: true });
    const first = (await s.ops.get(id))!;
    expect(first).toMatchObject({ status: "ok", exitCode: 0 });
    expect(first.output).not.toContain("secretvalue");
    expect(first.summary).not.toContain("BBBBBBBB");
    expect(JSON.parse(first.steps!)).toHaveLength(2);
    // a second report changes nothing
    await cli(s, ["report"], JSON.stringify({ id, status: "failed", exit_code: 1, summary: "Muu", output: "x" }));
    expect(await s.ops.get(id)).toMatchObject({ status: "ok", summary: first.summary, output: first.output });
    const state = (await admin.call("GET", "/api/ops/state")).body;
    expect(state.state).toMatchObject({ version: "0.4.0", update_available: true, can_rollback: true });
    // the audit list shows the end
    expect((await admin.call("GET", "/api/ops/audit")).body.events[0]).toMatchObject({ action: "uudelleenkäynnistys", outcome: "valmis" });
  });

  it("XSS strings come back verbatim as JSON text (the page renders them as text)", async () => {
    const { admin, s } = await setupApp();
    await helperOn(s);
    const id = (await admin.call("POST", "/api/ops/request", { action: "restart" })).body.request.id;
    await cli(s, ["poll"]);
    await cli(s, ["report"], JSON.stringify({ id, status: "failed", exit_code: 1, summary: XSS[1], output: XSS.join("\n"), state: { behind_commits: [{ hash: "abc1234", subject: XSS[3] }] } }));
    const state = (await admin.call("GET", "/api/ops/state")).body;
    expect(state.requests[0].output).toBe(XSS.join("\n"));
    expect(state.requests[0].summary).toBe(XSS[1]);
    expect(state.state.behind_commits[0].subject).toBe(XSS[3]);
    expect(state.requests[0].output).toContain("<script>");
  });

  it("a late report still ends a request the app had given up on", async () => {
    const t = clock();
    const { admin, s } = await setupApp({}, undefined, { now: t.now });
    await helperOn(s);
    const id = (await admin.call("POST", "/api/ops/request", { action: "restart" })).body.request.id;
    await cli(s, ["poll", "--helper", "1"]);
    t.advance(31 * 60_000);
    await helperOn(s);
    expect((await admin.call("GET", "/api/ops/state")).body.requests[0]).toMatchObject({ status: "failed", summary: "Ei vastausta." });
    await cli(s, ["report"], JSON.stringify({ id, status: "ok", exit_code: 0, summary: "Valmis", output: "x" }));
    expect((await s.ops.get(id))!.status).toBe("ok");
  });

  it("bad input is reported in the JSON, never as a crash or a stack trace", async () => {
    const { s } = await setupApp();
    expect(await cli(s, ["report"], "not json")).toMatchObject({ ok: false });
    expect(await cli(s, ["report"], JSON.stringify({ id: "op_../../x", status: "ok" }))).toMatchObject({ ok: false });
    expect(await cli(s, ["report"], JSON.stringify({ id: "op_0123456789abcdef", status: "ok", cmd: "id" }))).toMatchObject({ ok: false });
    expect(await cli(s, ["report"], JSON.stringify({ id: "op_0123456789abcdef", status: "ok" }))).toEqual({ ok: true });
  });
});

describe("ops: the retired change of remote access", () => {
  it("ops access prints no change to a helper that still asks", async () => {
    const { s } = await setupApp();
    for (const args of [["--helper", "3"], ["--helper", "2"], ["--helper", "x"], []]) expect(await cli(s, ["access", ...args]), args.join(" ")).toEqual({ want: null });
  });

  it("the helper's CLI is told the data folder, or `ops poll` could never find the wake file", () => {
    const entry = readFileSync(new URL("../src/entry/node.ts", import.meta.url), "utf8");
    expect(entry).toMatch(/const cliServices = createServices\(\{[^}]*backupDir: join\(dirname\(dbPath\), "backups"\)[^}]*\}\);/);
  });
});
