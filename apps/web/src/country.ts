/**
 * A country's name in the reader's language. A card row names its country by three letters and the browser names
 * countries by two, so the server sends both where it knows the pair; a country without one is shown as the bank
 * wrote it.
 */
import { language } from "./format.ts";

export function countryName(c: { country?: string; region?: string }): string {
  try {
    return (c.region && new Intl.DisplayNames([language()], { type: "region" }).of(c.region)) || c.country!;
  } catch {
    return c.country!;
  }
}
