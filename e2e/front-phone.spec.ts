import { type BrowserContext, expect, type Locator, type Page, test } from "@playwright/test";
import { join } from "node:path";
import { FRONT_PHONE_MAX_HEIGHT, overflow, OVERVIEW_TILES, watch } from "./helpers.ts";

// Yhteenveto on a phone, at 320, 360 and 390 px wide: the blocks (the month's tiles, the accounts, Tulossa, the categories, the latest rows and the months) under each other. Nothing scrolls sideways, no text is cut, every control that is tapped is 44 px high and wide, and the page is no taller than 1500 px.
const STATE = join(process.env.E2E_DIR ?? ".", "admin-state.json");

async function open(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.goto("/#/overview");
  await expect(page.locator(OVERVIEW_TILES)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Ladataan…")).toHaveCount(0, { timeout: 15_000 });
  return page;
}

/** The elements that stick out of the screen's right edge, as a tag and class with how far. */
const sticking = (page: Page, width: number): Promise<string[]> =>
  page.evaluate((w) => Array.from(document.querySelectorAll("body *")).flatMap((e) => (e.getBoundingClientRect().right > w + 1 ? [`${e.tagName.toLowerCase()}.${String(e.getAttribute("class")).slice(0, 40)} ${Math.round(e.getBoundingClientRect().right - w)}`] : [])).slice(0, 8), width);

/** The elements of `list` whose text does not fit its own box, by their text. */
const cut = (list: Locator): Promise<string[]> =>
  list.evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.textContent ?? ""));

/** What of `list` is shorter or narrower than 44 px, with its size. */
const small = (list: Locator): Promise<string[]> =>
  list.evaluateAll((els) =>
    els.flatMap((e) => {
      const r = e.getBoundingClientRect();
      return r.width < 44 || r.height < 44 ? [`${(e.textContent ?? "").trim()} ${Math.round(r.width)}x${Math.round(r.height)}`] : [];
    }),
  );

for (const width of [320, 360, 390]) {
  test(`${width} px: the blocks stand under each other inside the screen, the figures fit, nothing scrolls sideways`, async ({ browser }) => {
    const context = await browser.newContext({ storageState: STATE, viewport: { width, height: 800 }, isMobile: true, hasTouch: true });
    const page = await open(context);
    const seen = watch(page);
    // the tiles of the month in one column: none is beside another
    const blocks = page.locator(OVERVIEW_TILES);
    await expect(blocks).toHaveCount(1);
    let bottom = 0;
    for (const block of await blocks.all()) {
      const box = (await block.boundingBox())!;
      expect(box.x + box.width, "ends on the screen").toBeLessThanOrEqual(width);
      expect(box.y, "starts under the block before").toBeGreaterThanOrEqual(bottom - 1);
      bottom = box.y + box.height;
    }
    expect(await overflow(page), `the page scrolls sideways: ${(await sticking(page, width)).join("; ")}`).toBe(0);
    expect(await cut(page.locator(".home-hero .fig, .home-hero .kicker, .month-figs .kicker, .month-figs .fig, .home-coming summary")), "text cut").toEqual([]);
    // the first screen holds the payday panel's answer: the sum left and the line under it end above the foot of the screen
    for (const part of await page.locator(".home-hero .hero-fig, .home-hero .hero-line").all()) {
      const box = (await part.boundingBox())!;
      expect(box.y + box.height, "the sum left on the payday is on the first screen").toBeLessThanOrEqual(800);
    }
    // everything that is tapped on the page is tapped with a thumb
    expect(await small(page.locator("main :is(a, button, select, summary, input):visible:not(.month-bars *), .nav a:visible")), "tap targets under 44 px").toEqual([]);
    // the whole page, at the width a phone has
    expect(await page.evaluate(() => document.documentElement.scrollHeight), "the page is too high").toBeLessThanOrEqual(FRONT_PHONE_MAX_HEIGHT);
    expect(seen.problems).toEqual([]);
    await context.close();
  });
}
