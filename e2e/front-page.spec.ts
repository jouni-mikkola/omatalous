import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { join } from "node:path";
import { cents, FRONT_MAX_HEIGHT, overflow, OVERVIEW_HERO, plain, watch } from "./helpers.ts";

// Yhteenveto is one picture and little else: the balance line with its readout, four figures and Tulossa.
// The demo household of the administrator (e2e/run.mjs made it) has pay, rent and everyday spending, so every figure is
// there. Core's tests hold the figures (packages/core/test/home.test.ts); this spec holds what a household sees of them:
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

/** What the server says the page tells: the dashboard answer. */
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
    const { timeline, front, ahead } = dashboard;
    expect(timeline, "the demo household has a balance on every counted account").not.toBeNull();
    // the readout at rest is today's balance, in whole euros
    const today = timeline.days.find((d: { forecast: boolean }, i: number, all: { forecast: boolean }[]) => !d.forecast && (all[i + 1]?.forecast ?? true));
    expect(Math.abs(cents(await page.locator(".tl-balance .fig").innerText()) - ahead.balance.startCents), "today's balance").toBeLessThan(100);
    expect(today.cents).toBe(ahead.balance.startCents);
    expect(plain(await page.locator(".tl-label").innerText())).toMatch(/^käyttötileillä tänään /i);
    // the pointer over the line moves the readout to that day, and leaving it returns to today
    const chart = (await page.locator(".timeline-chart svg").boundingBox())!;
    await page.mouse.move(chart.x + chart.width * 0.2, chart.y + chart.height / 2);
    await expect(page.locator(".tl-label")).not.toContainText("tänään");
    await page.mouse.move(0, 0);
    await expect(page.locator(".tl-label")).toContainText("tänään");
    // the figures: the month's spending and income, the cards and the lowest day before the pay are fields of the answer
    const figure = async (key: string) => cents(await page.locator(`.numbers [data-figure=${key}] .fig`).innerText());
    expect(Math.abs((await figure("spend")) - front.month.spendCents)).toBeLessThan(100);
    expect(Math.abs((await figure("low")) - timeline.low.cents)).toBeLessThan(100);
    // Tulossa lists the next five payments of the answer, the pay as a row
    expect(front.upcoming.rows.length, "the demo household has coming payments").toBeGreaterThan(0);
    await expect(page.locator(".home-coming-rows li")).toHaveCount(Math.min(5, front.upcoming.rows.length));
    // the link of Tulossa leads to Laskut' table
    await expect(page.locator(".home-coming").getByRole("link", { name: "Kaikki maksut Laskuissa" })).toHaveAttribute("href", "#/bills#laskut-kalenteri");
    // the page is the picture, the figures and the list: none of the blocks that belong to other pages
    await expect(page.locator("main .month-bars, main .where-row, .home-buffer, main .notice, main .home-notice, .home-days, .balance-steps")).toHaveCount(0);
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
