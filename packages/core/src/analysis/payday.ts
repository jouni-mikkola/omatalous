import type { IsoDate } from "../types.ts";
import type { AheadBasis } from "./ahead.ts";

/** The pay the window of Käytettävissä waits for, the next one when that pay is behind its day. null when none is known. */
export function paydayOf({ reason, payday }: Pick<AheadBasis["ahead"], "reason" | "payday">): { date: IsoDate; name: string } | null {
  if (reason !== "payday" || !payday) return null;
  const date = payday.expected ? payday.next : payday.date;
  return date ? { date, name: payday.name } : null;
}
