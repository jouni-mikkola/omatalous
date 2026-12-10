import { expect, test, type Locator, type Page } from "@playwright/test";
import { join } from "node:path";
import { overflow, plain, watch } from "./helpers.ts";

// Varat ja velat: the names of accounts, cards and loans are links, the sums of the accounts stand on one right edge, the
// panels stand side by side on a wide screen, a card is a face row with its arc beside what is used. The demo household of the
// administrator (e2e/run.mjs) has a checking and a savings account and a card with no limit and no last digits.
const STATE = join(process.env.E2E_DIR ?? ".", "admin-state.json");

test.describe.configure({ mode: "serial" });

const holdingsOf = (page: Page) => page.locator(".bal-grid");
const panelOf = (page: Page, heading: string) => holdingsOf(page).locator("section", { has: page.getByRole("heading", { name: heading, exact: true }) });
/** Where the right edges of the elements are, to a tenth of a pixel. */
const rights = (els: Locator) => els.evaluateAll((nodes) => nodes.map((n) => Math.round(n.getBoundingClientRect().right * 10) / 10));

test("a name opens its rows in Tapahtumat, underlined when pointed at, and no total is a link", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto("/#/reports?q=saldot");
  const holdings = holdingsOf(page);
  await expect(holdings).toBeVisible();

  // an account: the link is underlined when it is pointed at
  const account = holdings.getByRole("link", { name: "Käyttötili (esimerkki)" });
  const underline = (el: Locator) => el.evaluate((node) => getComputedStyle(node).textDecorationLine);
  expect(await underline(account)).toBe("none");
  await account.hover();
  expect(await underline(account), "a link shows itself when pointed at").toBe("underline");

  // a total is no link, the sum of one group or of the block
  await expect(holdings.getByRole("link", { name: /yhteensä$/i })).toHaveCount(0);

  // the Tili chip of Tapahtumat names the account the address picked
  const tili = page.locator(".tx-fchip.set").filter({ has: page.locator(".tx-fchip-name", { hasText: /^Tili$/ }) });
  const chosen = async () => ({ id: new URLSearchParams(page.url().split("?")[1]).get("accountId") ?? "", name: await tili.locator(".tx-fchip-value").innerText() });
  await account.click();
  await expect(page).toHaveURL(/#\/transactions\?accountId=/);
  await expect(tili).toBeVisible();
  const first = await chosen();
  expect(first.name).toContain("Käyttötili (esimerkki)");
  // the running month up to the server's day, as the app reads it
  const { today } = (await (await context.request.get("/api/meta")).json()) as { today: string };
  expect(new URL(page.url()).hash).toBe(`#/transactions?accountId=${encodeURIComponent(first.id)}&from=${today.slice(0, 7)}-01&to=${today}`);

  // a card: the same, with the card's name as the account is called
  await page.goto("/#/reports?q=saldot");
  await holdingsOf(page).getByRole("link", { name: "Nordea Gold (esimerkki)" }).click();
  await expect(page).toHaveURL(/#\/transactions\?accountId=/);
  await expect(tili).toBeVisible();
  const second = await chosen();
  expect(second.name).toContain("Nordea Gold (esimerkki)");
  expect(second.id).not.toBe(first.id);

  expect(seen.problems).toEqual([]);
  await context.close();
});

test("the balances of the accounts end on one right edge, two weights only, and the panels with no loan stand one under the other", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto("/#/reports?q=saldot");
  const holdings = holdingsOf(page);
  await expect(holdings).toBeVisible();

  // Tilit: the two accounts end at one x
  const accounts = panelOf(page, "Tilit");
  const edges = await rights(accounts.locator(".bal-account-sum"));
  expect(edges.length, "the two accounts").toBe(2);
  expect(new Set(edges).size, `the sums end at ${edges.join(", ")}`).toBe(1);

  // 400 and 600 and no other weight in the block
  const weights = await holdings.evaluate((root) => {
    const found = new Set<string>();
    for (const el of Array.from(root.querySelectorAll("*"))) if (Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim())) found.add(getComputedStyle(el).fontWeight);
    return [...found].sort();
  });
  expect(weights).toEqual(["400", "600"]);

  for (const line of await holdings.locator(".bal-account, .bal-sub").all()) expect(plain(await line.innerText()), "a row or a line without words").not.toBe("");
  // no loan, so no hole where it would be: the cards stand right under the accounts, on the same left edge
  await expect(holdings.getByRole("heading", { name: "Lainat", exact: true })).toHaveCount(0);
  const [left, right] = await Promise.all([accounts.boundingBox(), panelOf(page, "Luottokortit").boundingBox()]);
  expect(right!.y, "the cards under the accounts").toBeGreaterThan(left!.y + left!.height - 2);
  expect(Math.abs(right!.x - left!.x)).toBeLessThanOrEqual(1);

  expect(seen.problems).toEqual([]);
  await context.close();
});

test("every card is a row with its name as the one link, its sum shows what is used, and nothing scrolls sideways", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const seen = watch(page);
  // five cards, one for each tone, the way a household with five would be answered
  const cards = ["Esimerkkipankki Gold", "Esimerkkipankki Platinum", "Esimerkkipankki Black", "Esimerkkipankki Silver", "Esimerkkipankki Luotto"].map((name, i) => ({
    id: `face-${i}`, name, bank: "Esimerkkipankki", ownerName: null, mask: `•••• ${1000 + i}`, limitCents: 300_000, usedCents: 120_000 * i, freeCents: Math.max(0, 300_000 - 120_000 * i), overCents: Math.max(0, 120_000 * i - 300_000), balanceAt: null,
  }));
  await page.route(/\/api\/reports(\?|$)/, async (route) => {
    const response = await route.fetch().catch(() => null);
    const json = await response?.json().catch(() => null);
    if (!response || !json) return;
    if (!json.balances) return route.fulfill({ response, json });
    json.balances.holdings.cards = cards;
    json.balances.holdings.cardsCents = cards.reduce((sum, c) => sum + c.usedCents, 0);
    await route.fulfill({ response, json });
  });
  await page.goto("/#/reports?q=saldot");
  const panel = panelOf(page, "Luottokortit");
  const units = panel.locator(".bal-card");
  await expect(units).toHaveCount(5);

  // one row for each card, with its last four digits as text and its name as the one link
  for (let i = 0; i < 5; i++) await expect(units.nth(i)).toContainText(String(1000 + i));
  await expect(units.nth(1).getByRole("link", { name: "Esimerkkipankki Platinum", exact: true })).toBeVisible();
  await expect(units.nth(1).locator("a")).toHaveCount(1);

  // the card over its limit has its sum in the colour of what is wrong
  await expect(panel.locator(".bal-bad")).toHaveCount(2);
  for (const over of [3, 4]) await expect(units.nth(over).locator(".bal-bad")).toHaveCount(1);
  const sumPaint = (unit: number) => units.nth(unit).locator(".bal-account-sum .fig").first().evaluate((el) => getComputedStyle(el).color);
  expect(await sumPaint(2), "within the limit the sum is not in the colour of what is wrong").not.toBe(await sumPaint(4));

  for (const width of [1280, 1000, 700, 390, 360]) {
    await page.setViewportSize({ width, height: 900 });
    const room = await panel.boundingBox();
    for (let i = 0; i < 5; i++) {
      const unit = await units.nth(i).boundingBox();
      expect(unit!.x, "inside the panel").toBeGreaterThanOrEqual(room!.x - 0.5);
      expect(unit!.x + unit!.width, "inside the panel").toBeLessThanOrEqual(room!.x + room!.width + 0.5);
    }
    expect(await overflow(page), `Varat ja velat scrolls sideways at ${width} px`).toBeLessThanOrEqual(1);
  }

  expect(seen.problems).toEqual([]);
  await context.close();
});
