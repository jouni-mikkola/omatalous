/** How a bill gets paid, from the words and codes of two kinds of bank (`payWayOf`, `billPayWay`). Made-up rows. */
import { describe, expect, it } from "vitest";
import { billPayWay, payWayOf } from "../src/index.ts";

const row = (bookingDate: string, bankType: string | null, bankTxnCode: string | null = null, amountCents = -4990) => ({ bookingDate, bankType, bankTxnCode, amountCents });

describe("how a payment was made", () => {
  it("reads a bank that names the kind of row in words", () => {
    expect(payWayOf(row("2026-03-02", "e-lasku"))).toBe("auto");
    expect(payWayOf(row("2026-03-02", "E-FAKTURA"))).toBe("auto");
    expect(payWayOf(row("2026-03-02", "Suoramaksu"))).toBe("auto");
    expect(payWayOf(row("2026-03-02", "Itsepalvelu"))).toBe("hand");
    expect(payWayOf(row("2026-03-02", "Verkkopankki"))).toBe("hand");
  });

  it("reads a bank that sends only the code: a direct debit and a standing order go by themselves", () => {
    expect(payWayOf(row("2026-03-02", null, "PMNT-RDDT-ESDD"))).toBe("auto");
    expect(payWayOf(row("2026-03-02", null, "IDDT-PMDD"))).toBe("auto");
    expect(payWayOf(row("2026-03-02", null, "PMNT-ICDT-STDO"))).toBe("auto");
  });

  it("says nothing of a card purchase, a plain transfer, money in, or a bank that sends neither", () => {
    expect(payWayOf(row("2026-03-02", "Korttiosto", "PMNT-CCRD-POSD"))).toBeNull();
    expect(payWayOf(row("2026-03-02", "Tilisiirto", "PMNT-ICDT-ESCT"))).toBeNull();
    expect(payWayOf(row("2026-03-02", "e-lasku", null, 4990))).toBeNull();
    expect(payWayOf(row("2026-03-02", null))).toBeNull();
  });
});

describe("how a bill is paid now", () => {
  it("is the way of its newest payment that says one, so a bill moved to an e-invoice stops asking for a hand", () => {
    const byHand = [row("2026-01-02", "Itsepalvelu"), row("2026-02-02", "Itsepalvelu"), row("2026-03-02", "Itsepalvelu")];
    expect(billPayWay(byHand)).toBe("hand");
    expect(billPayWay([row("2026-04-02", "e-lasku"), ...byHand])).toBe("auto");
    // the newest row says nothing: the one before it does
    expect(billPayWay([...byHand, row("2026-04-02", null)])).toBe("hand");
    // nothing in the last three payments
    expect(billPayWay([...byHand, row("2026-04-02", null), row("2026-05-02", null), row("2026-06-02", null)])).toBeNull();
    expect(billPayWay([])).toBeNull();
  });
});
