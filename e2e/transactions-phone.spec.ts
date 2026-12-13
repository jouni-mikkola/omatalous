import { type Browser, type BrowserContext, expect, test } from "@playwright/test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { openCategoryPicker, overflow, watch } from "./helpers.ts";

// Tapahtumat on a phone and on wider screens: rows under day headers, the filter chips, the table's columns. It needs the administrator and the demo
// household that e2e/run.mjs makes; on a server without them it creates them itself.
const STATE = join(process.env.E2E_DIR ?? ".", "admin-state.json");
const BASE = process.env.E2E_BASE_URL ?? "";

async function signedIn(browser: Browser, width: number, height: number): Promise<BrowserContext> {
  if (!existsSync(STATE)) {
    const setup = await browser.newContext();
    const post = async (path: string, data: object) => {
      const r = await setup.request.post(`${BASE}${path}`, { data, headers: { "X-Requested-With": "fetch" } });
      expect(r.ok(), `POST ${path} answered ${r.status()}`).toBe(true);
    };
    await post("/api/auth/setup", { code: process.env.E2E_SETUP_CODE ?? "", username: "e2e-admin", displayName: "E2E Admin", password: "e2e-salasana-123456" });
    await post("/api/admin/instance/complete", {});
    await post("/api/demo", {});
    await setup.storageState({ path: STATE });
    await setup.close();
  }
  const phone = width < 600;
  return browser.newContext({ storageState: STATE, viewport: { width, height }, isMobile: phone, hasTouch: phone });
}

const WEEKDAY = ["su", "ma", "ti", "ke", "to", "pe", "la"];

const DATA_ROW = "table.tx-table tbody tr:not(.rt-group):not(.rt-detail):not(.rt-spacer)";

test("390 px: rows sit under day groups, newest first, each a block of the merchant, category and amount", async ({ browser }) => {
  const context = await signedIn(browser, 390, 844);
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto("/#/transactions?period=all");
  const headers = page.locator("table.tx-table tr.rt-group th");
  await expect(headers.first()).toBeVisible();
  // a page of 100 rows has several days; the first screen is the picture of the period, the rows follow under the sums
  expect(await headers.count(), "the days of the page").toBeGreaterThanOrEqual(2);
  await expect(page.locator(".tx-hist"), "the picture is on the first screen").toBeInViewport();
  // the strip above the list: what the rows add up to, and nothing scrolls sideways
  const strip = page.getByRole("region", { name: "Rajattujen tapahtumien summat" });
  const terms = await strip.locator("dt").allInnerTexts();
  expect(terms[0], "the strip leads with Menot").toBe("Menot");

  // "ma 12.10." (a day of an earlier year has the year too), the weekday is the date's, and the days run backwards
  const year = new Date().getFullYear();
  const days: number[] = [];
  for (const text of (await headers.allTextContents()).slice(0, 12)) {
    const m = /^(su|ma|ti|ke|to|pe|la) (\d{1,2})\.(\d{1,2})\.(\d{4})?$/.exec(text.trim());
    expect(m, `"${text}" is a day group`).not.toBeNull();
    const [, weekday, d, mo, y] = m!;
    const time = Date.UTC(Number(y ?? year), Number(mo) - 1, Number(d));
    expect(WEEKDAY[new Date(time).getUTCDay()], `the weekday of ${text}`).toBe(weekday);
    days.push(time);
  }
  days.forEach((time, i) => i > 0 && expect(time, "newest day first").toBeLessThan(days[i - 1]!));

  // a table of three columns or fewer keeps its columns while they fit, so at 390 px this one, the payee over its category and the amount, is no block
  expect(await page.locator("table.tx-table thead th").count(), "columns").toBeLessThanOrEqual(3);
  const rows = page.locator(DATA_ROW);
  // the list comes a page of 100 at a time, not the 700 of the year
  expect(await rows.count(), "more than a screen of rows").toBeGreaterThan(5);
  expect(await rows.count(), "not the whole year").toBeLessThanOrEqual(100);
  expect(await page.getByRole("button").count(), "one button a row, and the page's few").toBeLessThanOrEqual((await rows.count()) + 20);
  const targets = await rows.evaluateAll((rows) => rows.map((row) => Array.from(row.querySelectorAll("button, a[href], input, select, textarea, [tabindex='0']")).map((el) => {
    const box = el.getBoundingClientRect();
    return { width: box.width, height: box.height };
  })));
  for (const [i, controls] of targets.entries()) {
    expect(controls, `row ${i}: only the shared open button`).toHaveLength(1);
    expect(controls[0]!.width, `row ${i}: target width`).toBeGreaterThanOrEqual(32);
    expect(controls[0]!.height, `row ${i}: target height`).toBeGreaterThanOrEqual(32);
  }
  const first = rows.first();
  await expect(first.locator(".tx-name")).toBeVisible();
  // the category is a dot in its group's colour and its name
  await expect(first.locator(".tx-category")).toHaveText(/\S/);
  await expect(first.locator(".tx-cat .home-dot")).toBeVisible();
  await expect(first.locator(".tx-amount")).toContainText("€");
  for (let i = 0; i < Math.min(await rows.count(), 20); i++) {
    const box = (await rows.nth(i).boundingBox())!;
    expect(box.height, `row ${i} is two or three lines`).toBeLessThan(120);
    expect(box.x + box.width, `row ${i} stays inside the screen`).toBeLessThanOrEqual(391);
  }
  expect(await overflow(page), "sideways scroll").toBeLessThanOrEqual(1);
  expect(seen.problems).toEqual([]);
  await context.close();
});

test("390 px: no row is taller than 72 px and no short name is cut", async ({ browser }) => {
  const context = await signedIn(browser, 390, 844);
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto("/#/transactions?period=all");
  const rows = page.locator(DATA_ROW);
  await expect(rows.first()).toBeVisible();
  if (process.env.E2E_SHOTS) await page.screenshot({ path: join(process.env.E2E_SHOTS, "transactions-390.png") });
  // walk down the list and measure the rows each screen draws
  const tall: string[] = [];
  const cutNames: string[] = [];
  let seenRows = 0;
  let reachedEnd = false;
  for (let step = 0; step < 120; step++) {
    const found = await rows.evaluateAll((els) =>
      els.map((row) => {
        const name = row.querySelector<HTMLElement>(".tx-name");
        return { id: row.id, height: row.getBoundingClientRect().height, name: name?.textContent?.trim() ?? "", cut: !!name && name.scrollWidth > name.clientWidth };
      }),
    );
    for (const r of found) {
      seenRows++;
      // the chevron's 44 px stands inside the row, over its second line of 24 px, with 4 px above and below
      if (r.height > 72) tall.push(`${r.name} ${Math.round(r.height)} px`);
      if (r.name.length <= 20 && r.cut) cutNames.push(r.name);
    }
    const atEnd = await page.evaluate(() => {
      window.scrollBy(0, 600);
      return window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    });
    if (atEnd) {
      reachedEnd = true;
      break;
    }
    await page.waitForTimeout(50);
  }
  if (process.env.E2E_SHOTS) {
    const wide = await signedIn(browser, 1440, 900);
    const desk = await wide.newPage();
    await desk.goto("/#/transactions?period=all");
    await expect(desk.locator(DATA_ROW).first()).toBeVisible();
    await desk.screenshot({ path: join(process.env.E2E_SHOTS, "transactions-1440.png") });
    await wide.close();
  }
  expect(reachedEnd, "the walk reached the end of the list").toBe(true);
  expect(seenRows, "rows measured").toBeGreaterThan(50);
  expect(tall, "rows over 72 px").toEqual([]);
  expect(cutNames, "names of 20 characters or fewer that are cut").toEqual([]);
  expect(seen.problems).toEqual([]);
  await context.close();
});

test("390 px: a closed row names no account, and the opened row names the account with its digits", async ({ browser }) => {
  const context = await signedIn(browser, 390, 844);
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto("/#/transactions?period=all");
  const rows = page.locator(DATA_ROW);
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeGreaterThan(5);
  await expect(page.locator("table.tx-table .tx-acct, table.tx-table .tx-account")).toHaveCount(0);
  // the digits are in the opened row
  const first = rows.first();
  const merchant = (await first.locator(".tx-name").innerText()).trim();
  await first.getByRole("button", { name: `Avaa ${merchant}: 12 kuukautta` }).click();
  await expect(page.locator(".tx-detail-facts").first()).toContainText(/Tili.*•• \d{4}/);
  expect(seen.problems).toEqual([]);
  await context.close();
});

test("390 px: Suodata opens its list as a sheet, narrows the list, names the limit in a chip and the chip comes off with its x", async ({ browser }) => {
  const context = await signedIn(browser, 390, 844);
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto("/#/transactions?period=all");
  const search = page.getByRole("searchbox", { name: "Hae kauppiasta tai viestiä" });
  await expect(search).toBeVisible();
  // the period and the search come first, then the dark panel with the bars, which is the first screen; the rows follow under the sums
  await expect(page.locator(".tx-hist")).toBeInViewport();
  await expect(page.locator(DATA_ROW).first()).toBeVisible();

  await page.getByRole("button", { name: "Suodata", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Suodata" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: /^Kategoria/ }).click();
  await sheet.getByRole("option", { name: "Ruokakauppa" }).click();
  await expect(page).toHaveURL(/#\/transactions\?category=groceries&period=all$/);
  await expect(sheet).toHaveCount(0);
  await expect(page.locator(".tx-fchip.set")).toContainText("Ruokakauppa");
  await expect.poll(async () => (await page.locator(`${DATA_ROW} .tx-category .tx-cat-name`).allInnerTexts()).filter((t) => t.trim() !== "Ruokakauppa").length).toBe(0);
  expect(await page.locator(DATA_ROW).count()).toBeGreaterThan(0);

  // Escape closes a sheet and gives the focus back to its chip
  await page.getByRole("button", { name: "Suodata", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Suodata" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Suodata" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Suodata", exact: true })).toBeFocused();

  await page.getByRole("button", { name: "Poista rajaus: Kategoria" }).click();
  await expect(page).toHaveURL(/#\/transactions\?period=all$/);
  await expect(page.getByRole("button", { name: "Tyhjennä rajaukset" })).toHaveCount(0);
  await expect(search).toBeVisible();
  expect(await overflow(page), "sideways scroll").toBeLessThanOrEqual(1);
  expect(seen.problems).toEqual([]);
  await context.close();
});

test("390 px: a category changed in an opened row saves, shows its answer on the screen and is kept after a reload", async ({ browser }) => {
  const context = await signedIn(browser, 390, 844);
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto("/#/transactions?period=all");
  const rows = page.locator(DATA_ROW);
  await expect(rows.first()).toBeVisible();

  // a row down the list, categorised by rule and not a transfer, so "käsin" is new after the change
  const row = rows.filter({ hasNot: page.locator(".tx-chip-manual") }).filter({ hasNotText: /Omat siirrot|Luottokortin lasku|Luotonnostot/ }).nth(3);
  await row.scrollIntoViewIfNeeded();
  const merchant = (await row.locator(".tx-name").innerText()).trim();
  const before = (await row.locator(".tx-category .tx-cat-name").innerText()).trim();
  const target = before === "Lemmikit" ? "Rahapelit" : "Lemmikit";
  // the row opens, and its category is changed there
  await row.getByRole("button", { name: `Avaa ${merchant}: 12 kuukautta` }).click();
  await openCategoryPicker(page, merchant, before);
  const picker = page.getByRole("dialog", { name: `Kategoria: ${merchant}` });
  await picker.getByRole("option", { name: target }).click();

  // the answer is on the screen although the card's top is far above, and it can be closed
  const notice = page.getByRole("status").filter({ hasText: /Siirsimme .* kategoriaan/ });
  await expect(notice).toBeVisible();
  await expect(notice).toBeInViewport();
  await notice.getByRole("button", { name: "Sulje" }).click();
  await expect(notice).toHaveCount(0);

  await page.reload();
  const picked = rows.filter({ hasText: merchant }).filter({ has: page.locator(".tx-chip-manual") });
  await expect(picked.first()).toBeAttached();
  await expect(picked.first().locator(".tx-category .tx-cat-name")).toHaveText(target);

  // put the category back, so no later spec meets the change
  await picked.first().getByRole("button", { name: `Avaa ${merchant}: 12 kuukautta` }).click();
  await openCategoryPicker(page, merchant, target);
  await page.getByRole("dialog", { name: `Kategoria: ${merchant}` }).getByRole("option", { name: before, exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: /Siirsimme .* kategoriaan/ })).toBeVisible();
  expect(seen.problems).toEqual([]);
  await context.close();
});

test("1366 px: the page is the table with the Aikaväli and Suodata buttons and no native select, the CSV download under the list", async ({ browser }) => {
  const context = await signedIn(browser, 1366, 800);
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto("/#/transactions?period=all");
  // the wrap measures its room after layout and may flip to blocks until then: the table form is the measured one
  await expect(page.locator(".rt-wrap").first()).not.toHaveAttribute("data-block");
  await expect(page.locator("table.tx-table thead th")).toHaveText(["Saaja tai maksaja", "Summa"]);
  await expect(page.locator(DATA_ROW).first()).toBeVisible();
  // the day is the group row above its rows, with how many there are
  await expect(page.locator("table.tx-table tr.rt-group th").first()).toHaveText(/^(su|ma|ti|ke|to|pe|la) \d{1,2}\.\d{1,2}\.(\d{4})?$/);
  // no native select on the page: the filters are chips, a row's category a chip
  await expect(page.locator(".tx-page select")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Aikaväli/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Suodata", exact: true })).toBeVisible();
  // the toolbar holds the search and the chips of the rows, the download is a link under the list; the category and the other actions are in the menu of an opened row
  await expect(page.locator(".rt-csv").getByRole("button", { name: "Lataa CSV" })).toBeVisible();
  const first = page.locator(DATA_ROW).filter({ has: page.locator(".tx-category") }).first();
  const merchant = (await first.locator(".tx-name").innerText()).trim();
  await first.getByRole("button", { name: `Avaa ${merchant}: 12 kuukautta` }).click();
  await page.getByRole("button", { name: `Muuta: ${merchant}` }).click();
  await expect(page.getByRole("button", { name: "Vain tämä tapahtuma" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: `Kategoria: ${merchant}, nyt` })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: `Kaikki: ${merchant}` })).toHaveAttribute("href", /merchant=/);
  await page.keyboard.press("Escape");
  expect(seen.problems).toEqual([]);
  await context.close();
});

// The table of Tapahtumat on a screen wider than a phone: no bank text and no account on a closed row (the opened row has them). Where the columns do not fit the rows are blocks, so the heads
// are checked only while it is a table.
const LONG = "Kuukausimaksu kuvauksen kanssa, joka on aika pitkä ja jatkuu vielä pidemmälle kuin mikään sarake jaksaa näyttää, viite 1234 5678 9012";
const ROWS = [
  // the bank's payee is the name in capitals and without its umlauts: nothing to add
  { merchant: "Esimerkki Käpylä Oy", counterparty: "ESIMERKKI KAPYLA OY", description: null },
  // the same payee with a message: the message alone
  { merchant: "Esimerkki Vaasa Oy", counterparty: "ESIMERKKI VAASA OY", description: "Lasku 1234" },
  // a near miss: the legal form differs, so the bank's text says something
  { merchant: "Esimerkki Tele Oy", counterparty: "ESIMERKKI TELE OYJ", description: null },
  { merchant: "Esimerkki Tyhjä Oy", counterparty: null, description: null },
  { merchant: "Esimerkki Pitkä Oy", counterparty: "ESIMERKKI PITKA OY", description: LONG },
];

for (const width of [1366, 1000, 700, 601]) {
  test(`${width} px: the bank's text only in the opened row, the account whole in its cell, nothing scrolls sideways`, async ({ browser }) => {
    const context = await signedIn(browser, width, 900);
    const page = await context.newPage();
    const seen = watch(page);
    await page.route(/\/api\/transactions\?/, async (route) => {
      const response = await route.fetch().catch(() => null);
      const json = await response?.json().catch(() => null);
      if (!response || !json) return;
      ROWS.forEach((row, i) => Object.assign(json.items[i], row));
      // a joint account's row tells the viewer's part under its amount, which is the widest the amount column gets
      json.items[1].partCents = -123_456;
      await route.fulfill({ response, json });
    });
    await page.goto("/#/transactions?period=all");
    await expect(page.locator(DATA_ROW).first()).toBeVisible();
    // the wrap measures its room after layout: where there is room the table form is waited for, not read at once
    if (width >= 1000) await expect(page.locator(".rt-wrap").first(), "a table where there is room").not.toHaveAttribute("data-block");
    const block = (await page.locator(".rt-wrap").first().getAttribute("data-block")) !== null;
    if (!block) await expect(page.locator("table.tx-table thead th")).toHaveText(["Saaja tai maksaja", "Summa"]);
    const rowOf = (name: string) => page.locator(DATA_ROW).filter({ has: page.locator(".tx-name", { hasText: new RegExp(`^${name}$`) }) });

    // a closed row holds the payee and the amount: what the bank wrote is not on it
    await expect(page.locator(`${DATA_ROW} .tx-text`)).toHaveCount(0);
    await expect(page.locator(DATA_ROW).filter({ hasText: "Lasku 1234" })).toHaveCount(0);
    const vaasa = rowOf("Esimerkki Vaasa Oy");
    await vaasa.getByRole("button", { name: "Avaa Esimerkki Vaasa Oy: 12 kuukautta" }).click();
    await expect(page.locator(".tx-detail-facts").first()).toContainText("Lasku 1234");
    await expect(page.locator(".tx-detail-facts").first()).toContainText("ESIMERKKI VAASA OY");
    await vaasa.getByRole("button", { name: "Avaa Esimerkki Vaasa Oy: 12 kuukautta" }).click();

    expect(await overflow(page), "sideways scroll").toBeLessThanOrEqual(1);
    expect(await page.locator(".rt-wrap").first().evaluate((el) => el.scrollWidth - el.clientWidth), "the table scrolls inside its card").toBeLessThanOrEqual(1);
    expect(seen.problems).toEqual([]);
    await context.close();
  });
}

test("1280 px: the bar is one line, the histogram is the dark panel and the sums stand under it", async ({ browser }) => {
  const context = await signedIn(browser, 1280, 844);
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto("/#/transactions?period=all");
  const strip = page.getByRole("region", { name: "Rajattujen tapahtumien summat" });
  await expect(strip.locator("dt").first()).toBeVisible();
  const cells = await strip.locator(".tx-totals-kv > div").evaluateAll((els) => els.map((el) => el.getBoundingClientRect()));
  // Menot leads and the other sums stand beside it (the demo data moves money to savings, so Käteen jäi takes Erotus's place)
  await expect(strip.locator(".tx-totals-kv dt")).toHaveText(["Menot", "Tulot", /^(Säästöön siirretty|Otettu säästöistä)$/, "Käteen jäi"]);
  const hist = (await strip.locator(".tx-hist").boundingBox())!;
  const sums = (await strip.locator(".tx-sums").boundingBox())!;
  expect(sums.y, "the sums under the histogram").toBeGreaterThanOrEqual(hist.y + hist.height - 1);
  expect(cells.length, "the sums are cells of the panel").toBeGreaterThan(1);
  expect(new Set(cells.map((cell) => Math.round(cell.y))).size, "the four totals share a row").toBe(1);
  const plot = (await strip.locator(".tx-hist-plot").first().boundingBox())!;
  expect(plot.width, "the chart spans the panel").toBeGreaterThan(hist.width * 0.8);
  // the bar is one line: the search, the period and Suodata share a bottom edge
  const bottoms = await page.locator(".tx-search, .tx-period, .tx-filter-btn").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().bottom)));
  expect(Math.max(...bottoms) - Math.min(...bottoms), `bottom edges ${bottoms.join(", ")}`).toBeLessThanOrEqual(1);
  expect(seen.problems).toEqual([]);
  await context.close();
});

test("390 px: a tap on a row opens it, a second tap closes it, and the chevron opens it once", async ({ browser }) => {
  const context = await signedIn(browser, 390, 844);
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto("/#/transactions?period=all");
  const first = page.locator(DATA_ROW).first();
  await expect(first).toBeVisible();
  await expect(page.locator(".tx-detail-facts")).toHaveCount(0);
  await first.locator(".tx-name").tap();
  await expect(page.locator(".tx-detail-facts").first()).toBeVisible();
  await first.locator(".tx-name").tap();
  await expect(page.locator(".tx-detail-facts")).toHaveCount(0);
  await first.getByRole("button", { name: /: 12 kuukautta$/ }).tap();
  await expect(page.locator(".tx-detail-facts").first()).toBeVisible();
  expect(seen.problems).toEqual([]);
  await context.close();
});

test("390 px: the list opens on the running month, and the x of its chip is a 44 px target that opens the whole history", async ({ browser }) => {
  const context = await signedIn(browser, 390, 844);
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto("/#/transactions");
  const x = page.getByRole("button", { name: "Poista rajaus: Aikaväli" });
  await expect(x).toBeVisible();
  await expect(page.locator(".tx-period .tx-fchip-value")).not.toHaveText("Koko historia");
  // the button is 44 px wide and, with its ::after, 44 px high: a thumb that lands anywhere on the chip's x takes it
  const box = (await x.boundingBox())!;
  const reach = await x.evaluate((el) => parseFloat(getComputedStyle(el, "::after").height));
  expect(box.width, "the x's width").toBeGreaterThanOrEqual(43.5);
  expect(Math.max(box.height, reach), "the x's reach").toBeGreaterThanOrEqual(43.5);
  await x.tap();
  await expect(page).toHaveURL(/#\/transactions\?period=all$/);
  await expect(page.locator(".tx-period .tx-fchip-value")).toHaveText("Koko historia");
  await expect(page.getByRole("button", { name: "Poista rajaus: Aikaväli" })).toHaveCount(0);
  expect(seen.problems).toEqual([]);
  await context.close();
});

test("390 px: far down a long list the Suodata button stands under the last row, covers no row and takes the reader back to the bar", async ({ browser }) => {
  const context = await signedIn(browser, 390, 844);
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto("/#/transactions?period=all");
  await expect(page.locator(DATA_ROW).first()).toBeVisible();
  await expect(page.locator(".tx-shortcut")).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const shortcut = page.locator(".tx-shortcut");
  await expect(shortcut).toBeVisible();
  await expect(shortcut).toHaveText("Suodata");
  const covered = await page.evaluate(() => {
    const at = document.querySelector(".tx-shortcut")!.getBoundingClientRect();
    return Array.from(document.querySelectorAll("table.tx-table tbody tr")).filter((row) => {
      const r = row.getBoundingClientRect();
      return r.height > 0 && Math.min(r.bottom, at.bottom) - Math.max(r.top, at.top) > 1 && Math.min(r.right, at.right) - Math.max(r.left, at.left) > 1;
    }).length;
  });
  expect(covered, "rows under the button").toBe(0);
  await shortcut.tap();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.locator("#tx-bar .tx-filter-btn")).toBeFocused();
  expect(seen.problems).toEqual([]);
  await context.close();
});

test("1280 px: a search being typed takes one place in the history, however many pauses it has", async ({ browser }) => {
  const context = await signedIn(browser, 1280, 900);
  const page = await context.newPage();
  const seen = watch(page);
  await page.goto("/#/transactions?period=all");
  const search = page.getByRole("searchbox", { name: "Hae kauppiasta tai viestiä" });
  await expect(search).toBeVisible();
  await expect(page.locator(DATA_ROW).first()).toBeVisible();
  const before = await page.evaluate(() => history.length);
  const asked = () => new URLSearchParams(page.url().split("?")[1] ?? "").get("q");
  await search.pressSequentially("ka");
  await expect.poll(asked).toBe("ka");
  await expect.poll(() => page.evaluate(() => history.length)).toBe(before + 1);
  // a pause later the rest of the word replaces that place
  await search.pressSequentially("hvi");
  await expect.poll(asked).toBe("kahvi");
  await search.pressSequentially("la");
  await expect.poll(asked).toBe("kahvila");
  expect(await page.evaluate(() => history.length), "history entries added by the whole search").toBe(before + 1);
  // back leaves the search in one step, not one for each pause
  await page.goBack();
  await expect(page).toHaveURL(/#\/transactions\?period=all$/);
  expect(seen.problems).toEqual([]);
  await context.close();
});

test("the enlarged month keeps every change inside its column and the controls inside their switch", async ({ browser }) => {
  const context = await signedIn(browser, 601, 900);
  const page = await context.newPage();
  await page.route("**/api/auth/state", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    if (json.user) json.user.language = "en";
    await route.fulfill({ response, json });
  });
  await page.route(/\/api\/transactions\?/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.against = { inCents: 1_234_567, outCents: 1_234_567, leftCents: -1_234_567, netCents: -1_234_567 };
    await route.fulfill({ response, json });
  });
  await page.goto("/#/transactions");
  await expect(page.locator(".tx-totals-kv .pill").first()).toBeVisible();
  await expect(page.locator(".tx-hist .segmented").first()).toContainText("Income");
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  for (const width of [601, 640, 320, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page), `document at ${width}`).toBeLessThanOrEqual(0);
    const outside = await page.locator(".tx-totals-kv .pill, .tx-hist .segmented button").evaluateAll((els) => els.filter((el) => {
      const row = el.parentElement!.getBoundingClientRect();
      const bounds = el.getBoundingClientRect();
      return bounds.left < row.left - 1 || bounds.right > row.right + 1 || el.scrollWidth > el.clientWidth + 1;
    }).map((el) => el.textContent));
    expect(outside, `at ${width}`).toEqual([]);
  }
  await context.close();
});

test("large text: the category list and selected marker fit without horizontal scrolling", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE, viewport: { width: 390, height: 900 }, bypassCSP: true, hasTouch: true });
  const page = await context.newPage();
  await page.goto("/#/transactions?period=all");
  const row = page.locator(DATA_ROW).filter({ hasNotText: /Omat siirrot|Luottokortin lasku|Luotonnostot/ }).nth(3);
  const merchant = (await row.locator(".tx-name").innerText()).trim();
  const before = (await row.locator(".tx-category .tx-cat-name").innerText()).trim();
  await row.locator(".rt-drill").click();
  await openCategoryPicker(page, merchant, before);
  const list = page.locator(".tx-catlist");
  await expect(list.locator(".tx-catopt-now")).toBeVisible();
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => list.evaluate((el) => {
      const area = el.getBoundingClientRect();
      return area.left >= 0 && area.right <= innerWidth && el.scrollWidth <= el.clientWidth + 1;
    })).toBe(true);
  }
  await context.close();
});
