import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { overflow, watch } from "./helpers.ts";

// Asetukset > Tilit, "Täsmää pankin saldoon": on the demo household the checking account proves over its history and
// the savings account has only the available balance. The demo card has too few balances to say. Needs the administrator and the demo
// household that e2e/run.mjs makes.
const STATE = join(process.env.E2E_DIR ?? ".", "admin-state.json");

for (const [width, height] of [[1280, 800], [390, 844]] as const) {
  test(`Tilit says whether the account matches the bank's balance, at ${width}`, async ({ browser }) => {
    const context = await browser.newContext({ storageState: STATE, viewport: { width, height } });
    const page = await context.newPage();
    const seen = watch(page);
    await page.goto("/#/settings");
    const tilit = page.locator("#tilit");
    const row = (name: string) => tilit.getByRole("row").filter({ hasText: name }).first();

    // the checking account proves: a tick, and opened the stretch with its days
    const checking = row("Käyttötili (esimerkki)").locator(".acc-rec");
    await expect(checking.locator("summary")).toContainText("Täsmää pankin saldoon");
    await expect(checking.getByRole("img", { name: "täsmää" })).toBeVisible();
    // one stretch of the days' balances, and the line of the running balance the bank sends with each row
    await expect(checking.locator("li")).toHaveCount(2);
    await expect(checking.locator("li").last()).toContainText("saldo täsmää joka tapahtuman jälkeen");
    await expect(checking).not.toHaveAttribute("open", "");
    await checking.locator("summary").click();
    await expect(checking.locator("li").first()).toContainText(/päivää, täsmää/);
    await expect(checking.locator("li").first()).toContainText("–");

    // the savings account has only the available balance and the demo's card one balance: a check that cannot be made
    // leaves no line, as the reader can do nothing about it
    await expect(row("Säästötili (esimerkki)")).toBeVisible();
    await expect(row("Säästötili (esimerkki)").locator(".acc-rec")).toHaveCount(0);
    await expect(row("Nordea Gold (esimerkki)").locator(".acc-rec")).toHaveCount(0);
    await expect(tilit).not.toContainText("Saldoa ei voi");

    expect(await overflow(page)).toBeLessThanOrEqual(1);
    expect(seen.problems).toEqual([]);
    await context.close();
  });
}
