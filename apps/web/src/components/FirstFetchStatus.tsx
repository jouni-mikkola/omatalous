import { rowsSoFar } from "../first-fetch.ts";
import { t, tn } from "../text.ts";
import type { SyncRun } from "../types.ts";
import "../styles/first-fetch-status.css";

/** The number of rows is known, their final total is not. Keep the progress indeterminate. */
export function FirstFetchStatus({ lastSync }: { lastSync: Pick<SyncRun, "status" | "fetched"> | null | undefined }) {
  const rows = rowsSoFar(lastSync);
  if (rows === null) return null;
  return (
    <p className="first-fetch-rows">
      <progress aria-label={t("home.fetching_rows")} />
      <strong>{tn(rows, "home.fetched_one", "home.fetched_so_far")}</strong>
    </p>
  );
}
