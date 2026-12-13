import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { join } from "node:path";
import { cents, FRONT_MAX_HEIGHT, overflow, OVERVIEW_HERO, plain, watch } from "./helpers.ts";

// Yhteenveto is one picture and little else: the balance line with its readout, the monthly figures and Tulossa.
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
    const figure = async (key: string) => cents(await page.locator(`[data-figure=${key}] .fig`).innerText());
    expect(await figure("spend")).toBe(front.month.spendCents);
    expect(await figure("income")).toBe(front.month.incomeCents);
    expect(await figure("difference")).toBe(front.month.differenceCents);
    expect((await figure("income")) - (await figure("spend"))).toBe(await figure("difference"));
    const low = timeline.low;
    expect(today.cents + low.incomingCents - low.paymentsCents - low.everydayCents).toBe(low.cents);
    await expect(page.locator(".numbers [data-figure=low]")).toHaveCount(0);
    const point = page.locator(".tl-point[data-figure=low]");
    if (low.date !== today.date) {
      expect(Math.abs((await figure("low")) - low.cents)).toBeLessThan(100);
      await point.click();
      await expect(point).toHaveAttribute("aria-pressed", "true");
      expect(Math.abs(cents(await page.locator(".tl-balance .fig").innerText()) - low.cents)).toBeLessThan(100);
      const parts = page.locator(".tl-strip i");
      const a = (await parts.nth(0).boundingBox())!.width;
      const b = (await parts.nth(1).boundingBox())!.width;
      expect(a / (a + b)).toBeCloseTo(low.paymentsCents / (low.paymentsCents + low.everydayCents), 3);
      await point.click();
      await expect(page.locator(".tl-label")).toContainText("tänään");
      await expect(parts).toHaveCount(0);
    } else await expect(point).toHaveCount(0);
    const top = dashboard.top.rows.slice(0, 5);
    const items = page.locator(".front-spend button:not(.spend-all)");
    expect(top.length).toBeGreaterThan(0);
    await expect(items).toHaveCount(top.length);
    for (const [i, row] of top.entries()) {
      const item = items.nth(i);
      await expect(item).toContainText(row.label);
      await expect(item).toHaveAttribute("aria-haspopup", "dialog");
      expect(cents(await item.locator("b").innerText())).toBe(row.cents);
      const bar = item.locator(".num-track");
      expect((await bar.locator("i").boundingBox())!.width / (await bar.boundingBox())!.width).toBeCloseTo(row.barShare, 3);
    }
    if (dashboard.top.comparison) {
      expect(cents(await page.locator(".spend-all .spend-change").innerText())).toBe(dashboard.top.comparison.changeCents);
      await page.locator(".front-spend summary").click();
      await expect(page.locator(".front-spend details span").first()).toBeVisible();
      await page.locator(".front-spend summary").click();
    }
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
    for (const [opener, key, expected] of [
      [page.locator("[data-figure=income]"), "income", front.month.incomeCents],
      [page.locator("[data-figure=spend]"), "spend", front.month.spendCents],
      [page.locator(".spend-all"), "categories", dashboard.top.totalCents],
      [items.first(), "categories", top[0].cents],
    ] as const) {
      const loaded = page.waitForResponse((response) => response.url().includes("/api/dashboard/entries?"));
      await opener.click();
      const response = await loaded;
      const params = new URL(response.url()).searchParams;
      expect(params.get("figure")).toBe(key);
      expect(params.get("from")).toBe(dashboard.range.from);
      expect(params.get("to")).toBe(dashboard.range.to);
      const detail = await response.json();
      expect(detail.rows.reduce((sum: number, x: { cents: number }) => sum + x.cents, 0)).toBe(expected);
      const dialog = page.getByRole("dialog");
      if (detail.rows.length) await expect(dialog.getByRole("table").first()).toBeVisible();
      else await expect(dialog).toContainText("Näillä rajauksilla ei ole tapahtumia.");
      expect(cents(await dialog.locator(".entry-total b").innerText())).toBe(expected);
      expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      if (params.get("category") !== null) {
        expect(params.get("category")).toBe(top[0].category);
        await dialog.getByRole("link").click();
      } else {
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
        if (width > 600) await expect(opener).toBeFocused();
      }
    }
    await expect(page).toHaveURL(/#\/transactions\?/);
    await expect(page.locator(".page-grid.front")).toHaveCount(0);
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

test("a shortfall of less than one euro keeps its sign and cents", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE, viewport: { width: 390, height: 900 }, bypassCSP: true });
  await context.route(/\/api\/dashboard(\?|$)/, async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const last = data.timeline.days.at(-1);
    last.cents = -1;
    last.rangeCents = null;
    Object.assign(data.timeline.low, { cents: -1, date: last.date, negativeOn: last.date, paymentsCents: 320001 });
    await route.fulfill({ response, json: data });
  });
  const page = await open(context);
  const low = page.locator(".tl-point[data-figure=low]");
  await expect(low.locator(".fig")).toContainText("−0,01");
  await low.click();
  await expect(page.locator(".tl-balance .fig")).toContainText("−0,01");
  await expect(page.locator(".tl-payments b")).toContainText("3 200,01");
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
  await page.locator("[data-figure=spend]").click();
  const amount = page.locator(".home-entries [data-rt=main]");
  await expect(amount.first()).toBeVisible();
  expect(await amount.evaluateAll((cells) => cells.every((cell) => {
    const text = document.createRange();
    text.selectNodeContents(cell);
    return text.getClientRects().length === 1 && cell.scrollWidth <= cell.clientWidth + 1;
  }))).toBe(true);
  await context.close();
});
