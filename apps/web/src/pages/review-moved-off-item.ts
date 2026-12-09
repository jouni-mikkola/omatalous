import type { Base } from "./review-items.ts";

/**
 * Money a connected card sent to somewhere no connected account explains, per card and payee: a rule for the payee
 * (the category Omat siirrot, or a spending category) answers it. `picks` start with Omat siirrot.
 */
export interface MovedOffItem extends Base {
  kind: "moved_off";
  accountId: string;
  accountName: string;
  merchant: string;
  count: number;
  lastDate: string;
  picks: string[];
}
