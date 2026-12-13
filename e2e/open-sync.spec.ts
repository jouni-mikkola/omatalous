import { expect, type Page, test } from "@playwright/test";
import { join } from "node:path";
import { fakeBank, linkFakeBank, makeMember, overflow, removeMember, waitForSync, watch } from "./helpers.ts";

// The page asks the server to fetch rows when it is opened (POST /api/sync/open) and says how fresh they are. The route is
// answered here, one answer after another, so the page is tested whatever the bank state of the server; the last case uses the real route.
// What it says sits in the foot of the page. Only a failed fetch rises to the top, in a Notice.
const STATE = join(process.env.E2E_DIR ?? ".", "admin-state.json");

type Answer = { state: string; lastAt: string | null; inserted: number; nextAt: string | null };
/** The browser shows times in the zone of the config (`timezoneId`), so "today at h.mm" is that zone's, whatever the runner's own zone is. */
const ZONE = "Europe/Helsinki";
const today = (h: number, m: number) => {
  const [y, mo, d] = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(new Date()).split("-").map(Number);
  const guess = Date.UTC(y!, mo! - 1, d!, h, m);
  const p: Record<string, number> = {};
  for (const x of new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(guess)) p[x.type] = Number(x.value);
  // the zone's clock at `guess` is ahead of UTC by its offset; the instant it reads h.mm is that much earlier
  return new Date(guess - (Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!) - guess)).toISOString();
};
const failed: Answer = { state: "failed", lastAt: today(6, 2), inserted: 0, nextAt: null };
const running: Answer = { state: "running", lastAt: null, inserted: 0, nextAt: null };
const limited: Answer = { state: "limited", lastAt: today(6, 2), inserted: 0, nextAt: today(18, 0) };
const fresh = (inserted: number): Answer => ({ state: "fresh", lastAt: today(18, 42), inserted, nextAt: null });

/** Answers the route with the given answers in turn (the last one repeats), or with 404; `asked.n` counts the calls. */
async function mockOpen(page: Page, answers: Answer[] | 404) {
  const asked = { n: 0 };
  await page.route("**/api/sync/open", async (route) => {
    const i = asked.n++;
    if (answers === 404) return route.fulfill({ status: 404, json: { error: "not found" } });
    await route.fulfill({ json: answers[Math.min(i, answers.length - 1)] });
  });
  return asked;
}

/** The requests of one data route of the open page (Yhteenveto). */
function countDashboard(page: Page) {
  const seen = { n: 0 };
  page.on("request", (r) => {
    if (/\/api\/dashboard/.test(r.url())) seen.n++;
  });
  return seen;
}

test("running twice and then fresh with new rows: the foot follows and the open page asks its data again", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE });
  const page = await context.newPage();
  const seen = watch(page);
  const asked = await mockOpen(page, [running, running, fresh(2)]);
  const data = countDashboard(page);
  await page.goto("/#/overview");
  const line = page.locator(".sheet-foot");
  await expect(line).toContainText("Haetaan tapahtumia pankista…");
  await expect(page.getByText("Ladataan…")).toHaveCount(0, { timeout: 15_000 });
  const first = data.n;
  // the third answer is the fresh one: a fetch that went well leaves the foot with no sentence of it
  await expect.poll(() => asked.n, { timeout: 15_000 }).toBe(3);
  await expect(line.locator("[aria-live]")).toHaveCount(0, { timeout: 15_000 });
  await expect(line).not.toContainText("Päivitetty");
  await expect(page.locator(".notice", { hasText: "ei saatu haettua" })).toHaveCount(0);
  expect(asked.n).toBe(3);
  expect(first).toBeGreaterThan(0);
  await expect.poll(() => data.n, { timeout: 10_000 }).toBeGreaterThan(first);
  await expect(page.locator(".notice", { hasText: "Uusia tapahtumia" })).toHaveCount(0);
  expect(seen.problems).toEqual([]);
  await context.close();
});

test("with the focus in a form field the page is not drawn again: a notice offers it", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE });
  const page = await context.newPage();
  const asked = await mockOpen(page, [running, fresh(2)]);
  const data = countDashboard(page);
  // the first call is held until a field has the focus, so the new rows arrive under the user's hands
  let release: () => void = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/api/sync/open", async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/#/overview");
  // the page is drawn before its loading line can be gone: an app that has not started yet shows neither
  await expect(page.locator(".sheet")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Ladataan…")).toHaveCount(0, { timeout: 15_000 });
  await page.evaluate(() => {
    const field = document.createElement("input");
    field.id = "typed";
    document.querySelector(".sheet")!.appendChild(field);
    field.focus();
  });
  const before = data.n;
  release();
  const notice = page.locator(".notice", { hasText: "2 uutta tapahtumaa." });
  await expect(notice).toBeVisible({ timeout: 15_000 });
  expect(asked.n).toBe(2);
  await expect(page.locator("#typed")).toBeFocused();
  expect(data.n).toBe(before);
  await notice.getByRole("button", { name: "Näytä" }).click();
  await expect(notice).toHaveCount(0);
  await expect(page.locator("#typed")).toHaveCount(0);
  await expect.poll(() => data.n).toBeGreaterThan(before);
  await context.close();
});

test("the bank's limit: the foot has both times and the page asks once", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE });
  const page = await context.newPage();
  const asked = await mockOpen(page, [limited]);
  await page.goto("/#/overview");
  await expect(page.locator(".sheet-foot")).toContainText(/Pankki sallii seuraavan haun \d{1,2}\.\d{1,2}\. klo 18\.00/);
  await expect(page.locator(".notice", { hasText: "ei saatu haettua" })).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  expect(asked.n).toBe(1);
  await context.close();
});

test("a failed fetch is the one thing that rises to the top: a Notice, and the foot says nothing of it", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE });
  const page = await context.newPage();
  await mockOpen(page, [failed]);
  await page.goto("/#/overview");
  const notice = page.locator('.notice[data-tone="warning"]', { hasText: "Pankkihaku epäonnistui." });
  await expect(notice).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".sheet-foot")).not.toContainText("Päivitetty");
  await context.close();
});

test("old data is one notice with the account and its age, and a consent notice of its own connection speaks for it", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE });
  const page = await context.newPage();
  await mockOpen(page, [fresh(0)]);
  let shared = false;
  let covered = false;
  const lastSyncedAt = new Date(Date.now() - 8 * 86_400_000).toISOString();
  await page.route("**/api/meta", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const account = { id: "mock-account", name: "Käyttötili", shared, covered, state: "action", lastSyncedAt, ageMs: 8 * 86_400_000 };
    const accounts = shared ? Array.from({ length: 16 }, (_, i) => ({ ...account, id: `mock-${i}`, name: i ? `Tili ${i}` : account.name })) : [account];
    await route.fulfill({ response, json: { ...body, freshness: { state: "action", ageMs: account.ageMs, gapMs: 12 * 3600_000, oldest: accounts[0], accounts } } });
  });
  await page.goto("/#/overview");
  const old = page.locator(".notice", { hasText: "vanhoja" });
  await expect(old).toHaveCount(1, { timeout: 15_000 });
  await expect(old.locator("strong")).toHaveText("Käyttötili");
  await expect(old).toContainText("Tiedot ovat 8 päivää vanhoja.");
  await expect(old.getByRole("link", { name: "Yhdistä uudelleen" })).toBeVisible();
  const banks = page.getByRole("button", { name: "Pankit", exact: true });
  await expect(page.locator(".front")).not.toContainText("Päivitetty");
  await banks.click();
  const updates = page.getByRole("dialog", { name: "Tilien päivitykset" });
  await expect(updates.getByRole("rowheader", { name: "Käyttötili Tarkista yhteys" })).toBeVisible();
  await expect(updates.locator("time")).toHaveAttribute("datetime", lastSyncedAt);
  await expect(updates.getByRole("link", { name: "Pankit ja tilit" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(banks).toBeFocused();
  covered = true;
  await page.reload();
  await expect(banks).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".notice", { hasText: "vanhoja" })).toHaveCount(0);
  covered = false;
  shared = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  const warning = page.locator(".notice", { hasText: "Pyydä tilin jakajaa" });
  await expect(warning.locator("strong")).toHaveText("Käyttötili");
  await expect(warning.locator("button, a")).toHaveCount(0);
  await banks.click();
  await expect(updates.getByText("Jaettu sinulle")).toHaveCount(16);
  await expect(updates.getByText("Jakaja voi päivittää")).toHaveCount(16);
  await expect(updates.getByRole("link")).toHaveCount(0);
  expect(await updates.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await updates.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  const close = updates.getByRole("button", { name: "Sulje" });
  await expect.poll(() => close.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
  })).toBe(true);
  await close.click();
  await expect(banks).toBeFocused();
  await context.close();
});

test("an older server answers 404: no foot sentence, no error, one request", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE });
  const page = await context.newPage();
  const asked = await mockOpen(page, 404);
  await page.goto("/#/overview");
  await expect(page.getByText("Ladataan…")).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator(".sheet-foot")).not.toContainText("Päivitetty");
  await expect(page.locator('.notice[data-tone="warning"]')).toHaveCount(0);
  await page.waitForLoadState("networkidle");
  expect(asked.n).toBe(1);
  await context.close();
});

test("on a phone the limit sentence in the foot wraps and the page does not scroll sideways", async ({ browser }) => {
  const context = await browser.newContext({ storageState: STATE, viewport: { width: 390, height: 800 } });
  const page = await context.newPage();
  await mockOpen(page, [limited]);
  await page.goto("/#/overview");
  await expect(page.locator(".sheet-foot")).toContainText("Pankki sallii seuraavan haun");
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await context.close();
});

test("on the real route the foot is quiet for a member with a fresh link and for a member with no connection", async ({ browser }) => {
  const linked = await makeMember(browser, "avaus-yhdistetty");
  const bare = await makeMember(browser, "avaus-yhdistamaton");
  try {
    const context = await browser.newContext({ storageState: linked.state });
    const page = await context.newPage();
    await linkFakeBank(page);
    await waitForSync(context);
    await page.goto("/#/overview");
    const opened = page.waitForResponse((r) => r.url().endsWith("/api/sync/open"));
    await page.reload();
    expect(((await (await opened).json()) as { state: string }).state).toBe("fresh");
    await expect(page.getByText("Ladataan…")).toHaveCount(0, { timeout: 15_000 });
    await expect(page.locator(".sheet-foot [aria-live]")).toHaveCount(0);
    await context.close();

    const other = await browser.newContext({ storageState: bare.state });
    const empty = await other.newPage();
    await empty.goto("/#/overview");
    await expect(empty.getByText("Ladataan…")).toHaveCount(0, { timeout: 15_000 });
    await empty.waitForLoadState("networkidle");
    await expect(empty.locator(".sheet-foot")).not.toContainText("Päivitetty");
    await other.close();
  } finally {
    await removeMember(browser, linked.id);
    await removeMember(browser, bare.id);
  }
});

test("opening and reloading with rows fresher than the sync hours allow makes no call to the bank", async ({ browser }) => {
  const member = await makeMember(browser, "avaus-ei-hae");
  try {
    const context = await browser.newContext({ storageState: member.state });
    const page = await context.newPage();
    await linkFakeBank(page);
    await waitForSync(context);
    const runs = async () => ((await (await context.request.get("/api/sync/runs")).json()).runs as unknown[]).length;
    const balanceCalls = async () => ((await (await fetch(`${fakeBank().url}/fake/balance-calls`)).json()) as { calls: number }).calls;
    const before = { calls: await balanceCalls(), runs: await runs() };

    await page.goto("/#/overview");
    for (let i = 0; i < 2; i++) await page.reload();
    const opened = page.waitForResponse((r) => r.url().endsWith("/api/sync/open"));
    await page.reload();
    // the open answer is in and the stored figures are on the page without waiting for the bank
    expect(((await (await opened).json()) as { state: string }).state).toBe("fresh");
    await expect(page.getByText("Ladataan…")).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByText("Haetaan tapahtumia pankista…")).toHaveCount(0);
    await page.waitForLoadState("networkidle");
    expect({ calls: await balanceCalls(), runs: await runs() }).toEqual(before);
    await context.close();
  } finally {
    await removeMember(browser, member.id);
  }
});
