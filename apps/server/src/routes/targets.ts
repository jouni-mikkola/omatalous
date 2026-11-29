/** The monthly targets of the signed-in user, one per consumption category (ADR 0033). Own rows only. */
import { type CategoryTarget, getCategory, isKnownCategory } from "@banking/core";
import { Hono } from "hono";
import { UserError } from "../platform/errors.ts";
import { strictObject } from "../platform/validate.ts";
import type { AppEnv, Services } from "../services/context.ts";
import { body } from "./shared.ts";

/** A million euros a month: more is a typo. */
const MAX_TARGET_CENTS = 100_000_000;
/** Every request reads them all, so a runaway list stays out. */
const MAX_TARGETS = 100;

/** The list a PUT carries, checked against allowlists. A target of 0 removes the category's target. Throws a UserError with a message safe to show. */
function parseTargets(raw: unknown): CategoryTarget[] {
  const input = strictObject(raw, ["targets"] as const);
  if (!Array.isArray(input.targets) || input.targets.length > MAX_TARGETS) throw new UserError(`Tavoitteita voi olla enintään ${MAX_TARGETS}.`);
  const seen = new Set<string>();
  const out: CategoryTarget[] = [];
  for (const item of input.targets as unknown[]) {
    const { category, monthlyCents } = strictObject(item, ["category", "monthlyCents"] as const);
    if (typeof category !== "string" || !isKnownCategory(category)) throw UserError.of("rule.unknown_category");
    if (getCategory(category).kind !== "expense") throw new UserError("Valitse menokategoria.");
    if (seen.has(category)) throw new UserError("Kategorialle voi olla yksi tavoite.");
    seen.add(category);
    if (typeof monthlyCents !== "number" || !Number.isInteger(monthlyCents) || monthlyCents < 0 || monthlyCents > MAX_TARGET_CENTS) {
      throw new UserError("Tavoitteen pitää olla 0–1 000 000 €.");
    }
    if (monthlyCents > 0) out.push({ category, monthlyCents });
  }
  return out;
}

export function targetRoutes(s: Services) {
  const app = new Hono<AppEnv>();

  app.get("/targets", async (c) => c.json({ targets: await s.finance(c.get("user").id).listTargets() }));

  // read per request (requestInputs): nothing is cached, no data version moves and nothing is reprocessed
  app.put("/targets", async (c) => {
    const repo = s.finance(c.get("user").id);
    await repo.replaceTargets(parseTargets(await body(c)));
    return c.json({ targets: await repo.listTargets() });
  });

  return app;
}
