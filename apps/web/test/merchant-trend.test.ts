import { describe, expect, it } from "vitest";
import { sixMonthChange } from "../src/pages/Merchants.tsx";

describe("sixMonthChange: the merchant's last six months against the six before", () => {
  it("is the difference of the two halves in cents", () => {
    expect(sixMonthChange([0, 0, 0, 0, 0, 1000, 0, 0, 0, 0, 0, 3500])).toBe(2500);
    expect(sixMonthChange([2000, 0, 0, 0, 0, 0, 0, 0, 0, 500, 0, 0])).toBe(-1500);
  });

  it("is nothing for a merchant with no spending or a change under a euro", () => {
    expect(sixMonthChange(Array(12).fill(0))).toBeNull();
    expect(sixMonthChange([0, 0, 0, 0, 0, 1000, 0, 0, 0, 0, 0, 1050])).toBeNull();
  });
});
