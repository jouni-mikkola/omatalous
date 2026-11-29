/** The sentence of Yhteenveto's Talouden suunta: the averages from core's complete months, the difference and what paid the gap. */
import { describe, expect, it } from "vitest";
import { directionText } from "../src/components/home/Direction.tsx";

const flat = (s: string) => s.replace(/[  ]/g, " ");
const totals = { months: 4, incomeCents: 1_200_000, averageIncomeCents: 300_000, spendCents: 1_400_000, netCents: -200_000, averageNetCents: -50_000 };

describe("directionText", () => {
  it("says the spending is over the income and what paid the gap", () => {
    const gap = { gapCents: 200_000, creditCents: 150_000, savingsCents: 50_000, accountsCents: 0 };
    expect(flat(directionText(totals, gap))).toBe(
      "Viimeisen 4 päättyneen kuukauden aikana tulot olivat keskimäärin 3 000 € kuussa ja menot 3 500 €. Menoja oli keskimäärin 500 € enemmän kuin tuloja. Vaje oli yhteensä 2 000 €. Maksoit sen luotolla 1 500 €, säästöillä 500 €.",
    );
  });

  it("says the income is over the spending, with no gap", () => {
    const left = { ...totals, spendCents: 1_000_000, netCents: 200_000, averageNetCents: 50_000 };
    expect(flat(directionText(left, undefined))).toBe("Viimeisen 4 päättyneen kuukauden aikana tulot olivat keskimäärin 3 000 € kuussa ja menot 2 500 €. Tuloja oli keskimäärin 500 € enemmän kuin menoja.");
  });
});
