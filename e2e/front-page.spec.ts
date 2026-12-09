import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { join } from "node:path";
import { cents, FRONT_MAX_HEIGHT, overflow, OVERVIEW_HERO, plain, watch } from "./helpers.ts";

// Yhteenveto is a dashboard: the month's tiles, Tulossa (the coming payments and, in a fold under them, what is left on payday with its parts), the categories, the latest rows and the months.
// The demo household of the administrator (e2e/run.mjs made it) has pay, rent and everyday spending, so every figure is
// there. Core's tests hold the figures (packages/core/test/nyt.test.ts); this spec holds what a household sees of them:
// each figure is the one the server gives, the blocks are the ones of the page, and the page does not move when it has loaded.
const STATE = join(process.env.E2E_DIR ?? ".", "admin-state.json");
/** The longest a page may change in height once its answer has landed. */
const MAX_JUMP = 0.25;

async function open(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.goto("/#/overview");
  await expect(page.locator(OVERVIEW_HERO)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Ladataan…")).toHaveCount(0, { timeout: 15_000 });
  return page;
}

/** The page's own height, from the top of the page to the bottom of its last block. */
const heightOf = (page: Page): Promise<number> => page.evaluate(() => document.documentElement.scrollHeight);


/** What the server says the page tells: the dashboard answer, its Nyt part of core (`nytAnswer`, the roadmap's T63) first. */
async function answerOf(context: BrowserContext) {
  const response = await context.request.get("/api/dashboard?scope=own");
  expect(response.ok()).toBe(true);
  return await response.json();
}

for (const width of [390, 1440] as const) {
  test(`at ${width} px the figures are the ones the server gives`, async ({ browser }) => {
    const context = await browser.newContext({ storageState: STATE, viewport: { width, height: width === 390 ? 844 : 900 } });
    const page = await open(context);
    const seen = watch(page);
    const dashboard = await answerOf(context);
    const { nyt, home } = dashboard;
    expect(nyt?.left.known, "the demo household has a payday and a balance").toBe(true);
    const { leftOnPayday } = home.runway;
    expect(leftOnPayday.known, "and three complete months to expect its everyday spending from").toBe(true);
    const [, paydayMonth, paydayDay] = leftOnPayday.payday.date.split("-").map(Number);
    // the line of the payday panel names the payday while the money is enough, that the sum is missing when it is not
    const line = page.locator(".home-hero .hero-line");
    const verdict = leftOnPayday.leftCents < 0 ? new RegExp(`^puuttuu ennen palkkapäivää ${paydayDay}\\.${paydayMonth}\\.`) : new RegExp(`^jää palkkapäivänä ${paydayDay}\\.${paydayMonth}\\.`);
    await expect(line).toHaveCount(1);
    expect(plain(await line.innerText())).toMatch(verdict);
    const summary = page.locator(".home-hero .hero-fold > summary");
    // the parts of the sum are closed until the fold is opened
    await expect(page.locator(".home-hero .home-rows")).not.toBeVisible();
    await summary.click();
    expect(cents(await page.locator("[data-tile=left] .fig").innerText()), "what is left on payday, to the cent").toBe(leftOnPayday.leftCents);
    // Tulossa lists the payments of the answer, the pay as a row and the payments' sum as the total (the agenda shows the next days)
    const { upcoming } = dashboard.front;
    expect(upcoming.rows.length, "the demo household has coming payments").toBeGreaterThan(0);
    await expect(page.locator(".home-coming .agenda-row").first()).toBeVisible();
    expect(cents(await page.locator(".home-coming .agenda-total b").innerText()), "the sum of the coming payments").toBe(-upcoming.dueCents);
    if (leftOnPayday.days === 0) expect(plain(await page.locator("[data-tile=left] .home-row-note").innerText())).toBe("Palkkapäivä tänään");
    // the rows of the card hold the parts of the answer, in cents, and the four that take off add up to the figure to the cent
    const { parts } = leftOnPayday;
    const rowCents = async (row: string) => cents(await page.locator(`.home-rows [data-row=${row}] dd`).innerText());
    expect(await rowCents("balance"), "the accounts today").toBe(parts.balanceCents);
    expect(await rowCents("bills"), "the bills before the payday").toBe(parts.bills.cents);
    expect(await rowCents("spending"), "the expected spending").toBe(parts.spending.cents);
    if (parts.cardBills.count > 0) expect(await rowCents("cards"), "the card bills before the payday").toBe(parts.cardBills.cents);
    if (parts.saving.count > 0) expect(await rowCents("saving"), "the regular saving before the payday").toBe(parts.saving.cents);
    expect(parts.balanceCents + parts.bills.cents + parts.saving.cents + parts.cardBills.cents + parts.spending.cents, "the parts of the answer add up to the figure").toBe(leftOnPayday.leftCents);
    // the link of Tulossa leads to Laskut' table
    await expect(page.locator("[data-tile=bills]")).toHaveAttribute("href", "#/bills#laskut-kalenteri");
    await expect(page.locator(".home-coming").getByRole("link", { name: "Kaikki maksut Laskuissa" })).toHaveAttribute("href", "#/bills#laskut-kalenteri");
    // the twelve months are one chart, and the old balance-low line is gone
    await expect(page.locator("main .month-bars")).toHaveCount(1);
    await expect(page.locator("main .where-row, .home-low, .home-verdict")).toHaveCount(0);
    // the page has the month's tiles, Tulossa, the categories, the latest rows and the months; none of the blocks that belong to other pages
    const headings = (await page.locator("main :is(.card, .panel) h2").allInnerTexts()).map((h) => h.replace(/\s+/g, " ").trim());
    expect(headings).toContain("Tulossa");
    // the panel's name is its kicker when its headline is a sentence
    expect(await page.locator(".home-categories").textContent()).toContain("Menot kategorioittain, ");
    expect(headings).toContain("Viimeisimmät tapahtumat");
    expect(headings).toContain("Tulot ja menot");
    await expect(page.locator(".home-buffer")).toHaveCount(0);
    await expect(page.locator("main .notice, main .home-notice")).toHaveCount(0);
    await expect(page.locator(".home-days, .balance-steps")).toHaveCount(0);
    expect(await heightOf(page), `the page is ${await heightOf(page)} px high at ${width} px`).toBeLessThanOrEqual(FRONT_MAX_HEIGHT[width]);
    expect(await overflow(page)).toBe(0);
    // the one look and the one view: no Väljä/Tiivis and no Kaavio/Taulukko to choose
    for (const name of ["Väljä", "Tiivis", "Kaavio", "Taulukko"]) await expect(page.getByRole("radio", { name }).or(page.getByRole("tab", { name })).or(page.getByRole("button", { name, exact: true }))).toHaveCount(0);
    expect(seen.problems).toEqual([]);
    await context.close();
  });
}

test("what belongs to Laskut and Raportit is not on the page", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE, viewport: { width: 1440, height: 900 } });
  const page = await open(context);
  for (const gone of ["Asuminen", "Miksi kuu poikkeaa", "Huomioitavaa"]) await expect(page.locator("main").getByRole("heading", { name: gone, exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Näytä maksut" })).toHaveCount(0);
  await expect(page.locator(".home-reliability, .wf")).toHaveCount(0);
  await context.close();
});

test("with the answer 3 s late the page keeps its place: its height changes less than 25 % when it has loaded", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE, viewport: { width: 1440, height: 900 } });
  await context.route(/\/api\/dashboard(\?|$)/, async (route) => {
    await new Promise((done) => setTimeout(done, 3000));
    await route.continue();
  });
  const page = await context.newPage();
  await page.goto("/#/overview");
  await expect(page.locator(".home-skeleton")).toBeVisible();
  const before = await heightOf(page);
  await expect(page.locator(".home-skeleton")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator(OVERVIEW_HERO)).toBeVisible();
  const after = await heightOf(page);
  expect(Math.abs(after - before) / after, `the page was ${before} px high loading and ${after} px loaded`).toBeLessThan(MAX_JUMP);
  await context.close();
});
