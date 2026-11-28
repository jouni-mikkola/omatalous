/** The English table of set-ash; the Finnish one it must match is in ../messages-set-ash.ts. */
import type { FI_SET_ASH } from "../messages-set-ash.ts";

export const EN_SET_ASH: Record<keyof typeof FI_SET_ASH, string> = {
  "set.ash.sharing_the_account": "Sharing the account",
  "set.ash.who_sees_what": "Who sees what",
  "set.ash.read_only_owner": "shared with you, read-only (owner {name})",
  "set.ash.visible_to": "Visible to {name}",
};
