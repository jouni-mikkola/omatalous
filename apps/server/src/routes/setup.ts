/** Aloitus: the questions a new household is asked, each with the answer the data proposes. Each is answered through its own source's route. */
import { setupQuestions } from "@banking/core";
import { Hono } from "hono";
import { proposalsFor } from "../services/analysis.ts";
import type { AppEnv, Services } from "../services/context.ts";
import { RequestReads } from "../services/request-reads.ts";
import { reviewQueue } from "../services/review.ts";
import type { ReviewItem } from "../services/review-types.ts";
import { setupAccounts } from "../services/setup.ts";

export function setupRoutes(s: Services) {
  const app = new Hono<AppEnv>();

  // the signed-in member's own questions: the accounts they linked, the lenders their rows show, their marks, and the
  // payers and transfers Tarkistettavat asks of, as its queue gives them
  app.get("/setup", async (c) => {
    const user = c.get("user");
    const reads = new RequestReads();
    const repo = s.finance(user.id);
    const [asked, marks, proposals, loans, { items }] = await Promise.all([setupAccounts(s, user.id, reads), repo.listMarks(), proposalsFor(s, user.id, "own", reads), repo.listLoans(), reviewQueue(s, user)]);
    const queue = { income: items.filter((i) => i.kind === "payer"), transfers: items.filter((i) => i.kind === "moved_off" || i.kind === "split") };
    return c.json(setupQuestions<ReviewItem>(user.id, asked, proposals, loans.length, marks, queue));
  });

  return app;
}
