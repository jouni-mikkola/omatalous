import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FirstFetch, fetchLines } from "../src/components/home/FirstFetch.tsx";
import { EmptyStart, firstRunSteps } from "../src/components/EmptyStart.tsx";
import { firstFetchFailed, rowsSoFar } from "../src/first-fetch.ts";
import type { Account, Connection, SyncRun } from "../src/types.ts";

const conn = (id: string, institution = "Nordea", state: Connection["state"] = "active") => ({ id, institution, state, createdAt: "2026-10-08T09:00:00.000Z" }) as Connection;
const acc = (connectionId: string, lastSyncedAt: string | null = null) => ({ connectionId, lastSyncedAt, problem: null }) as unknown as Account;

describe("a first fetch that fails", () => {
  const ended = (status: SyncRun["status"], startedAt = "2026-10-08T09:10:00.000Z") => ({ status, startedAt, finishedAt: "2026-10-08T09:30:00.000Z", fetched: 0, message: "Pankkisovellus ei kelpaa." }) as SyncRun;
  it("is a failure only when the run ended badly after the consent and none of its accounts was ever fetched", () => {
    expect(firstFetchFailed([conn("a")], [acc("a")], ended("failed"))).toBe(true);
    expect(firstFetchFailed([conn("a")], [acc("a")], ended("partial"))).toBe(true);
    expect(firstFetchFailed([conn("a")], [], ended("failed"))).toBe(true);
    expect(firstFetchFailed([conn("a")], [acc("a")], ended("ok"))).toBe(false);
    expect(firstFetchFailed([conn("a")], [acc("a")], { status: "failed", startedAt: "2026-10-08T09:10:00.000Z", finishedAt: null })).toBe(false);
    expect(firstFetchFailed([conn("a")], [acc("a", "2026-10-08T09:20:00.000Z")], ended("failed"))).toBe(false);
    expect(firstFetchFailed([conn("a", "Nordea", "lapsed")], [acc("a")], ended("failed"))).toBe(false);
    expect(firstFetchFailed([conn("a")], [acc("a")], null)).toBe(false);
    // a run that started before the consent is not its run
    expect(firstFetchFailed([conn("a")], [acc("a")], ended("failed", "2026-10-08T08:00:00.000Z"))).toBe(false);
    // a partial run caused by a bank whose data is in does not fail the other bank's consent that has data too
    expect(firstFetchFailed([conn("a"), conn("b")], [acc("a", "2026-10-08T09:20:00.000Z"), acc("b", "2026-10-08T09:20:00.000Z")], ended("partial"))).toBe(false);
  });

  it("shows the message and the way to Pankit ja tilit instead of the waiting text", () => {
    const meta = { connections: [conn("a")], accounts: [acc("a")], lastSync: ended("failed") };
    const card = renderToStaticMarkup(createElement(FirstFetch, { meta }));
    expect(card).toContain("Pankkisovellus ei kelpaa.");
    expect(card.match(/role="alert"/g)).toHaveLength(1);
    expect(card).toContain("Avaa Pankit ja tilit");
    expect(card).not.toContain("Haetaan tilejä");
    const empty = renderToStaticMarkup(createElement(EmptyStart, { onDemo: async () => {}, meta: { ...meta, bank: { source: "app" }, householdHasAccounts: false } as never }));
    expect(empty).toContain("Pankkisovellus ei kelpaa.");
    expect(empty).toContain("Avaa Pankit ja tilit");
    expect(empty).not.toContain("Sivut täyttyvät");
    expect(empty).not.toContain("empty-steps");
    expect(renderToStaticMarkup(createElement(EmptyStart, { guide: true, onDemo: async () => {}, meta: { ...meta, bank: { source: "app" }, householdHasAccounts: false } as never }))).toContain("empty-steps");
    expect(firstRunSteps({ ...meta, bank: { source: "app" } } as never, true, true).find((s) => s.id === "fetch")?.done).toBe(false);
  });
});

describe("the front page after a bank is linked", () => {
  it("names each bank that has not answered and what it waits for", () => {
    const meta = { connections: [conn("a"), conn("b", "OP"), conn("c", "S-Pankki")], accounts: [acc("a"), acc("a"), acc("b", "2026-10-08T09:30:00.000Z")] };
    expect(fetchLines(meta)).toEqual([
      { id: "a", bank: "Nordea", text: "2 tiliä odottaa hakua" },
      { id: "c", bank: "S-Pankki", text: "Haetaan tilejä" },
    ]);
  });

  it("is drawn while a fetch is open and not once every account has an answer", () => {
    const waiting = renderToStaticMarkup(createElement(FirstFetch, { meta: { connections: [conn("a")], accounts: [] } }));
    expect(waiting).toContain("Ensimmäinen haku on kesken");
    expect(waiting).toContain("<b>Nordea</b><span>Haetaan tilejä</span>");
    const done = renderToStaticMarkup(createElement(FirstFetch, { meta: { connections: [conn("a")], accounts: [acc("a", "2026-10-08T09:30:00.000Z")] } }));
    expect(done).toBe("");
  });

  it("says how many rows have come while the fetch runs, and nothing of rows when none runs", () => {
    const run = (status: SyncRun["status"], fetched: number) => ({ status, fetched }) as SyncRun;
    expect(rowsSoFar(run("running", 1234))).toBe(1234);
    expect(rowsSoFar(run("running", 0))).toBe(0);
    expect(rowsSoFar(run("ok", 1234))).toBeNull();
    expect(rowsSoFar(null)).toBeNull();
    const waiting = { connections: [conn("a")], accounts: [acc("a")] };
    const running = renderToStaticMarkup(createElement(FirstFetch, { meta: { ...waiting, lastSync: run("running", 1234) } }));
    expect(running.replace(/\s/g, " ")).toContain("1 234 tapahtumaa");
    expect(running).toContain('<progress aria-label="Haetaan tapahtumia"');
    expect(renderToStaticMarkup(createElement(FirstFetch, { meta: { ...waiting, lastSync: run("running", 1) } }))).toContain("1 tapahtuma</strong>");
    expect(running).not.toContain("voit sulkea");
    const empty = renderToStaticMarkup(createElement(EmptyStart, { onDemo: async () => {}, meta: { ...waiting, lastSync: run("running", 1234), bank: { source: "app" }, householdHasAccounts: false } as never }));
    expect(empty.replace(/\s/g, " ")).toContain("1 234 tapahtumaa");
    for (const lastSync of [run("failed", 12), null]) expect(renderToStaticMarkup(createElement(FirstFetch, { meta: { ...waiting, lastSync } }))).not.toContain("Haetaan tapahtumia");
    // every account has its answer: the card is gone, whatever the run says
    expect(renderToStaticMarkup(createElement(FirstFetch, { meta: { connections: [conn("a")], accounts: [acc("a", "2026-10-08T09:30:00.000Z")], lastSync: run("running", 5) } }))).toBe("");
  });
});
