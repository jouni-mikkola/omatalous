/**
 * The money trace of a pool: whose money paid every row. The replays are the household's own cases to the cent; after
 * every booked row the parts add up to the row, the lots less the open credit are what the account holds, and no
 * lot is below zero.
 */
import { describe, expect, it } from "vitest";
import { dayNumber as d } from "../src/dates.ts";
import { openOf, questionsOf, settle, shareOf, withOpeningDefault } from "../src/money-trace-answers.ts";
import { ASK_LIMIT, TRACE_PAIR_DAYS, TRACE_VERSION, type TraceRow, trace } from "../src/money-trace.ts";
import { AINO, answer, cutOf, expectStable, forOne, HALF, left, OWNER_Q, own, passedOf, payment, replay, row, rowOf, sum, two, VILLE } from "./money-trace-helpers.ts";

describe("constants", () => {
  it("states the asking sum, the days of a pair and a version", () => {
    expect(ASK_LIMIT).toBe(10000);
    expect(TRACE_PAIR_DAYS).toBe(3);
    expect(TRACE_VERSION).toBeGreaterThan(0);
  });
});

describe("one funds: the old balance has an owner or not", () => {
  const rows = [
    row("in-jul", "2025-07-01", 115000, own(AINO)),
    row("mort-jul", "2025-07-03", -110437),
    row("esim", "2025-07-05", -4563),
    row("mort-aug", "2025-08-03", -110437),
    row("in-sep", "2025-09-01", 115000, own(AINO)),
    row("mort-sep", "2025-09-03", -110437),
  ];
  const raw = replay(rows, 312045);

  it.each([
    ["no answer", [], [0, 0, 110437], true],
    ["Aino", [answer(AINO)], [110437, 0, 0], false],
    ["Ville", [answer(VILLE)], [0, 110437, 0], false],
    ["Yhteistä", [answer("all")], [55219, 55218, 0], false],
    ["En tiedä", [answer("none")], [0, 0, 110437], false],
  ] as const)("August's mortgage with %s", (_name, answers, expected, open) => {
    const t = settle(raw, answers, two);
    expect(cutOf(t, "mort-aug")).toEqual(expected);
    // nothing else moves
    expect(cutOf(t, "mort-jul")).toEqual([110437, 0, 0]);
    expect(cutOf(t, "esim")).toEqual([4563, 0, 0]);
    expect(cutOf(t, "mort-sep")).toEqual([110437, 0, 0]);
    expect(rowOf(t, "mort-aug").parts.some((p) => openOf(t, answers)(p))).toBe(open);
    expect(questionsOf(t, answers).length).toBe(answers.length ? 0 : 1);
    expect(sum(t.lots.map((l) => l.cents))).toBe(4563 + 201608);
  });

  it("leaves Aino 45,63 and the opening 2 016,08", () => {
    expect(left(raw, AINO)).toBe(4563);
    expect(left(raw, "o")).toBe(201608);
  });

  it("shows her 552,19 of the row, all of it open until the opening is answered", () => {
    const open = openOf(raw, []);
    expect(shareOf(rowOf(raw, "mort-aug"), AINO, HALF, open)).toEqual({ cents: -55219, openCents: -55219, transfer: false });
    expect(shareOf(rowOf(raw, "mort-aug"), VILLE, { from: 1, to: 2, of: 2 }, open)).toEqual({ cents: -55218, openCents: -55218, transfer: false });
    const answers = [answer(AINO)];
    const settled = settle(raw, answers, two);
    expect(shareOf(rowOf(settled, "mort-aug"), AINO, HALF, openOf(settled, answers))).toEqual({ cents: -110437, openCents: 0, transfer: false });
  });

  it("asks about the opening only once a row took the opening", () => {
    const early = trace(rows.slice(0, 3), 312045, d("2025-07-01"));
    expect(early.openingTaken).toBe(false);
    expect(questionsOf(early, [])).toEqual([]);
    expect(questionsOf(raw, [])).toEqual([{ kind: "opening", key: "o", cents: 312045, day: d("2025-07-01"), openCents: 110437 }]);
  });

  it("gives the opening to everyone when nobody said, and asks nothing of it", () => {
    const answers = withOpeningDefault(raw, []);
    expect(answers).toEqual([answer("all")]);
    const t = settle(raw, answers, two);
    expect(cutOf(t, "mort-aug")).toEqual([55219, 55218, 0]);
    expect(questionsOf(raw, answers)).toEqual([]);
    expect(rowOf(t, "mort-aug").parts.some((p) => openOf(raw, answers)(p))).toBe(false);
    expect(sum(t.lots.map((l) => l.cents))).toBe(4563 + 201608);
  });

  it.each([["Aino", AINO], ["Ville", VILLE], ["Yhteistä", "all"], ["En tiedä", "none"]])("keeps an answer of %s over the default", (_name, owner) => {
    const said = [answer(owner)];
    expect(withOpeningDefault(raw, said)).toEqual(said);
    expect(cutOf(settle(raw, withOpeningDefault(raw, said), two), "mort-aug")).toEqual(cutOf(settle(raw, said, two), "mort-aug"));
  });

  it("adds nothing while no row took the opening, and leaves the answers to a payer alone", () => {
    const early = trace(rows.slice(0, 3), 312045, d("2025-07-01"));
    expect(withOpeningDefault(early, [])).toEqual([]);
    const payer = answer(AINO, OWNER_Q);
    expect(withOpeningDefault(raw, [payer])).toEqual([payer, answer("all")]);
  });

  it("gives one answer for 100 shuffles", () => expectStable(rows, 312045));
});

describe("an opening below the asking sum", () => {
  const spend = (opening: number) => {
    return replay([row("mort", "2025-07-03", -opening)], opening);
  };

  it("asks nothing about a 2-cent opening and keeps its money unknown, not zero", () => {
    const t = spend(2);
    expect(t.openingTaken).toBe(true);
    expect(cutOf(t, "mort")).toEqual([0, 0, 2]);
    expect(questionsOf(t, [])).toEqual([]);
    const open = openOf(t, []);
    expect(rowOf(t, "mort").parts.some(open)).toBe(false);
    expect(shareOf(rowOf(t, "mort"), AINO, HALF, open)).toEqual({ cents: -1, openCents: 0, transfer: false });
    expect(shareOf(rowOf(t, "mort"), VILLE, { from: 1, to: 2, of: 2 }, open)).toEqual({ cents: -1, openCents: 0, transfer: false });
  });

  it("asks about a 188 euro opening a row took", () => {
    const t = spend(18800);
    expect(questionsOf(t, [])).toEqual([{ kind: "opening", key: "o", cents: 18800, day: d("2025-07-03"), openCents: 18800 }]);
    expect(rowOf(t, "mort").parts.some(openOf(t, []))).toBe(true);
  });

  it("asks when rows took ASK_LIMIT of the opening and not one cent less", () => {
    expect(questionsOf(spend(ASK_LIMIT), []).map((q) => q.key)).toEqual(["o"]);
    expect(questionsOf(spend(ASK_LIMIT - 1), [])).toEqual([]);
  });

  it("goes by what the rows spent of the opening, not by the size of the opening", () => {
    const small = replay([row("mort", "2025-07-03", -(ASK_LIMIT - 1))], 312045);
    expect(small.openingTaken).toBe(true);
    expect(questionsOf(small, [])).toEqual([]);
    expect(rowOf(small, "mort").parts.some(openOf(small, []))).toBe(false);
    const enough = replay([row("mort", "2025-07-03", -ASK_LIMIT)], 312045);
    expect(questionsOf(enough, []).map((q) => q.key)).toEqual(["o"]);
  });

  it("does not count a pending row towards the limit", () => {
    const t = replay([row("mort", "2025-07-03", -(ASK_LIMIT - 1)), row("wait", "2025-07-10", -1000, { pending: true })], 312045);
    expect(rowOf(t, "wait").parts.some((p) => p.owner === "o")).toBe(true);
    expect(questionsOf(t, [])).toEqual([]);
    expect(rowOf(t, "wait").parts.some(openOf(t, []))).toBe(false);
  });

  it("does not count a refund's opening part as spent", () => {
    const purchase = row("mort", "2025-07-03", -6000);
    const t = replay([purchase, row("back", "2025-07-10", 6000, { from: { refundOf: purchase.key } })], 312045);
    expect(rowOf(t, "back").parts.some((p) => p.owner === "o")).toBe(true);
    expect(questionsOf(t, [])).toEqual([]);
  });

  it("counts what is spent net of a refund: a purchase, its refund and another purchase of 60 euros spent 60", () => {
    const first = row("first", "2025-07-03", -6000);
    const t = replay([first, row("back", "2025-07-10", 6000, { from: { refundOf: first.key } }), row("second", "2025-07-12", -6000)], 312045);
    expect(sum(t.rows.flatMap((r) => r.parts.filter((p) => p.owner === "o").map((p) => (r.cents < 0 ? p.cents : 0))))).toBe(12000);
    expect(questionsOf(t, [])).toEqual([]);
  });

  it("asks once the net spent reaches the limit, and tells the net as the open sum", () => {
    const first = row("first", "2025-07-03", -8000);
    const t = replay([first, row("back", "2025-07-10", 3000, { from: { refundOf: first.key } }), row("second", "2025-07-12", -6000)], 312045);
    // 80 € less 30 € back and 60 € more: 110 € of the opening is spent
    expect(questionsOf(t, [])).toEqual([{ kind: "opening", key: "o", cents: 312045, day: d("2025-07-03"), openCents: 11000 }]);
  });
});

describe("the split", () => {
  const base = [row("in-a", "2025-07-01", 115000, own(AINO)), row("in-v", "2025-07-01", 5000, payment(VILLE)), row("mort", "2025-07-03", -110437), row("esim", "2025-07-05", -4563)];

  it("cuts a cost over what each has", () => {
    const t = replay(base);
    expect(cutOf(t, "mort")).toEqual([105835, 4602, 0]);
    expect(cutOf(t, "esim")).toEqual([4373, 190, 0]);
    expect([left(t, AINO), left(t, VILLE)]).toEqual([4792, 208]);
    expectStable(base);
  });

  it("returns the lots of a paired refund", () => {
    const rows = [...base, row("back", "2025-07-10", 4563, { from: { refundOf: base[3]!.key } })];
    const t = replay(rows);
    expect(cutOf(t, "back")).toEqual([4373, 190, 0]);
    expect(rowOf(t, "back").parts.map((p) => p.kind)).toEqual(["refund", "refund"]);
    expect([left(t, AINO), left(t, VILLE)]).toEqual([9165, 398]);
  });

  it("returns a partial refund in proportion", () => {
    const t = replay([...base, row("back", "2025-07-10", 2000, { from: { refundOf: base[3]!.key } })]);
    expect(cutOf(t, "back")).toEqual([1917, 83, 0]);
  });

  it("shares money back with no pair by the mix of the day before", () => {
    const t = replay([...base, row("back", "2025-07-10", 100, { from: "back" })]);
    expect(cutOf(t, "back")).toEqual([96, 4, 0]);
    expect(rowOf(t, "back").parts.every((p) => p.kind === "back")).toBe(true);
  });

  it("gives a pending row parts and takes nothing", () => {
    const t = replay([...base, row("wait", "2025-07-10", -1000, { pending: true })]);
    expect(cutOf(t, "wait")).toEqual([958, 42, 0]);
    expect([left(t, AINO), left(t, VILLE)]).toEqual([4792, 208]);
    expect(rowOf(t, "wait").pending).toBe(true);
  });

  it("cuts a cost that arrives late by the lots of its own day", () => {
    const t = replay([...base, row("late", "2025-07-02", -3001)]);
    expect(cutOf(t, "late")).toEqual([2876, 125, 0]);
    expect(cutOf(t, "mort")).toEqual([105835, 4602, 0]);
    expect(cutOf(t, "esim")).toEqual([4373, 190, 0]);
  });

  it("gives one answer for 100 shuffles with a refund, money back and a pending row", () => {
    expectStable([...base, row("back", "2025-07-10", 2000, { from: { refundOf: base[3]!.key } }), row("again", "2025-07-11", 100, { from: "back" }), row("wait", "2025-07-12", -1000, { pending: true })]);
  });
});

describe("the pair of a movement for one person", () => {
  const funds = (move: number, mortgageOn: string, moveOn = "2025-08-05"): TraceRow[] => [
    row("aino", "2025-08-01", 115000, own(AINO)),
    row("ville", "2025-08-04", 40000, payment(VILLE)),
    row("move", moveOn, -move, forOne(AINO)),
    row("mort", mortgageOn, -110437),
  ];

  it.each(["2025-08-03", "2025-08-04", "2025-08-06"])("takes Ville's 400,00 and leaves the mortgage to Aino (mortgage on %s)", (on) => {
    const rows = funds(40000, on);
    const t = replay(rows);
    expect(cutOf(t, "move")).toEqual([0, 40000, 0]);
    expect(passedOf(t, "move")).toBe(40000);
    expect(cutOf(t, "mort")).toEqual([110437, 0, 0]);
    expectStable(rows);
  });

  it("does not come out as the unpaired readings (354,37 passed, or 720,24 / 384,13)", () => {
    const third = replay(funds(40000, "2025-08-03"));
    expect(passedOf(third, "move")).not.toBe(35437);
    const sixth = replay(funds(40000, "2025-08-06"));
    expect(cutOf(sixth, "mort")).not.toEqual([72024, 38413, 0]);
  });

  it("pairs nothing when she moves 395,00: the mortgage on the 3rd leaves her 45,63 of her own and 349,37 of his", () => {
    const t = replay(funds(39500, "2025-08-03"));
    expect(cutOf(t, "move")).toEqual([4563, 34937, 0]);
    expect(passedOf(t, "move")).toBe(34937);
  });

  it("pairs nothing when she moves 395,00: the mortgage on the 6th leaves her 395,00 of her own, none passed", () => {
    const t = replay(funds(39500, "2025-08-06"));
    expect(cutOf(t, "move")).toEqual([39500, 0, 0]);
    expect(passedOf(t, "move")).toBe(0);
  });

  it("pairs a movement 3 days after the money in and not 4 days after", () => {
    const three = replay(funds(40000, "2025-08-06", "2025-08-07"));
    expect(cutOf(three, "move")).toEqual([0, 40000, 0]);
    expect(cutOf(three, "mort")).toEqual([110437, 0, 0]);
    const four = replay(funds(40000, "2025-08-06", "2025-08-08"));
    expect(cutOf(four, "move")).not.toEqual([0, 40000, 0]);
    expect(cutOf(four, "mort")[1]).toBeGreaterThan(0);
  });

  it("pairs a row once and by the nearest day", () => {
    const rows = [
      row("far", "2025-08-01", 40000, payment(VILLE)),
      row("near", "2025-08-03", 40000, own(AINO)),
      row("first", "2025-08-04", -40000, forOne(AINO)),
      row("second", "2025-08-04", -40000, forOne(AINO)),
    ];
    const t = replay(rows);
    // the nearest money in is hers (the 3rd), the other movement takes the one left
    expect(cutOf(t, "first")).toEqual([40000, 0, 0]);
    expect(cutOf(t, "second")).toEqual([0, 40000, 0]);
    expect(passedOf(t, "second")).toBe(40000);
  });

  it("moves given parts on whole", () => {
    const rows = [
      row("aino", "2025-09-01", 200000, own(AINO)),
      row(
        "pool",
        "2025-09-10",
        500000,
        {
          from: {
            parts: [
              { owner: AINO, kind: "pool", cents: 250000 },
              { owner: VILLE, kind: "pool", cents: 250000 },
            ],
          },
        },
      ),
      row("move", "2025-09-11", -500000, forOne(AINO)),
    ];
    const t = replay(rows);
    expect(cutOf(t, "move")).toEqual([250000, 250000, 0]);
    expect(passedOf(t, "move")).toBe(250000);
    expect(left(t, AINO)).toBe(200000);
    expect(left(t, VILLE)).toBe(0);
  });

  it("moving her money back and forth passes nothing and leaves his", () => {
    const rows: TraceRow[] = [row("ville", "2025-06-01", 40000, payment(VILLE))];
    for (const [i, day] of ["2025-06-10", "2025-07-10", "2025-08-10"].entries()) {
      rows.push(row(`in${i}`, day, 100000, own(AINO)));
      const next = `${day.slice(0, 8)}${String(Number(day.slice(8)) + 1)}`;
      rows.push(row(`back${i}`, next, -100000, forOne(AINO)));
    }
    const t = replay(rows);
    for (let i = 0; i < 3; i++) expect(passedOf(t, `back${i}`)).toBe(0);
    expect(left(t, VILLE)).toBe(40000);
    expect(left(t, AINO)).toBe(0);
  });
});

describe("unknown money", () => {
  const rows = (unknown: number): TraceRow[] => [
    row("oy", "2025-07-01", unknown, { group: OWNER_Q }),
    row("aino", "2025-07-02", 20000, own(AINO)),
    row("cost", "2025-07-05", -19000),
  ];

  it("lets unknown money stand among the owners, last, and asks about it", () => {
    const t = replay(rows(250000));
    expect(cutOf(t, "cost")).toEqual([1407, 0, 17593]);
    expect(questionsOf(t, [])).toEqual([{ kind: "in", key: OWNER_Q, cents: 250000, day: d("2025-07-01"), openCents: 250000 + 17593 }]);
    expectStable(rows(250000));
  });

  it("relabels to Ville and to both", () => {
    const t = replay(rows(250000));
    expect(cutOf(settle(t, [answer(VILLE, OWNER_Q)], two), "cost")).toEqual([1407, 17593, 0]);
    expect(cutOf(settle(t, [answer("all", OWNER_Q)], two), "cost")).toEqual([10204, 8796, 0]);
    expect(cutOf(settle(t, [answer("none", OWNER_Q)], two), "cost")).toEqual([1407, 0, 17593]);
    expect(questionsOf(t, [answer("none", OWNER_Q)])).toEqual([]);
  });

  it("shows Aino 102,04 of the row, 87,97 open, before any answer", () => {
    const t = replay(rows(250000));
    expect(shareOf(rowOf(t, "cost"), AINO, HALF, openOf(t, []))).toEqual({ cents: -10204, openCents: -8797, transfer: false });
  });

  it("signs the open cents like the row: money in positive, money out negative, and settled = cents - openCents", () => {
    const t = replay([row("in", "2025-07-01", 25000, { group: OWNER_Q }), row("out", "2025-07-02", -25000)]);
    expect(shareOf(rowOf(t, "in"), AINO, HALF, openOf(t, []))).toEqual({ cents: 12500, openCents: 12500, transfer: false });
    expect(shareOf(rowOf(t, "out"), AINO, HALF, openOf(t, []))).toEqual({ cents: -12500, openCents: -12500, transfer: false });
    // answered: nothing is open, on either sign
    const answers = [answer(AINO, OWNER_Q)];
    const s = settle(t, answers, two);
    expect(shareOf(rowOf(s, "out"), AINO, HALF, openOf(s, answers))).toEqual({ cents: -25000, openCents: 0, transfer: false });
  });

  it("is not asked about at 99,99 and is at 100,00", () => {
    const below = replay(rows(9999));
    expect(cutOf(below, "cost")).toEqual([19000, 0, 0]);
    expect(questionsOf(below, [])).toEqual([]);
    const at = replay(rows(10000));
    expect(cutOf(at, "cost")).toEqual([12667, 0, 6333]);
    expect(questionsOf(at, [])).toHaveLength(1);
  });

  it("counts the lots a group made before its sum reached the limit as tier 2", () => {
    const t = replay([row("a", "2025-07-01", 6000, { group: OWNER_Q }), row("b", "2025-07-02", 4000, { group: OWNER_Q }), row("aino", "2025-07-03", 20000, own(AINO)), row("cost", "2025-07-05", -19000)]);
    expect(t.lots.filter((l) => l.owner === OWNER_Q).map((l) => l.tier)).toEqual([2, 1]);
    // Aino 200,00 and the second row's 40,00 are tier 1; the first row's 60,00 is left alone
    expect(cutOf(t, "cost")).toEqual([15833, 0, 3167]);
    expect(t.groups).toEqual([{ key: OWNER_Q, cents: 10000, firstDay: d("2025-07-01") }]);
  });

  it("orders the questions by what is open, largest first", () => {
    const t = replay([
      row("big", "2025-07-01", 100000, { group: "g:text:ALPHA" }),
      row("bigger", "2025-07-01", 90000, { group: "g:text:BETA" }),
      row("aino", "2025-07-02", 1000, own(AINO)),
      row("cost", "2025-07-05", -50000),
    ]);
    expect(questionsOf(t, []).map((q) => q.key)).toEqual(["g:text:ALPHA", "g:text:BETA"]);
    expect(questionsOf(t, []).map((q) => q.openCents)).toEqual([100000 + 26178, 90000 + 23560]);
  });

  it("does not ask about a row only one of two copies has", () => {
    const t = replay([row("a", "2025-07-01", 9000, own(AINO)), { ...row("x", "2025-07-02", 500000), unmatched: true }, row("b", "2025-07-03", -1000)]);
    expect(rowOf(t, "x").parts).toEqual([{ owner: "g:text:unmatched", kind: "unknown", cents: 500000 }]);
    expect(cutOf(t, "b")).toEqual([1000, 0, 0]);
    expect(questionsOf(t, [])).toEqual([]);
  });
});

describe("short: credit", () => {
  it("fills the credit with the next money in, oldest row first, by its owners", () => {
    const rows = [row("mort", "2025-07-03", -110437), row("ville", "2025-07-04", 5000, payment(VILLE)), row("aino", "2025-07-05", 115000, own(AINO))];
    const t = replay(rows);
    expect(cutOf(t, "mort")).toEqual([105437, 5000, 0]);
    expect(left(t, AINO)).toBe(9563);
    expect(trace(rows.slice(0, 1), 0, d("2025-07-03")).creditCents).toBe(110437);
    expect(rowOf(trace(rows.slice(0, 1), 0, d("2025-07-03")), "mort").parts).toEqual([{ owner: "c", kind: "credit", cents: 110437 }]);
    expectStable(rows);
  });

  it("names a debt of the time before the history and reports who paid it", () => {
    const rows = [row("aino", "2025-07-01", 115000, own(AINO)), row("mort", "2025-07-03", -110437)];
    const t = replay(rows, -50000);
    expect(t.before).toEqual([{ owner: AINO, kind: "before", cents: 50000 }]);
    expect(cutOf(t, "mort")).toEqual([65000, 0, 45437]);
    expect(t.lots).toEqual([]);
    expect(t.creditCents).toBe(45437);
    expect(shareOf(rowOf(t, "mort"), AINO, HALF, openOf(t, [])).cents).toBe(-87719);
    expectStable(rows, -50000);
  });

  it("charges the earlier payer first when two rows were paid on credit", () => {
    const rows = [row("one", "2025-07-01", -3000), row("two", "2025-07-02", -2000), row("aino", "2025-07-03", 3500, own(AINO)), row("ville", "2025-07-04", 2000, payment(VILLE))];
    const t = replay(rows);
    expect(cutOf(t, "one")).toEqual([3000, 0, 0]);
    expect(cutOf(t, "two")).toEqual([500, 1500, 0]);
    expect(rowOf(t, "two").parts.map((p) => p.owner)).toEqual([AINO, VILLE, "c"].slice(0, 2));
    expect(left(t, VILLE)).toBe(500);
  });

  it("cancels the credit a purchase was paid on when it is refunded", () => {
    const purchase = row("shop", "2025-07-03", -10000);
    const refund = row("refund", "2025-07-04", 4000, { from: { refundOf: purchase.key } });
    const rows = [purchase, refund, row("aino", "2025-07-05", 10000, own(AINO))];
    const middle = replay([purchase, refund]);
    expect(middle.creditCents).toBe(6000);
    expect(rowOf(middle, "refund").parts).toEqual([{ owner: "c", kind: "credit", cents: 4000 }]);
    const t = replay(rows);
    expect(cutOf(t, "shop")).toEqual([6000, 0, 4000]);
    expect(left(t, AINO)).toBe(4000);
    expect(t.creditCents).toBe(0);
  });

  it("gives a short row for one person the same credit", () => {
    const t = replay([row("aino", "2025-07-01", 1000, own(AINO)), row("pay", "2025-07-02", -2500, forOne(AINO))]);
    expect(rowOf(t, "pay").parts).toEqual([
      { owner: AINO, kind: "own", cents: 1000 },
      { owner: "c", kind: "credit", cents: 1500 },
    ]);
  });

  it("gives one answer for 100 shuffles with an opening below zero", () => {
    expectStable([row("mort", "2025-07-03", -110437), row("ville", "2025-07-04", 5000, payment(VILLE)), row("aino", "2025-07-05", 115000, own(AINO)), row("cost", "2025-07-06", -9000)], -20000);
  });
});
