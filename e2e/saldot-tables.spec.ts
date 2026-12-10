import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { overflow, watch } from "./helpers.ts";

// The month tables of Saldot have no search box (one row per month). The forecast chart left with the extra report
// sections (6fbd30df7), so its legend is not checked any more.
const STATE = join(process.env.E2E_DIR ?? ".", "admin-state.json");

for (const width of [1440, 390]) {
  test(`at ${width} px the month columns of Saldot have no search`, async ({ browser }) => {
    const context = await browser.newContext({ storageState: STATE, viewport: { width, height: 900 } });
    try {
      const page = await context.newPage();
      const seen = watch(page);
      await page.goto("/#/reports?q=saldot");
      const balances = page.getByRole("group", { name: "Varat ja korttivelka kuukauden lopussa" });
      await expect(balances).toBeVisible();
      expect(await balances.getByRole("button").count(), "a column for each month").toBeGreaterThan(1);
      await expect(balances.getByRole("searchbox")).toHaveCount(0);

      await expect(page.getByRole("searchbox", { name: /Seuraavat 12 kuukautta/ })).toHaveCount(0);
      expect(await overflow(page), `Saldot scrolls sideways at ${width}px`).toBeLessThanOrEqual(1);
      expect(seen.problems).toEqual([]);
    } finally {
      await context.close();
    }
  });
}
