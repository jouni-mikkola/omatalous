/** The English table of set-status; the Finnish one it must match is in ../messages-set-status.ts. */
import type { FI_SET_STATUS } from "../messages-set-status.ts";

export const EN_SET_STATUS: Record<keyof typeof FI_SET_STATUS, string> = {
  "set.status.disk": "Disk",
  "set.status.fine": "The server is working",
  "set.status.attention": "The server needs attention",
  "set.status.enough": "enough",
  "set.status.low": "low",
  "set.status.full": "full",
};
