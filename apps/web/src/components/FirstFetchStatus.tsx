import { rowsSoFar } from "../first-fetch.ts";
import { count } from "../format.ts";
import { t } from "../text.ts";
import type { SyncRun } from "../types.ts";

/** What every page that waits for the first fetch adds: the rows so far while the fetch runs, and that it goes on without the page. */
export function FirstFetchStatus({ lastSync }: { lastSync: Pick<SyncRun, "status" | "fetched"> | null | undefined }) {
  const rows = rowsSoFar(lastSync);
  return (
    <>
      {rows !== null && (
        <p className="first-fetch-rows">
          {t("home.fetching_rows")} {t("home.fetched_so_far", { count: count(rows) })}
        </p>
      )}
      <p>{t("home.fetch_background")}</p>
    </>
  );
}
