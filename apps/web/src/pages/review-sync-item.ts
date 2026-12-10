import type { Base } from "./review-items.ts";

/** The last two fetches both failed (core `connectionHealth`); it goes when a fetch does not fail. */
export interface SyncFailingItem extends Base {
  kind: "sync_failing";
  /** When the newest failed fetch ended. */
  at: string;
}

/** Accounts that came after Aloitus was gone through (core `newSetupAccounts`); it goes when their use is said or set aside there. */
export interface SetupItem extends Base {
  kind: "setup";
  accounts: string[];
}
