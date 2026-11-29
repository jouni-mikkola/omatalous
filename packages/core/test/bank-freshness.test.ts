import { describe, expect, it } from "vitest";
import { bankFreshness, type FreshnessAccount, longestSyncGapMs, needsPerson } from "../src/bank-freshness.ts";

const NOW = Date.parse("2026-10-09T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW - h * 3600_000).toISOString();
const account = (id: string, ageHours: number, extra: Partial<FreshnessAccount> = {}): FreshnessAccount => ({
  id,
  name: id,
  lastSyncedAt: hoursAgo(ageHours),
  shared: false,
  consentEnded: false,
  daysLeft: 60,
  problem: null,
  ...extra,
});

describe("longest gap between sync hours", () => {
  it("is the widest gap round the clock, a day with fewer than two hours", () => {
    expect(longestSyncGapMs([6, 18])).toBe(12 * 3600_000);
    expect(longestSyncGapMs([0, 6, 8, 18])).toBe(10 * 3600_000);
    expect(longestSyncGapMs([6])).toBe(24 * 3600_000);
    expect(longestSyncGapMs([])).toBe(24 * 3600_000);
  });
});

describe("bank freshness", () => {
  it.each([
    [1, "current"],
    [14, "current"], // gap 12 h plus 2 h
    [14.5, "late"],
    [36, "late"],
    [37, "action"],
  ])("an account %s h old is %s", (age, state) => {
    expect(bankFreshness([account("a", age)], [6, 18], NOW)?.state).toBe(state);
  });

  it("is decided by the oldest account, and names it", () => {
    const f = bankFreshness([account("new", 1), account("old", 20), account("mid", 5)], [6, 18], NOW)!;
    expect(f.state).toBe("late");
    expect(f.oldest.id).toBe("old");
    expect(f.ageMs).toBe(20 * 3600_000);
    expect(f.accounts.map((a) => [a.id, a.state])).toEqual([["old", "late"], ["mid", "current"], ["new", "current"]]);
  });

  it("needs the person when a consent ended or ends within 30 days, or an account is not linked", () => {
    expect(bankFreshness([account("a", 1, { consentEnded: true })], [6, 18], NOW)?.state).toBe("action");
    expect(bankFreshness([account("a", 1, { daysLeft: 30 })], [6, 18], NOW)?.state).toBe("action");
    expect(bankFreshness([account("a", 1, { daysLeft: 31 })], [6, 18], NOW)?.state).toBe("current");
    expect(bankFreshness([account("a", 1, { problem: "not_linked" })], [6, 18], NOW)?.state).toBe("action");
    expect(bankFreshness([account("a", 1, { problem: "failed" })], [6, 18], NOW)?.state).toBe("current");
  });

  it("leaves out of needsPerson an account of the viewer whose consent speaks for it, not another bank's or a shared one", () => {
    const f = bankFreshness([account("ending", 100, { daysLeft: 10 }), account("shared", 60, { shared: true, consentEnded: true }), account("plain", 50)], [6, 18], NOW)!;
    expect(f.accounts.map((a) => [a.id, a.covered])).toEqual([["ending", true], ["shared", false], ["plain", false]]);
    expect(needsPerson(f)?.id).toBe("shared");
    expect(needsPerson(bankFreshness([account("ending", 100, { daysLeft: 10 })], [6, 18], NOW)!)).toBeNull();
    // a consent that was replaced and left the account behind asks nothing itself, so the fetch item stays
    expect(needsPerson(bankFreshness([account("left", 100, { consentEnded: true, leftOut: true })], [6, 18], NOW)!)?.id).toBe("left");
  });

  it("includes a shared account, and has nothing to say without an account", () => {
    expect(bankFreshness([account("s", 40, { shared: true })], [6, 18], NOW)).toMatchObject({ state: "action", oldest: { shared: true } });
    expect(bankFreshness([], [6, 18], NOW)).toBeNull();
  });
});
