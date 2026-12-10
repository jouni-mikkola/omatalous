/**
 * The Windows helper's side of the maintenance channel, the parts that need no Windows: what it takes from a poll, the
 * scheduled task it is run by, and how the app treats a helper that says it is the Windows one. The task itself and
 * the actions run on a Windows runner (tools/ci/windows-update.ps1).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runCli } from "../src/cli.ts";
import { opsText } from "../src/services/ops-english.ts";
import { helperHasTools, helperKnows, helperWakes, isWindowsHelper } from "../src/services/ops-validate.ts";
import { layoutOf } from "../src/windows/layout.ts";
import { taskXml } from "../src/windows/task.ts";
import { HELPER_VERSION, parsePoll } from "../src/windows/tick.ts";
import { setupApp } from "./helpers.ts";

type Services = Awaited<ReturnType<typeof setupApp>>["s"];

/** Runs the ops CLI the way the helper does and returns the one line it prints. */
async function cli(s: Services, args: string[], stdin = ""): Promise<string> {
  const lines: string[] = [];
  const spy = vi.spyOn(console, "log").mockImplementation((m: string) => void lines.push(m));
  try {
    expect(await runCli(s, ["ops", ...args, "--helper", HELPER_VERSION], { readStdin: async () => stdin })).toBe(0);
  } finally {
    spy.mockRestore();
  }
  expect(lines).toHaveLength(1);
  return lines[0]!;
}

afterEach(() => vi.restoreAllMocks());

describe("what the helper takes from a poll", () => {
  it("reads the two answers the app prints", async () => {
    const { admin, s } = await setupApp();
    expect(parsePoll(await cli(s, ["poll"]))).toBeNull();
    expect(parsePoll(await cli(s, ["poll", "--dry"]))).toBeNull();
    expect((await admin.call("POST", "/api/ops/request", { action: "logs" })).status).toBe(200);
    const request = parsePoll(await cli(s, ["poll"]));
    expect(request).toMatchObject({ action: "logs" });
    expect(request!.id).toMatch(/^op_[0-9a-f]{16}$/);
  });

  it.each([
    "",
    "null",
    "[]",
    "{}",
    '{"request":null,"more":1}',
    '{"request":{"id":"op_0123456789abcdef","action":"update"}}',
    '{"request":{"id":"op_0123456789abcdef","action":"update","params":{"to":"9.9.9"},"secret":null}}',
    '{"request":{"id":"op_0123456789abcdef","action":"update","params":{},"secret":"x"}}',
    '{"request":{"id":"../x","action":"update","params":{},"secret":null}}',
    '{"request":{"id":"op_0123456789abcdef","action":"upd ate","params":{},"secret":null}}',
    '{"request":{"id":"op_0123456789abcdef","action":"update","params":{},"secret":null,"run":"calc.exe"}}',
    `{"request":null}${" ".repeat(9000)}x`,
  ])("runs nothing for: %s", (answer) => {
    expect(() => parsePoll(answer)).toThrow();
  });
});

describe("the scheduled task", () => {
  const layout = layoutOf({ ProgramFiles: "C:\\Program Files", ProgramData: "C:\\ProgramData" });
  const task = taskXml(layout, "1.20.3");

  it("runs the helper of one version every minute as SYSTEM, one run at a time", () => {
    expect(task).toContain("<Command>C:\\Program Files\\Omatalous\\versions\\1.20.3\\node.exe</Command>");
    expect(task).toContain('<Arguments>"C:\\Program Files\\Omatalous\\versions\\1.20.3\\dist\\win-helper.js" tick</Arguments>');
    expect(task).toContain("<UserId>S-1-5-18</UserId>");
    expect(task.match(/<Interval>PT1M<\/Interval>/g)).toHaveLength(2);
    expect(task).toContain("<BootTrigger>");
    expect(task).toContain("<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>");
    expect(task).toContain("<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>");
  });

  it("writes a folder name as text", () => {
    const odd = taskXml(layoutOf({ ProgramFiles: "D:\\Apps & <Tools>", ProgramData: "C:\\ProgramData" }), "1.20.3");
    expect(odd).toContain("<WorkingDirectory>D:\\Apps &amp; &lt;Tools&gt;\\Omatalous\\versions\\1.20.3</WorkingDirectory>");
    expect(odd).not.toContain("<Tools>");
  });
});

describe("the app and the Windows helper", () => {
  it("knows the helper by its version: it wakes, has the tools, and has no system check and no renewal", () => {
    expect(isWindowsHelper(HELPER_VERSION)).toBe(true);
    for (const version of ["6", "windows", "6-windows-x", null]) expect(isWindowsHelper(version)).toBe(false);
    expect(helperWakes(HELPER_VERSION)).toBe(true);
    expect(helperHasTools(HELPER_VERSION)).toBe(true);
    for (const action of ["update", "rollback", "restart", "check-update", "logs", "prune"] as const) expect(helperKnows(HELPER_VERSION, action)).toBe(true);
    for (const action of ["doctor", "helper-renew"] as const) expect(helperKnows(HELPER_VERSION, action)).toBe(false);
    expect(helperKnows("6", "doctor")).toBe(true);
  });

  it("tells the page, refuses the two actions and takes the helper's report", async () => {
    const { admin, s } = await setupApp();
    await cli(s, ["state"], JSON.stringify({ version: "1.20.3", channel: "release", mode: "lan", port: 8080, can_rollback: false }));
    const state = (await admin.call("GET", "/api/ops/state")).body as { helper: Record<string, unknown>; state: Record<string, unknown> };
    expect(state.helper).toMatchObject({ status: "ok", version: HELPER_VERSION, windows: true, tools: true, wakes: true, outdated: false });
    expect(state.state).toMatchObject({ version: "1.20.3", channel: "release", mode: "lan", port: 8080 });

    for (const action of ["doctor", "helper-renew"]) {
      const refused = await admin.call("POST", "/api/ops/request", { action });
      expect(refused.status).toBe(409);
      expect((refused.body as { error: string }).error).toBe("Toiminto ei ole käytössä Windows-asennuksessa.");
    }

    expect((await admin.call("POST", "/api/ops/request", { action: "logs" })).status).toBe(200);
    const request = parsePoll(await cli(s, ["poll"]))!;
    expect(JSON.parse(await cli(s, ["progress"], JSON.stringify({ id: request.id, step: { n: 1, m: 1, text: "Luetaan palvelujen lokit" } })))).toEqual({ ok: true });
    const report = { id: request.id, status: "ok", exit_code: 0, summary: "Luettu: palvelun loki.", output: "STEP: 1/1 Luetaan palvelujen lokit\n== omatalous-service.out.log ==\nlistening", state: { version: "1.20.3", can_rollback: false } };
    expect(JSON.parse(await cli(s, ["report"], JSON.stringify(report)))).toEqual({ ok: true });
    const after = (await admin.call("GET", "/api/ops/state")).body as { requests: { id: string; status: string; summary: string }[] };
    expect(after.requests[0]).toMatchObject({ id: request.id, status: "ok", summary: "Luettu: palvelun loki." });
    // a poll that names the id as done hands nothing out
    expect(parsePoll(await cli(s, ["poll", "--done", request.id]))).toBeNull();
  });

  it("has an English line for every sentence the helper says", () => {
    const said = new Set<string>();
    for (const file of ["update.ts", "tick.ts"]) {
      const source = readFileSync(join(import.meta.dirname, "..", "src", "windows", file), "utf8");
      for (const line of source.split("\n")) {
        if (!/summary: |c\.step\(|guarded\(|STEP: \d/.test(line) || /^\s*(\/\/|\*|\/\*)/.test(line)) continue;
        for (const m of line.matchAll(/"((?:STEP: \d\/\d )?[A-ZÅÄÖ][^"]*[a-zåäö.)])"|`([A-ZÅÄÖ][^`]*)`/g)) {
          const text = (m[1] ?? m[2]!).replace(/^STEP: \d\/\d /, "");
          if (/[äö]|[a-z] [a-z]/.test(text) && !text.startsWith("STEP")) said.add(text.replace(/\$\{[^}]+\}/g, "7"));
        }
      }
    }
    expect(said.size).toBeGreaterThan(25);
    const finnish = [...said].filter((text) => opsText(text, "en") === text || /[äö]/.test(opsText(text, "en")));
    expect(finnish).toEqual([]);
  });
});
