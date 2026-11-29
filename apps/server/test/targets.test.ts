import { describe, expect, it } from "vitest";
import { serviceMayRead } from "../src/services/service-tokens.ts";
import { setupApp } from "./helpers.ts";

describe("category targets", () => {
  it("replaces the list, drops a target of 0 and keeps the rows of the user alone", async () => {
    const { admin, db, adminId } = await setupApp();
    expect((await admin.call("GET", "/api/targets")).body).toEqual({ targets: [] });

    const put = await admin.call("PUT", "/api/targets", { targets: [{ category: "restaurants", monthlyCents: 20_000 }, { category: "groceries", monthlyCents: 80_000 }, { category: "transport", monthlyCents: 0 }] });
    expect(put.status).toBe(200);
    expect(put.body.targets).toEqual([{ category: "groceries", monthlyCents: 80_000 }, { category: "restaurants", monthlyCents: 20_000 }]);
    expect(await db.all("SELECT user_id FROM category_targets")).toEqual([{ user_id: adminId }, { user_id: adminId }]);

    await admin.call("PUT", "/api/targets", { targets: [{ category: "groceries", monthlyCents: 70_000 }] });
    expect((await admin.call("GET", "/api/targets")).body.targets).toEqual([{ category: "groceries", monthlyCents: 70_000 }]);
    expect((await admin.call("PUT", "/api/targets", { targets: [] })).body.targets).toEqual([]);
  });

  it("refuses what the allowlists do not name, and changes nothing then", async () => {
    const { admin, db } = await setupApp();
    await admin.call("PUT", "/api/targets", { targets: [{ category: "groceries", monthlyCents: 80_000 }] });
    const bad: [string, unknown][] = [
      ["an unknown category", { targets: [{ category: "nope", monthlyCents: 100 }] }],
      ["a category that is not consumption", { targets: [{ category: "salary", monthlyCents: 100 }] }],
      ["a fraction of a cent", { targets: [{ category: "groceries", monthlyCents: 10.5 }] }],
      ["a negative target", { targets: [{ category: "groceries", monthlyCents: -1 }] }],
      ["a target over the bound", { targets: [{ category: "groceries", monthlyCents: 100_000_001 }] }],
      ["a text amount", { targets: [{ category: "groceries", monthlyCents: "100" }] }],
      ["a category twice", { targets: [{ category: "groceries", monthlyCents: 100 }, { category: "groceries", monthlyCents: 200 }] }],
      ["an unknown field", { targets: [{ category: "groceries", monthlyCents: 100, extra: 1 }] }],
      ["too many targets", { targets: Array.from({ length: 101 }, () => ({ category: "groceries", monthlyCents: 100 })) }],
    ];
    for (const [why, payload] of bad) expect((await admin.call("PUT", "/api/targets", payload)).status, why).toBe(400);
    expect(await db.all("SELECT category, monthly_cents FROM category_targets")).toEqual([{ category: "groceries", monthly_cents: 80_000 }]);
  });

  it("stays shut to service tokens", () => {
    expect(serviceMayRead("GET", "/api/targets")).toBe(false);
  });
});
