/** The opened row's twelve months on a phone: which months keep their name under the bar. */
import { describe, expect, it } from "vitest";
import { phoneMonthLabels } from "../src/pages/transactions/MerchantDrill.tsx";

const kept = (count: number, peak: number) => phoneMonthLabels(count, peak).flatMap((on, i) => (on ? [i] : []));

describe("phoneMonthLabels", () => {
  it("keeps every third month counted back from the newest, and the peak", () => {
    expect(kept(12, -1)).toEqual([2, 5, 8, 11]);
    expect(kept(12, 0)).toEqual([0, 5, 8, 11]);
    expect(kept(12, 5)).toEqual([2, 5, 8, 11]);
  });

  it("near misses: a month within two of the peak gives its name up, since the peak's is bold and wider", () => {
    expect(kept(12, 10)).toEqual([2, 5, 10]);
    expect(kept(12, 3)).toEqual([3, 8, 11]);
    for (let peak = -1; peak < 12; peak++) {
      const at = kept(12, peak);
      for (let j = 1; j < at.length; j++) expect(at[j]! - at[j - 1]!, `peak ${peak}: ${at}`).toBeGreaterThan(2);
      if (peak >= 0) expect(at).toContain(peak);
    }
  });
});
