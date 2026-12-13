import { expect, type Page, test } from "@playwright/test";
import { join } from "node:path";
import { auditTables } from "./table-audit.ts";

// Decision: whether Asetukset works on a phone for a reader who has set a larger text size. Jäsenet, Turvallisuus and
// Palvelin ja ylläpito at 390 px with a finger, at the default size and at 200 %: nothing scrolls sideways, every link,
// button and summary reaches 44 px, no two targets overlap and axe finds nothing in a table. 200 % is the browser's
// default font size doubled, which is what the rem tokens follow.
const STATE = join(process.env.E2E_DIR ?? ".", "admin-state.json");
const PAGES = ["members", "security", "server"];
const TOP = ["overview", "transactions", "bills", "balances", "reports", "review"];

// Even inside a panel that fits, a fixed line height can draw two lines on top of each other.
async function checkText(page: Page, id: string) {
  const cramped = await page.locator("main p, main .st-row, main .rt-kv, main .qc-a, main .badge, main .tc-delta, .nav-count").evaluateAll((nodes) =>
    nodes.filter((node) => {
      if (!node.getClientRects().length) return false;
      const style = getComputedStyle(node);
      return parseFloat(style.lineHeight) < parseFloat(style.fontSize);
    }).map((node) => [node.nodeName, node.className]),
  );
  expect(cramped, id).toEqual([]);
}

for (const scale of [100, 200]) {
  test(`Asetukset, 390 px with a finger and text at ${scale} %: nothing scrolls sideways and every target is 44 px`, async ({ browser }) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({ storageState: STATE, viewport: { width: 390, height: 900 }, bypassCSP: true, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    const problems: string[] = [];
    for (const id of PAGES) {
      await page.goto(`/#/settings/${id}`);
      // a hash-only navigation keeps the old document: reload so the page is read from the start
      await page.reload();
      await expect(page.getByText("Ladataan…")).toHaveCount(0, { timeout: 15_000 });
      await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
      await page.addStyleTag({ content: `html { font-size: ${scale}%; }` });
      // the body is 16 px at the default size: the rem tokens follow the root
      expect(await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize))).toBeCloseTo((16 * scale) / 100, 1);
      await checkText(page, id);
      if (id === "server" && scale === 200) {
        await page.setViewportSize({ width: 320, height: 900 });
        expect(await page.locator(".setup-form > label.check > span").evaluateAll((spans) =>
          spans.length > 0 && spans.every((span) => span.getBoundingClientRect().right <= 320 && span.scrollWidth <= span.clientWidth + 1),
        )).toBe(true);
        await page.setViewportSize({ width: 390, height: 900 });
      }
      problems.push(...(await auditTables(page, 390, true)).map((p) => `${id}: ${p}`));
    }
    expect(problems).toEqual([]);
    await context.close();
  });
}

test("Asetukset > Pankkiyhteydet, 390 px with a finger: the Muokkaa of an account is 44 px high", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE, viewport: { width: 390, height: 900 }, bypassCSP: true, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto("/#/settings/banks");
  await page.reload();
  await expect(page.locator(".loading")).toHaveCount(0, { timeout: 15_000 });
  const edit = page.locator("button[data-edit]").first();
  await edit.scrollIntoViewIfNeeded();
  // the target is the box or the reach of its ::after, as the audit of every page measures it
  const reach = await edit.evaluate((el) => {
    const after = getComputedStyle(el, "::after");
    return Math.max(el.getBoundingClientRect().height, after.position === "absolute" && after.content !== "none" ? parseFloat(after.height) || 0 : 0);
  });
  expect(reach).toBeGreaterThanOrEqual(44);
  await context.close();
});

test("the top pages, 390 px with a finger and text at 200 %: nothing scrolls sideways and every target is 44 px", async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext({ storageState: STATE, viewport: { width: 390, height: 900 }, bypassCSP: true, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const problems: string[] = [];
  for (const id of TOP) {
    await page.goto(`/#/${id}`);
    await page.reload();
    await expect(page.locator("main")).toBeVisible();
    await page.waitForLoadState("networkidle");
    await expect(page.locator("main .loading, main .skel")).toHaveCount(0, { timeout: 15_000 });
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    // the body is 16 px at the default size: at 200 % the rem tokens have doubled it
    expect(await page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize)), id).toBeCloseTo(32, 1);
    if (id === "overview") {
      const head = page.locator(".timeline:not([aria-hidden])");
      await expect(head).toBeVisible();
      // A long update time can push the last button partly out of the panel even when its centre still takes a tap.
      expect(await head.evaluate((el) => {
        const panel = el.getBoundingClientRect();
        return Array.from(el.querySelectorAll("button, .tl-label, .numbers a")).every((node) => {
          const box = node.getBoundingClientRect();
          return box.left >= panel.left && box.right <= panel.right && node.scrollWidth <= node.clientWidth + 1;
        });
      })).toBe(true);
    }
    await checkText(page, id);
    problems.push(...(await auditTables(page, 390, true)).map((p) => `${id}: ${p}`));
  }
  expect(problems).toEqual([]);
  await context.close();
});

test("a long paid-off loan name and the end date have room of their own at twice the text size", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE, viewport: { width: 390, height: 900 }, bypassCSP: true, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  await page.route(/\/api\/reports\?/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    if (json.loans) {
      json.loans.ended = ["Esimerkin pitkä nimi laskulle", "Esimerkkiluottorahoituspalveluyhtiö"].map((payee, i) => ({ key: `ended-${i}`, payee, lastDate: "2022-01-21" }));
    }
    await route.fulfill({ response, json });
  });
  await page.goto("/#/balances");
  const rows = page.locator(".balance-rows:not(.balance-open) .st-row");
  await expect(rows).toHaveCount(2);
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await rows.evaluateAll((entries) => entries.every((el) => {
      const label = el.querySelector<HTMLElement>(".st-name")!;
      const end = el.querySelector<HTMLElement>(".st-num")!;
      const a = label.getBoundingClientRect();
      const b = end.getBoundingClientRect();
      return label.scrollWidth <= label.clientWidth + 1 && end.scrollWidth <= end.clientWidth + 1 &&
        b.right <= innerWidth && (a.right <= b.left || a.bottom <= b.top);
    })), `${width} px`).toBe(true);
  }
  await context.close();
});

test("transaction names and the merchant sort menu fit after changing the text size", async ({ browser }) => {
  // A mobile viewport can grow to match an overflowing menu. Measure against the window instead.
  const context = await browser.newContext({ storageState: STATE, viewport: { width: 390, height: 900 }, bypassCSP: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto("/#/transactions?period=all");
  const names = page.locator(".tx-table .tx-name");
  await expect(names.first()).toBeVisible();
  const style = await page.addStyleTag({ content: "html { font-size: 200%; }" });
  await expect(page.locator(".tx-table").locator("..")).toHaveAttribute("data-block");
  for (const [width, scale] of [[320, 200], [390, 100], [390, 200]] as const) {
    await page.setViewportSize({ width, height: 900 });
    await style.evaluate((el, size) => { el.textContent = `html { font-size: ${size}%; }`; }, scale);
    await expect.poll(() => names.evaluateAll((els) => els.length > 0 && els.every((el) => {
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth;
    }))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1);
    expect(await page.locator(".nav a").evaluateAll((links) => links.every((el) =>
      el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1,
    ))).toBe(true);
    if (scale === 200) {
      expect(await names.first().evaluate((el) => {
        const amount = el.closest("tr")!.querySelector(".tx-amount")!;
        return el.getBoundingClientRect().bottom <= amount.getBoundingClientRect().top;
      })).toBe(true);
    }
  }
  await page.goto("/#/transactions?view=merchants");
  const sort = page.locator(".rtb-sort button").first();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await sort.focus();
    await sort.press("Enter");
    const popup = page.locator(".rtb-pop").first();
    await expect(popup).toBeVisible();
    await expect.poll(() => popup.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && el.scrollWidth <= el.clientWidth + 1;
    })).toBe(true);
    await page.keyboard.press("Escape");
    await expect(popup).toBeHidden();
  }
  await context.close();
});

test("six navigation labels and icons fit the bar at intermediate text sizes", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE, viewport: { width: 320, height: 900 }, bypassCSP: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto("/#/overview");
  await expect(page.locator(".nav a").first()).toBeVisible();
  await page.addStyleTag({ content: "html { font-size: 150%; }" });
  // A sixth link can be present. Use the longer English labels without changing the saved language.
  expect(await page.locator(".nav").evaluate((nav) => {
    const labels = ["Overview", "Transactions", "Bills", "Assets", "Reports", "Examples"];
    while (nav.children.length < labels.length) nav.append(nav.firstElementChild!.cloneNode(true));
    const links = Array.from(nav.querySelectorAll("a"));
    links.forEach((link, index) => {
      link.removeAttribute("data-short");
      link.querySelector(".nav-label")!.textContent = labels[index]!;
    });
    const bar = nav.getBoundingClientRect();
    return links.every((link) => Array.from(link.children).every((child) => {
      const rect = child.getBoundingClientRect();
      return !rect.width || (rect.top >= bar.top - 1 && rect.bottom <= bar.bottom + 1);
    }));
  })).toBe(true);
  await context.close();
});

test("a registry tag leaves space for the payee at twice the text size", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE, viewport: { width: 1280, height: 900 }, bypassCSP: true });
  const page = await context.newPage();
  await page.route(/\/api\/transactions\?/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    Object.assign(json.items[0], { amountCents: -1_234_567 });
    Object.assign(json.items[1], { amountCents: -2580, categorySource: "industry", industry: { companyName: "Esimerkki Oy" } });
    await route.fulfill({ response, json });
  });
  await page.goto("/#/transactions?period=all");
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
  const line = page.locator(".tx-line").filter({ has: page.locator('.tx-tag[title="Esimerkki Oy"]') });
  await expect(line.locator(".tx-name")).toBeVisible();
  await context.close();
});
