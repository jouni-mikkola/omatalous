/**
 * Merchants of the signed-in user and the category each one is always put in. The list and the unrecognised spending
 * read the rows the user can categorise, their own. `scope` picks how they count, as on every page: the own view has
 * a joint account at the user's part and nothing of an account somebody else uses alone, the household view has every
 * row whole.
 */
import { addMonths, categoryTints, householdWords, isKnownCategory, merchantBasis, merchantMonthly, merchantMonths, merchantPage, monthOf, sixMonthChange, totalsOf } from "@banking/core";
import { Hono } from "hono";
import type { AppEnv, Services } from "../services/context.ts";
import { UserError } from "../platform/errors.ts";
import { parseIsoDate, strictObject } from "../platform/validate.ts";
import { merchantPreview } from "../services/merchant-preview.ts";
import { clearMerchantRule, setMerchantCategory, siblingMerchants } from "../services/rules.ts";
import { parseScope, rowsInView } from "../services/analysis.ts";
import { body, queryInt } from "./shared.ts";

const DEFAULT_LIMIT = 200;
const MAX_LIMIT = 1000;

/**
 * The lists read from the rows, kept while the analysis context they were read with stands: the context is replaced when the
 * rows, the rules, the viewer's accounts or the day move, and a list is a pure function of those and the question.
 * A few questions per context are kept, so a search typed letter by letter does not fill memory.
 */
const lists = new WeakMap<object, Map<string, ReturnType<ReturnType<Services["finance"]>["merchantSummaries"]>>>();
const LISTS_PER_CONTEXT = 8;
type MerchantFilter = Parameters<ReturnType<Services["finance"]>["merchantSummaries"]>[0];

function parseMerchantName(value: unknown): string {
  if (typeof value !== "string" || !value || value.length > 200) throw new UserError("Virheellinen kauppiaan nimi.");
  return value;
}

export function merchantRoutes(s: Services) {
  const app = new Hono<AppEnv>();

  /**
   * The merchants of Tapahtumat > Kauppiaat. `from` and `to` narrow the rows the figures add up, `habit=1` keeps the
   * merchants the recurring detection calls everyday purchases (Arkiostot), and `months` is the complete months that
   * `monthlyCents` (Kuussa) of a merchant without an active series divides by.
   */
  app.get("/merchants", async (c) => {
    const user = c.get("user");
    const { q, category, limit, from, to, habit } = c.req.query();
    if (habit && habit !== "1") throw new UserError("Virheellinen rajaus.");
    const scope = parseScope(c.req.query("scope"));
    // the set and the series figures are the detection's, not a second definition: the analysis is cached per user and data version
    const { ctx, own } = await rowsInView(s, user.id, scope);
    const household = [user.displayName, ...(await s.finance(user.id).listAccounts()).map((a) => a.holder), ...(await s.agreements.members()).map((m) => m.name)].map((line) => householdWords([line]));
    const only = habit ? new Set(ctx.recurring.filter((r) => r.kind === "habit" && r.active).map((r) => r.merchant)) : undefined;
    // the colour of a category is the same on every page and under every filter (`categoryTints`)
    const tints = categoryTints(ctx);
    const filter: MerchantFilter = {
      q: q?.slice(0, 100),
      category: category || undefined,
      from: from ? parseIsoDate(from, "check.date_range") : undefined,
      to: to ? parseIsoDate(to, "check.date_range") : undefined,
      only,
      limit: Math.min(Math.max(queryInt(limit) ?? DEFAULT_LIMIT, 1), MAX_LIMIT),
      lastMonth: addMonths(monthOf(s.today()), -1),
      basis: merchantBasis(ctx),
      own,
      household,
    };
    const kept = lists.get(ctx) ?? lists.set(ctx, new Map()).get(ctx)!;
    const key = JSON.stringify([filter.q, filter.category, filter.from, filter.to, habit, filter.limit, household.map((words) => [...words].sort())]);
    let found = kept.get(key);
    if (!found) {
      if (kept.size >= LISTS_PER_CONTEXT) kept.delete(kept.keys().next().value!);
      found = s.finance(user.id).merchantSummaries(filter);
      kept.set(key, found);
      // a failed read is not kept
      found.catch(() => kept.delete(key));
    }
    const summaries = await found;
    return c.json({ ...summaries, items: summaries.items.map((m) => ({ ...m, tint: tints.get(m.category) ?? null, trendChangeCents: sixMonthChange(m.trendCents) })) });
  });

  /**
   * The summary above Tapahtumat when it is filtered to one merchant: the whole history, not the filtered period.
   * The name only ever binds as a parameter. A recurring payment adds its cadence and next expected date, and the
   * figure per month is the one Kauppiaat shows (`merchantMonthly`).
   */
  app.get("/merchants/summary", async (c) => {
    const user = c.get("user");
    const merchant = parseMerchantName(c.req.query("merchant"));
    const scope = parseScope(c.req.query("scope"));
    // the same rows as the transaction list of the view, and sums of parts as above it
    const { shared, own, ctx } = await rowsInView(s, user.id, scope);
    const history = await s.finance(user.id).merchantHistory(merchant, shared.map((a) => a.id), own);
    if (!history) return c.json({ summary: null });
    // the analysis is cached per user and data version: the series and the complete months come from it (`ctx` above)
    const series = ctx.recurring.filter((r) => r.merchant === merchant).sort((a, b) => Number(b.active) - Number(a.active) || (a.lastDate < b.lastDate ? 1 : -1))[0];
    const basis = merchantBasis(ctx);
    const { outByMonth, countByMonth, ...totals } = history;
    // the money paid and received over the whole history is the flows of its rows, as the list's strip adds them up: a refund
    // lowers what was paid, and the two sums never name one figure two ways
    const flows = totalsOf(ctx.txs.filter((t) => t.merchant === merchant).map((t) => t.flows));
    // the row drill of Tapahtumat: twelve months up to the newest row, each with its count, sum and mean purchase
    const { months, year } = merchantMonths(outByMonth, countByMonth, history.lastDate);
    const outInMonths = basis.months.reduce((n, m) => n + (outByMonth[m] ?? 0), 0);
    const paidMonths = basis.months.filter((m) => (outByMonth[m] ?? 0) > 0).length;
    return c.json({
      summary: {
        merchant,
        ...totals,
        outCents: flows.expenseCents,
        inCents: flows.incomeCents,
        monthly: merchantMonthly(basis, merchant, outInMonths, paidMonths, basis.months.slice(-2).reduce((n, m) => n + (outByMonth[m] ?? 0), 0)),
        months,
        year,
        recurring: series?.cadence ? { cadence: series.cadence, active: series.active, nextDate: series.active ? series.nextDate : null, typicalAmountCents: series.typicalAmountCents } : null,
      },
    });
  });

  /**
   * The page of one payee: its spending over the whole history in the rows Raportit adds up (`merchantPage`), so its
   * month and year figures are the explorer's. Reads nothing that changes; `page` is null for a name with no spending row.
   */
  app.get("/merchants/one", async (c) => {
    const merchant = parseMerchantName(c.req.query("merchant"));
    const { ctx } = await rowsInView(s, c.get("user").id, parseScope(c.req.query("scope")));
    return c.json({ page: merchantPage(ctx, merchant) });
  });

  /** The 50 biggest merchants whose spending nothing recognised, with the count and sum of all, for the "Luokittelematta" card. */
  app.get("/merchants/uncategorised", async (c) => {
    const userId = c.get("user").id;
    return c.json(await s.finance(userId).uncategorisedMerchants(50, (await rowsInView(s, userId, parseScope(c.req.query("scope")))).own));
  });

  /** Every row of the merchant, now and later, goes to the category (rows set by hand one by one keep theirs). */
  app.put("/merchants/category", async (c) => {
    const input = strictObject(await body(c), ["merchant", "category"] as const);
    const merchant = parseMerchantName(input.merchant);
    if (typeof input.category !== "string" || !isKnownCategory(input.category)) throw UserError.of("rule.unknown_category");
    return c.json({ changed: await setMerchantCategory(s, c.get("user").id, merchant, input.category) });
  });

  /** After a correction of a merchant: the namesakes (same first word) that may take the same category. Read only. */
  app.get("/merchants/siblings", async (c) => {
    const merchant = parseMerchantName(c.req.query("merchant"));
    const category = c.req.query("category");
    if (!category || !isKnownCategory(category)) throw UserError.of("rule.unknown_category");
    const items = await siblingMerchants(s, c.get("user").id, merchant, category);
    return c.json({ items, totalCents: items.reduce((n, i) => n + i.outCents, 0) });
  });

  /** Before a correction: how many of the merchant's other rows a rule for it would move (all not set by hand without a category). Read only. */
  app.get("/merchants/preview", async (c) => {
    const merchant = parseMerchantName(c.req.query("merchant"));
    const category = c.req.query("category");
    if (category !== undefined && !isKnownCategory(category)) throw UserError.of("rule.unknown_category");
    return c.json(await merchantPreview(s, c.get("user").id, merchant, category ?? null));
  });

  /** Back to automatic. The merchant's rule goes and the other rules and the register decide again. */
  app.delete("/merchants/rule", async (c) => {
    const merchant = parseMerchantName(strictObject(await body(c), ["merchant"] as const).merchant);
    return c.json({ changed: await clearMerchantRule(s, c.get("user").id, merchant) });
  });

  return app;
}

