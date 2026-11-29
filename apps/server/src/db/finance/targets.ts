/** The monthly targets the user set for consumption categories (ADR 0033). Own rows only. */
import type { CategoryTarget } from "@banking/core";
import type { Row } from "../rows.ts";
import type { FinanceContext } from "./context.ts";

export class TargetsRepo {
  constructor(private readonly ctx: FinanceContext) {}

  async listTargets(): Promise<CategoryTarget[]> {
    const rows = await this.ctx.db.all<Row>("SELECT category, monthly_cents FROM category_targets WHERE user_id = ? ORDER BY category", [this.ctx.userId]);
    return rows.map((r) => ({ category: String(r.category), monthlyCents: Number(r.monthly_cents) }));
  }

  /** Replaces the user's targets with the list, in one transaction. */
  async replaceTargets(targets: readonly CategoryTarget[]): Promise<void> {
    await this.ctx.db.batch([
      { sql: "DELETE FROM category_targets WHERE user_id = ?", params: [this.ctx.userId] },
      ...targets.map((t) => ({ sql: "INSERT INTO category_targets (user_id, category, monthly_cents) VALUES (?, ?, ?)", params: [this.ctx.userId, t.category, t.monthlyCents] })),
    ]);
  }
}
