/** Aloitus: the questions a new household is asked, each with the answer the data proposes. Each is answered through its own source's route. */
import { accountDigits, setupQuestions } from "@banking/core";
import { Hono } from "hono";
import { proposalsFor } from "../services/analysis.ts";
import type { AppEnv, Services } from "../services/context.ts";
import { RequestReads } from "../services/request-reads.ts";
import { usesWithTraces } from "../services/visible-accounts.ts";

export function setupRoutes(s: Services) {
  const app = new Hono<AppEnv>();

  // the signed-in member's own questions: the accounts they linked, the lenders their rows show, their marks
  app.get("/setup", async (c) => {
    const userId = c.get("user").id;
    const repo = s.finance(userId);
    const reads = new RequestReads();
    const accounts = await repo.listAccounts();
    const [{ uses }, proposals, loans, marks] = await Promise.all([usesWithTraces(s, userId, accounts, reads), proposalsFor(s, userId, "own", reads), repo.listLoans(), repo.listMarks()]);
    const asked = accounts.flatMap((a) => {
      const use = uses.get(a.id)?.use;
      return use ? [{ id: a.id, name: a.name, bank: a.bank, digits: accountDigits(a), type: a.type, balanceCents: a.balanceCents, use }] : [];
    });
    return c.json(setupQuestions(userId, asked, proposals, loans.length, marks));
  });

  return app;
}
