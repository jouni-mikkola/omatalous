/**
 * The six answers a page asks for most, on the demo household: a warm request makes at most this many database
 * statements (`statementsOf`). The cost of a request in CPU is not stable on a shared runner, a count of statements is,
 * so a read added to a request or made again for each row shows here first. A query added on purpose raises its route's
 * number in the same commit, with the reason; a lower measured count lowers it.
 */
import { describe, expect, it } from "vitest";
import { setupApp, statementsOf } from "./helpers.ts";

/** Measured on the demo household with the test clock (13, 27, 27, 31, 35 and 15 when written); the limit has two to spare for a small addition. */
const MOST: [route: string, statements: number][] = [
  ["/api/transactions", 15],
  ["/api/review/count", 29],
  ["/api/review", 29],
  ["/api/dashboard", 33],
  ["/api/meta", 37],
  ["/api/merchants", 17],
];

describe("a warm request reads the database a bounded number of times", () => {
  it.each(MOST)("%s", async (route, most) => {
    const app = await setupApp();
    expect((await app.admin.call("POST", "/api/demo")).status).toBe(200);
    // the first request builds the context and keeps what it works out beside it; the second is the one that counts
    expect((await app.admin.call("GET", route)).status).toBe(200);
    const made = await statementsOf(app.db, async () => {
      expect((await app.admin.call("GET", route)).status).toBe(200);
    });
    expect(made, `${route} made ${made} statements, over ${most} in apps/server/test/request-statements.test.ts`).toBeLessThanOrEqual(most);
  });
});
