/** Aloitus over the routes: what GET /api/setup asks, how an answer and Myöhemmin close a question, and the item of Tarkistettavat for an account that came later. */
import { setupSubject } from "@banking/core";
import { describe, expect, it } from "vitest";
import { type Client, setupApp } from "./helpers.ts";

type App = Awaited<ReturnType<typeof setupApp>>;

async function link(s: App["s"], userId: string, id: string, holder: string) {
  await s.finance(userId).upsertAccount({ id, connectionId: null, provider: "enablebanking", externalId: null, identity: `idn-${id}`, name: id, holder, iban: null, currency: "EUR", type: "checking" });
}

const questions = async (c: Client) => (await c.call("GET", "/api/setup")).body;
const queue = async (c: Client) => (await c.call("GET", "/api/review")).body.items as { kind: string; id: string; accounts?: string[] }[];
const states = (q: { accounts: { id: string; state: string }[] }) => Object.fromEntries(q.accounts.map((a) => [a.id, a.state]));

describe("Aloitus", () => {
  it("asks every account, closes one by its answer and sets one aside with Myöhemmin", async () => {
    const app = await setupApp();
    await link(app.s, app.adminId, "kaytto", "MEIKALAINEN AINO");
    await link(app.s, app.adminId, "saasto", "MEIKALAINEN AINO");
    const first = await questions(app.admin);
    expect(states(first)).toEqual({ kaytto: "open", saasto: "open" });
    expect(first).toMatchObject({ income: [], loans: [], transfers: [], savedLoans: 0, open: 2 });
    expect(first.accounts[0]).toMatchObject({ use: "own", type: "checking" });

    expect((await app.admin.call("PUT", "/api/accounts/kaytto/use", { users: [{ userId: app.adminId, weight: 1 }] })).status).toBe(200);
    expect((await app.admin.call("PUT", "/api/marks", { subject: setupSubject("account", "saasto"), mark: "dismissed" })).status).toBe(200);
    const after = await questions(app.admin);
    expect(states(after)).toEqual({ kaytto: "done", saasto: "later" });
    expect(after.open).toBe(0);
  });

  it("puts an account that came later in Tarkistettavat as one item, and none before Aloitus was gone through", async () => {
    const app = await setupApp();
    await link(app.s, app.adminId, "kaytto", "MEIKALAINEN AINO");
    expect((await queue(app.admin)).filter((i) => i.kind === "setup")).toEqual([]);

    await app.admin.call("PUT", "/api/accounts/kaytto/use", { users: [{ userId: app.adminId, weight: 1 }] });
    expect((await queue(app.admin)).filter((i) => i.kind === "setup")).toEqual([]);

    await link(app.s, app.adminId, "uusi", "MEIKALAINEN AINO");
    expect((await queue(app.admin)).filter((i) => i.kind === "setup")).toMatchObject([{ id: "setup", accounts: ["uusi"] }]);

    await app.admin.call("PUT", "/api/accounts/uusi/use", { users: [{ userId: app.adminId, weight: 1 }] });
    expect((await queue(app.admin)).filter((i) => i.kind === "setup")).toEqual([]);
  });
});
