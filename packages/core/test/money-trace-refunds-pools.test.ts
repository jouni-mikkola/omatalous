/**
 * The money trace of a pool, as in money-trace.test.ts: refunds on every rule, three users and odd cents, two pools,
 * the transfer flag, the conditions of setting the split and a seeded history of 300 rows.
 */
import { describe, expect, it } from "vitest";
import { dayNumber as d } from "../src/dates.ts";
import { type Answer, questionsOf, settle, shareOf, splitOf, type TraceUser } from "../src/money-trace-answers.ts";
import { type Trace, type TraceRow, trace } from "../src/money-trace.ts";
import { AINO, answer, CECILIA, cutOf, expectExact, expectStable, forOne, HALF, left, OWNER_Q, own, payment, replay, row, rowOf, sum, three, two, VILLE } from "./money-trace-helpers.ts";
import { history } from "./money-trace-history.ts";

describe("money both ways: refunds on every rule", () => {
  const funded = [row("aino", "2025-07-01", 10000, own(AINO)), row("ville", "2025-07-01", 10000, payment(VILLE))];

  it("returns more than the purchase held as money back, by the mix of the day before", () => {
    const purchase = row("shop", "2025-07-03", -3000);
    const t = replay([...funded, purchase, row("refund", "2025-07-05", 5000, { from: { refundOf: purchase.key } })]);
    expect(cutOf(t, "shop")).toEqual([1500, 1500, 0]);
    const parts = rowOf(t, "refund").parts;
    expect(parts.filter((p) => p.kind === "refund").map((p) => p.cents)).toEqual([1500, 1500]);
    expect(parts.filter((p) => p.kind === "back").map((p) => p.cents)).toEqual([1000, 1000]);
    expect(sum(parts.map((p) => p.cents))).toBe(5000);
  });

  it("says which purchase a refund gives back, for a row for all, a row for one, and one that is not there", () => {
    const shop = row("shop", "2025-07-03", -3000);
    const gift = row("gift", "2025-07-03", -2000, forOne(AINO));
    const t = replay([
      ...funded,
      shop,
      gift,
      row("r-shop", "2025-07-04", 1000, { from: { refundOf: shop.key } }),
      row("r-gift", "2025-07-04", 500, { from: { refundOf: gift.key } }),
      row("r-none", "2025-07-05", 100, { from: { refundOf: "no such row" } }),
    ]);
    expect(rowOf(t, "r-shop").refundOf).toBe(shop.key);
    expect(rowOf(t, "r-shop").refundFor).toBeUndefined();
    expect(rowOf(t, "r-gift").refundOf).toBe(gift.key);
    expect(rowOf(t, "r-gift").refundFor).toBe(AINO);
    expect(rowOf(t, "r-none").refundOf).toBe("no such row");
    // money back, a deposit and a purchase are not refunds
    for (const label of ["aino", "shop", "gift"]) expect(rowOf(t, label)).not.toHaveProperty("refundOf");
    const back = replay([...funded, row("back", "2025-07-05", 100, { from: "back", group: "g:text:KAUPPA" })]);
    expect(rowOf(back, "back")).not.toHaveProperty("refundOf");
  });

  it("splits a second refund over what the first left", () => {
    const purchase = row("shop", "2025-07-03", -3001);
    const rows = [...funded, purchase, row("r1", "2025-07-04", 1000, { from: { refundOf: purchase.key } }), row("r2", "2025-07-05", 2001, { from: { refundOf: purchase.key } })];
    const t = replay(rows);
    const returned = [AINO, VILLE].map((o) => sum(["r1", "r2"].flatMap((l) => rowOf(t, l).parts.filter((p) => p.owner === o).map((p) => p.cents))));
    expect(returned).toEqual(cutOf(t, "shop").slice(0, 2));
  });

  it("reads a refund booked on its purchase's day right after the purchase", () => {
    const purchase = row("shop", "2025-07-03", -5000);
    const rows = [...funded, row("later", "2025-07-03", -3000), purchase, row("refund", "2025-07-03", 5000, { from: { refundOf: purchase.key } }), row("pay", "2025-07-03", 100, own(AINO))];
    const t = replay(rows);
    expect(t.rows.filter((r) => r.day === d("2025-07-03")).map((r) => r.ids[0])).toEqual(["pay", "shop", "refund", "later"]);
    expect(cutOf(t, "refund")).toEqual(cutOf(t, "shop").slice(0, 2).concat(0));
    expectStable(rows);
  });

  it("returns an opening part as the opening", () => {
    const purchase = row("shop", "2025-07-03", -3000);
    const t = replay([purchase, row("refund", "2025-07-04", 3000, { from: { refundOf: purchase.key } })], 10000);
    expect(rowOf(t, "refund").parts).toEqual([{ owner: "o", kind: "opening", cents: 3000 }]);
    expect(t.lots.map((l) => [l.owner, l.kind, l.tier])).toEqual([["o", "opening", 2], ["o", "opening", 2]]);
    expect(left(t, "o")).toBe(10000);
  });

  it("treats money back into an empty pool as unknown money of its payer", () => {
    const t = replay([row("back", "2025-07-03", 700, { from: "back", group: "g:text:KAUPPA" })]);
    expect(rowOf(t, "back").parts).toEqual([{ owner: "g:text:KAUPPA", kind: "unknown", cents: 700 }]);
    expect(t.lots).toEqual([{ owner: "g:text:KAUPPA", kind: "unknown", cents: 700, tier: 2 }]);
  });

  it("treats a refund whose purchase is not there as money back", () => {
    const t = replay([...funded, row("refund", "2025-07-05", 1000, { from: { refundOf: "no such row" } })]);
    expect(cutOf(t, "refund")).toEqual([500, 500, 0]);
  });

  it("gives money back that same day's mix of the end of the day before", () => {
    const t = replay([...funded, row("big", "2025-07-02", -10000), row("back", "2025-07-02", 400, { from: "back" })]);
    expect(cutOf(t, "back")).toEqual([200, 200, 0]);
  });
});

describe("three users and odd cents", () => {
  const funds = [row("a", "2025-07-01", 10000, own(AINO)), row("v", "2025-07-01", 10000, payment(VILLE)), row("c", "2025-07-01", 10000, payment(CECILIA))];
  const cutThree = (t: Trace, label: string) => [AINO, VILLE, CECILIA].map((o) => sum(rowOf(t, label).parts.filter((p) => p.owner === o).map((p) => p.cents)));

  it("gives the odd cent by the order of the parts and loses none", () => {
    const t = replay([...funds, row("one", "2025-07-02", -1), row("hundred", "2025-07-03", -10000)]);
    // the order of the parts is by user id: Aino, Cecilia, Ville
    expect(cutThree(t, "one")).toEqual([0, 0, 1]);
    expect(cutThree(t, "hundred")).toEqual([3333, 3333, 3334]);
    expect(sum(t.lots.map((l) => l.cents))).toBe(30000 - 1 - 10000);
  });

  it("cuts unknown money over three users at their weights", () => {
    const t = replay([row("oy", "2025-07-01", 10000, { group: OWNER_Q }), row("cost", "2025-07-02", -10000)]);
    const s = settle(t, [answer("all", OWNER_Q)], three);
    expect(cutThree(s, "cost")).toEqual([3333, 3333, 3334]);
    const weighted = settle(t, [answer("all", OWNER_Q)], [{ owner: AINO, weight: 3 }, { owner: VILLE, weight: 2 }, { owner: CECILIA, weight: 0 }]);
    expect(cutThree(weighted, "cost")).toEqual([6000, 4000, 0]);
  });
});

describe("two pools", () => {
  it("cuts a movement to another pool as a transfer and carries its parts", () => {
    const x = replay([row("a", "2025-07-01", 60000, own(AINO)), row("v", "2025-07-01", 40000, payment(VILLE)), row("out", "2025-07-02", -50000, { to: "pool" })]);
    expect(cutOf(x, "out")).toEqual([30000, 20000, 0]);
    expect(rowOf(x, "out").what).toBe("pool");
    expect(shareOf(rowOf(x, "out"), AINO, HALF, () => false)).toEqual({ cents: -25000 - 5000, openCents: 0, transfer: true });
    expect([left(x, AINO), left(x, VILLE)]).toEqual([30000, 20000]);
    const carried = rowOf(x, "out").parts.map((p) => ({ ...p, kind: "pool" as const }));
    const y = replay([row("in", "2025-07-02", 50000, { from: { parts: carried } })]);
    expect(y.lots).toEqual([
      { owner: AINO, kind: "pool", cents: 30000, tier: 1 },
      { owner: VILLE, kind: "pool", cents: 20000, tier: 1 },
    ]);
    expect(shareOf(rowOf(y, "in"), AINO, HALF, () => false)).toEqual({ cents: 30000, openCents: 0, transfer: true });
  });

  it("makes the unknown part of a movement between pools a question of the other pool", () => {
    const t = replay([row("in", "2025-07-02", 50000, { from: { parts: [{ owner: "g:iban:FI0000000002", kind: "pool", cents: 50000 }] } })]);
    expect(questionsOf(t, [])).toHaveLength(1);
    expect(t.lots[0]!.tier).toBe(1);
  });
});

describe("the transfer flag", () => {
  const rows = [
    row("own", "2025-07-01", 5000, own(AINO)),
    row("pay", "2025-07-01", 4000, payment(VILLE)),
    row("shop", "2025-07-02", -1000),
    row("refund", "2025-07-03", 1000, { from: { refundOf: row("shop", "2025-07-02", -1000).key } }),
    row("oy", "2025-07-03", 200, { group: OWNER_Q }),
    row("one", "2025-07-04", -300, forOne(AINO)),
  ];
  it("is true for money in from a person and money out for one, not for a refund, unknown money or a cost", () => {
    const t = replay(rows);
    const flag = (label: string) => shareOf(rowOf(t, label), AINO, HALF, () => false).transfer;
    expect([flag("own"), flag("pay"), flag("shop"), flag("refund"), flag("oy"), flag("one")]).toEqual([true, true, false, false, false, true]);
  });
  it("adds up to the row over the users", () => {
    const t = replay(rows);
    for (const r of t.rows) {
      const a = shareOf(r, AINO, { from: 0, to: 1, of: 2 }, () => false).cents;
      const v = shareOf(r, VILLE, { from: 1, to: 2, of: 2 }, () => false).cents;
      expect(a + v).toBe(r.cents);
    }
  });
});

describe("the conditions of setting the split", () => {
  const window = { from: d("2025-07-01"), to: d("2025-09-30") };
  const jul = (extra: TraceRow[] = [], firstDay = "2025-07-01") => [
    row("in-jul", firstDay, 115000, own(AINO)),
    row("mort-jul", "2025-07-03", -110437),
    row("esim", "2025-07-05", -4563),
    ...extra,
    row("mort-aug", "2025-08-03", -110437),
    row("in-sep", "2025-09-01", 115000, own(AINO)),
    row("mort-sep", "2025-09-03", -110437),
  ];
  const run = (rows: TraceRow[], answers: Answer[] = [], opening = 312045, first = "2025-07-01") => splitOf(replay(rows, opening), answers, two, window) && splitOf(trace(rows, opening, d(first)), answers, two, window);

  it("fails C4 while the opening is unknown and August's mortgage took it", () => {
    const r = run(jul());
    expect([r.c3, r.c4, r.c5]).toEqual([true, false, true]);
  });

  it("fails C5 after the answer: the offer is 100 % and 0 %", () => {
    const r = run(jul(), [answer(AINO)]);
    expect([r.c3, r.c4, r.c5]).toEqual([true, true, false]);
    expect(r.percents).toEqual([
      { owner: AINO, percent: 100 },
      { owner: VILLE, percent: 0 },
    ]);
  });

  it("holds all three when Aino pays in on 1.8. too", () => {
    const r = run(jul([row("in-aug", "2025-08-01", 115000, own(AINO))]));
    expect([r.c3, r.c4, r.c5]).toEqual([true, true, true]);
    expect(r.percents.map((p) => p.percent)).toEqual([100, 0]);
  });

  it("misses C3 by a day: the first row on 2.7.", () => {
    const r = run(jul([row("in-aug", "2025-08-01", 115000, own(AINO))], "2025-07-02"), [], 312045, "2025-07-02");
    expect([r.c3, r.c4, r.c5]).toEqual([false, true, true]);
  });

  it("misses C4 with no cost row in the window", () => {
    const rows = [row("in", "2025-07-01", 100000, own(AINO)), row("one", "2025-07-10", -1000, forOne(AINO)), row("outside", "2025-10-03", -1000)];
    const r = splitOf(trace(rows, 0, d("2025-07-01")), [], two, window);
    expect([r.c3, r.c4, r.c5]).toEqual([true, false, true]);
  });

  it("misses C4 with En tiedä and keeps C5, since nothing was relabelled", () => {
    const r = run(jul(), [answer("none")]);
    expect([r.c4, r.c5]).toEqual([false, true]);
  });

  it("misses C5 only for an answer that reaches a row of the window", () => {
    const rows = [row("in", "2025-07-01", 115000, own(AINO)), row("mort", "2025-07-03", -110437), row("late", "2025-10-03", -9000), row("cost", "2025-07-04", -4000)];
    const r = splitOf(trace(rows, 5000, d("2025-07-01")), [answer(AINO)], two, window);
    expect([r.c4, r.c5]).toEqual([true, true]);
    const hit = splitOf(trace([row("in", "2025-07-01", 1000, own(AINO)), row("big", "2025-07-03", -4000)], 5000, d("2025-07-01")), [answer(AINO)], two, window);
    expect([hit.c4, hit.c5]).toEqual([true, false]);
  });

  it("states the traced split in whole percents that add up to 100", () => {
    const r = run(jul(), [answer("all")]);
    expect(r.percents).toEqual([
      { owner: AINO, percent: 84 },
      { owner: VILLE, percent: 16 },
    ]);
    expect(sum(r.percents.map((p) => p.percent))).toBe(100);
  });

  it("leaves a pending row of the window out", () => {
    const r = run(jul([row("wait", "2025-07-20", -5000, { pending: true })]), [answer(AINO)]);
    expect(r.percents.map((p) => p.percent)).toEqual([100, 0]);
  });
});

describe("a seeded history of 300 rows", () => {
  it.each([
    [1, [AINO, VILLE], 0],
    [2, [AINO, VILLE], 400000],
    [3, [AINO, VILLE, CECILIA], -150000],
    [4, [AINO, VILLE, CECILIA], 90000],
    [5, [AINO, VILLE], -25000],
  ] as const)("keeps the three invariants, seed %i", (seed, owners, opening) => {
    const rows = history(seed, owners, 300);
    const t = replay(rows, opening);
    expect(t.rows).toHaveLength(300);
    expect(t.rows.some((r) => r.parts.some((p) => p.kind === "refund"))).toBe(true);
  }, 60000);

  it("passes other members' money in some of the seeded histories", () => {
    const passed = [1, 2, 3, 4, 5].map((seed) => trace(history(seed, [AINO, VILLE], 300), 0, d("2025-01-01")).rows.some((r) => r.parts.some((p) => p.passed)));
    expect(passed.some(Boolean)).toBe(true);
  });

  it.each([
    [11, [AINO, VILLE], 100000],
    [12, [AINO, VILLE, CECILIA], -60000],
  ] as const)("changes no part that did not belong to the group, seed %i", (seed, owners, opening) => {
    const users = owners.map((owner): TraceUser => ({ owner, weight: 1 }));
    const raw = replay(history(seed, owners, 300), opening);
    const keys = [...raw.groups.map((g) => g.key), "o"];
    expect(keys.length).toBeGreaterThan(1);
    for (const key of keys) {
      for (const owner of [AINO, VILLE, "all", "none"]) {
        const settled = settle(raw, [answer(owner, key)], users);
        expect(settled.rows.map((r) => r.key)).toEqual(raw.rows.map((r) => r.key));
        expect(settled.creditCents).toBe(raw.creditCents);
        expect(sum(settled.lots.map((l) => l.cents))).toBe(sum(raw.lots.map((l) => l.cents)));
        raw.rows.forEach((before, i) => {
          const after = settled.rows[i]!.parts;
          let at = 0;
          for (const p of before.parts) {
            if (p.owner !== key) {
              expect(after[at]).toEqual(p);
              at++;
              continue;
            }
            let given = 0;
            while (given < p.cents) given += after[at++]!.cents;
            expect(given).toBe(p.cents);
          }
          expect(at).toBe(after.length);
        });
      }
    }
  }, 120000);

  it("gives one answer for 100 shuffles", () => expectStable(history(7, [AINO, VILLE, CECILIA], 300), 50000), 60000);

  // the time of this is in money-trace.perf.test.ts
  it("traces 5 000 rows exactly", () => {
    const rows = history(9, [AINO, VILLE], 5000);
    expectExact(trace(rows, 0, rows[0]!.day), rows, 0);
  });
});
