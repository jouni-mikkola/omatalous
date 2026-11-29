import { describe, expect, it } from "vitest";
import { connectionHealth, type HealthRun } from "../src/connection-health.ts";

const run = (status: HealthRun["status"], finishedAt = "2026-11-20T08:00:00.000Z"): HealthRun => ({ status, finishedAt });

describe("connectionHealth", () => {
  it("tells a failing fetch when the two newest runs both failed", () => {
    expect(connectionHealth([run("failed", "2026-11-21T08:00:00.000Z"), run("failed")])).toEqual([{ id: "sync_failing", kind: "sync_failing", lastAt: "2026-11-21T08:00:00.000Z" }]);
  });

  it("says nothing for one failed run, a partial run or a run that worked after", () => {
    expect(connectionHealth([run("failed")])).toEqual([]);
    expect(connectionHealth([run("failed"), run("partial")])).toEqual([]);
    expect(connectionHealth([run("ok"), run("failed"), run("failed")])).toEqual([]);
    expect(connectionHealth([])).toEqual([]);
  });
});
