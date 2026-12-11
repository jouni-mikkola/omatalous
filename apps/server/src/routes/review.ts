/** Tarkistettavat: the one queue of what the app cannot settle itself. Each item is answered through its own source's route. */
import { Hono } from "hono";
import type { AppEnv, Services } from "../services/context.ts";
import { markReviewSeen, reviewCount, reviewQueue } from "../services/review.ts";

export function reviewRoutes(s: Services) {
  const app = new Hono<AppEnv>();

  // the signed-in member's own questions: their rows, their marks, the accounts they linked. Reading it is opening
  // Tarkistettavat, so what it holds stops counting as new in the header's mark; a script with a service token only reads
  app.get("/review", async (c) => {
    const queue = await reviewQueue(s, c.get("user"));
    if (!c.req.header("authorization")) await markReviewSeen(s, c.get("user"), queue.items);
    return c.json(queue);
  });

  // only the number, for the mark in the header of every page; the queue itself is read by Tarkistettavat alone
  app.get("/review/count", async (c) => c.json(await reviewCount(s, c.get("user"))));

  return app;
}
