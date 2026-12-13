import { describe, expect, it } from "vitest";
import type { BankFreshness } from "@banking/core";
import { footText, freshnessNotice, type OpenSync, shouldAsk } from "../src/open-sync.ts";

// the clock of the instance (Europe/Helsinki, +03:00 until 25.10.), not the machine's
const stamped = (day: number, h: number, min: number) => `2026-10-${String(day).padStart(2, "0")}T${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}:00+03:00`;
const NOW = new Date(stamped(13, 20, 0));
const at = (day: number, h: number, min: number) => new Date(stamped(day, h, min)).toISOString();
const answer = (o: Partial<OpenSync>): OpenSync => ({ state: "fresh", lastAt: null, inserted: 0, nextAt: null, ...o });

describe("the foot of the page", () => {
  it("a fetch that went well says nothing: no line of when the rows were updated", () => {
    expect(footText(answer({ state: "fresh", lastAt: at(13, 18, 42) }), NOW)).toBeNull();
    expect(footText(answer({ state: "fresh", lastAt: at(12, 18, 2), inserted: 4 }), NOW)).toBeNull();
  });

  it("running and limited say their sentence, the limit without a time of the last fetch", () => {
    expect(footText(answer({ state: "running" }), NOW)).toBe("Haetaan tapahtumia pankista…");
    expect(footText(answer({ state: "limited", lastAt: at(13, 6, 2), nextAt: at(13, 18, 0) }), NOW)).toBe("Pankki sallii seuraavan haun 13.10. klo 18.00");
    expect(footText(answer({ state: "limited", lastAt: at(12, 18, 2) }), NOW)).toBe("Pankki ei salli uutta hakua vielä");
  });

  it("a half fetch, a failed fetch, no bank connection and no answer leave the foot empty", () => {
    expect(footText(answer({ state: "partial", lastAt: at(13, 18, 42) }), NOW)).toBeNull();
    expect(footText(answer({ state: "failed", lastAt: at(13, 6, 2) }), NOW)).toBeNull();
    expect(footText(answer({ state: "none" }), NOW)).toBeNull();
    expect(footText(null, NOW)).toBeNull();
  });
});

const HOUR = 3600_000;
const account = (name: string, ageMs: number, state: "current" | "late" | "action", covered = false, bankAsks = false) => ({ id: name, name, shared: false, covered, bankAsks, state, lastSyncedAt: new Date(NOW.getTime() - ageMs).toISOString(), ageMs });
const freshness = (...accounts: ReturnType<typeof account>[]): BankFreshness => {
  const sorted = [...accounts].sort((x, y) => y.ageMs - x.ageMs);
  const state = sorted.some((a) => a.state === "action") ? "action" : sorted.some((a) => a.state === "late") ? "late" : "current";
  return { state, ageMs: sorted[0]!.ageMs, gapMs: 12 * HOUR, oldest: sorted[0]!, accounts: sorted };
};

describe("the one notice about old data", () => {
  it("current data adds no line to the page", () => {
    const f = freshness(account("Tili", 2 * HOUR, "current"), account("Käyttö", 5 * HOUR + 40 * 60_000, "current"));
    expect(freshnessNotice(f, answer({ state: "fresh" }))).toBeNull();
  });

  it("late gives the age of the oldest account, and Hae nyt is left to the page unless the bank's limit holds", () => {
    const f = freshness(account("Tili", 2 * HOUR, "current"), account("Käyttö", 15 * HOUR, "late"));
    expect(freshnessNotice(f, answer({ state: "fresh" }))).toEqual({ kind: "late", name: "Käyttö", text: "Tiedot ovat 15 tuntia vanhoja.", limited: false });
    expect(freshnessNotice(f, answer({ state: "limited" }))?.limited).toBe(true);
  });

  it("cannot fetch or renew the connection of a member who shared an account", () => {
    const shared = { ...account("Yhteinen", 15 * HOUR, "late"), shared: true };
    expect(freshnessNotice(freshness(shared), null)).toMatchObject({ kind: "shared", name: "Yhteinen", text: "Jaetun tilin päivitys viivästyy." });
    expect(freshnessNotice(freshness({ ...shared, state: "action" }), null)).toMatchObject({ kind: "shared", name: "Yhteinen", text: "Pyydä tilin jakajaa tarkistamaan pankkiyhteys." });
  });

  it("action names the account and its age", () => {
    const f = freshness(account("Tili", 2 * HOUR, "current"), account("Käyttö", 8 * 24 * HOUR, "action"));
    expect(freshnessNotice(f, answer({ state: "fresh" }))).toMatchObject({ kind: "action", name: "Käyttö", text: "Tiedot ovat 8 päivää vanhoja." });
  });

  it("action names the way out when the bank itself asks the person", () => {
    const f = freshness(account("Käyttö", 3 * 24 * HOUR, "action", false, true));
    expect(freshnessNotice(f, answer({ state: "fresh" }))?.text).toBe("Vahvista tilin käyttö pankissasi.");
  });

  it("an account a consent notice speaks for gives no action notice, but another bank's old account still does", () => {
    const covered = account("A", 9 * 24 * HOUR, "action", true);
    expect(freshnessNotice(freshness(covered), answer({ state: "fresh" }))).toBeNull();
    expect(freshnessNotice(freshness(covered, account("B", 8 * 24 * HOUR, "action")), answer({ state: "fresh" }))).toMatchObject({ kind: "action", name: "B" });
  });

  it("an ok or partial run does not clear an account that is still old", () => {
    const f = freshness(account("Tili", HOUR, "current"), account("Käyttö", 15 * HOUR, "late"));
    for (const state of ["fresh", "partial"] as const) expect(freshnessNotice(f, answer({ state, lastAt: at(13, 19, 0) })), state).not.toBeNull();
  });

  it("a failed fetch with no fetched account is told; with no answer nothing is", () => {
    expect(freshnessNotice(null, answer({ state: "failed" }))).toMatchObject({ kind: "late", text: "Pankkihaku epäonnistui." });
    expect(freshnessNotice(null, answer({ state: "fresh" }))).toBeNull();
    expect(freshnessNotice(null, null)).toBeNull();
  });

  it("the age is in hours up to two days and then in days", () => {
    const line = (age: number) => freshnessNotice(freshness(account("Tili", age, "action")), null)?.text;
    expect(line(HOUR / 2)).toBe("Tiedot ovat alle tunnin vanhoja.");
    expect(line(HOUR + 5)).toBe("Tiedot ovat tunnin vanhoja.");
    expect(line(14 * HOUR + 5)).toBe("Tiedot ovat 14 tuntia vanhoja.");
    expect(line(47 * HOUR)).toBe("Tiedot ovat 47 tuntia vanhoja.");
    expect(line(72 * HOUR)).toBe("Tiedot ovat 3 päivää vanhoja.");
  });
});

describe("when the page asks", () => {
  it("never asked: ask; 59 s: wait; 60 s: ask", () => {
    expect(shouldAsk(null, 1_000_000)).toBe(true);
    expect(shouldAsk(1_000_000, 1_059_000)).toBe(false);
    expect(shouldAsk(1_000_000, 1_060_000)).toBe(true);
  });
});
