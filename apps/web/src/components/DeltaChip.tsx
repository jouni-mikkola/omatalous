import { money } from "../format.ts";
import "../styles/trend.css";

/**
 * A difference as a small chip: an arrow and the sum. `up` is the direction of the figure; `goodWhen` says which direction
 * is good news (spending that falls is good, income that rises is good). The caller passes cents it computed.
 */
export function DeltaChip({ cents, goodWhen, title }: { cents: number; goodWhen: "up" | "down"; title?: string }) {
  if (cents === 0) return null;
  const up = cents > 0;
  const good = up === (goodWhen === "up");
  return (
    <span className={`delta ${good ? "delta-good" : "delta-bad"}`} title={title}>
      <span aria-hidden="true">{up ? "▲" : "▼"}</span>
      <span className="sr-only">{up ? "+" : "−"}</span>
      {money(Math.abs(cents), false)}
    </span>
  );
}
