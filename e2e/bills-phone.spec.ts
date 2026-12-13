import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { cents, overflow, watch } from "./helpers.ts";

// Laskut on a phone: the list of bills and the calendar stay inside the screen, and nothing a finger taps stands closer than
// 12 px to the screen edge. Runs on the demo household that e2e/run.mjs makes.
const STATE = join(process.env.E2E_DIR ?? ".", "admin-state.json");

// the phone is also read with the text at 200 %, the browser's default size doubled, which the rem tokens follow
for (const { width, scale } of [{ width: 390, scale: 100 }, { width: 390, scale: 200 }, { width: 1440, scale: 100 }]) {
  test(`${width} px, text at ${scale} %: the list and the calendar fit and no control is within 12 px of the screen edge`, async ({ browser }) => {
    const phone = width < 600;
    const context = await browser.newContext({ storageState: STATE, viewport: { width, height: 900 }, bypassCSP: true, isMobile: phone, hasTouch: phone });
    const page = await context.newPage();
    const seen = watch(page);
    await page.goto("/#/bills");
    const rows = page.locator("#laskut-taulukko tbody tr:not(.rt-detail):not(.rt-group):not(.rt-spacer):not(.rt-subrow)");
    await expect(rows.first()).toBeVisible();
    if (scale !== 100) {
      await page.addStyleTag({ content: `html { font-size: ${scale}%; }` });
      expect(await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize))).toBeCloseTo((16 * scale) / 100, 1);
    }
    if (process.env.E2E_SHOTS) {
      await page.locator("#laskut-taulukko").scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(process.env.E2E_SHOTS, `bills-${width}.png`) });
    }
    expect(await rows.count(), "rows").toBeGreaterThan(5);

    const fits = await page.locator(".bc-readout").evaluate((el) => {
      const area = el.getBoundingClientRect();
      return Array.from(el.querySelectorAll(".fig, li, b")).every((row) => {
        const rect = row.getBoundingClientRect();
        return rect.left >= area.left - 1 && rect.right <= area.right + 1 && row.scrollWidth <= row.clientWidth + 1;
      });
    });
    expect(fits, "every monthly amount fits the readout").toBe(true);
    const edge = await page.locator("#laskut-taulukko, .bc-panel").locator("button, a[href], input, select, [tabindex='0']").evaluateAll((els) =>
      els.filter((el) => el.getBoundingClientRect().width > 0).map((el) => {
        const box = el.getBoundingClientRect();
        return { what: el.getAttribute("aria-label") ?? el.textContent?.trim() ?? el.tagName, left: box.left, right: window.innerWidth - box.right };
      }),
    );
    expect(edge.length, "controls").toBeGreaterThan(0);
    for (const c of edge) {
      expect(c.left, `${c.what}: left edge`).toBeGreaterThanOrEqual(12);
      expect(c.right, `${c.what}: right edge`).toBeGreaterThanOrEqual(12);
    }
    expect(await overflow(page), "sideways scroll").toBeLessThanOrEqual(1);
    expect(seen.problems).toEqual([]);
    await context.close();
  });
}

test("the readout's sum of the month is the server's", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE, viewport: { width: 1440, height: 900 } });
  const answer = await context.request.get("/api/reports?scope=own&reports=billCalendar");
  expect(answer.ok()).toBe(true);
  const { billCalendar } = (await answer.json()) as { billCalendar: { months: { wholeBillsCents: number; billsCents: number; paidCents: number }[] } };
  const running = billCalendar.months[0]!;
  const page = await context.newPage();
  await page.goto("/#/bills");
  const hero = page.locator(".bc-readout .fig-hero");
  await expect(hero).toBeVisible();
  expect(cents(await hero.innerText())).toBe(running.wholeBillsCents);
  const parts = page.locator(".bc-totals .num");
  expect((await parts.allInnerTexts()).map(cents)).toEqual([running.paidCents, running.billsCents]);
  expect(running.paidCents + running.billsCents).toBe(running.wholeBillsCents);
  expect(running.wholeBillsCents).toBeGreaterThan(0);
  const bar = page.locator(".bc-progress");
  const width = (await bar.boundingBox())!.width;
  expect((await bar.locator("i").first().boundingBox())!.width / width).toBeCloseTo(running.paidCents / running.wholeBillsCents, 3);
  await context.close();
});
