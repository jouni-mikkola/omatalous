import { firstFetchFailed, rowsSoFar, useLookAgain, waitsForFirstFetch } from "../../first-fetch.ts";
import { count } from "../../format.ts";
import type { Meta, SyncRun } from "../../types.ts";
import { settingsHash } from "../../routes.ts";
import { Button } from "../ui/Button.tsx";
import { Notice } from "../ui/Notice.tsx";
import { Card } from "../ui/Card.tsx";
import { t, tn } from "../../text.ts";

type FetchMeta = Pick<Meta, "connections" | "accounts"> & Partial<Pick<Meta, "lastSync">>;

/** One line per active bank that has not answered yet: what it is still waiting for. */
export function fetchLines(meta: FetchMeta): { id: string; bank: string; text: string }[] {
  return meta.connections
    .filter((c) => c.state === "active")
    .flatMap((c) => {
      const own = meta.accounts.filter((a) => a.connectionId === c.id);
      if (own.length === 0) return [{ id: c.id, bank: c.institution, text: t("home.fetching_accounts") }];
      const left = own.filter((a) => !a.lastSyncedAt && !a.problem).length;
      return left > 0 ? [{ id: c.id, bank: c.institution, text: tn(left, "home.waiting_one", "home.waiting_many") }] : [];
    });
}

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

/**
 * Decision: whether to wait for the first fetch or to leave the figures for later. After a bank is linked the front page
 * says what is still being fetched, so zeros are not read as real data. While the fetch runs it says how many rows have
 * come so far, so a long fetch is seen to move. Looks again until the fetch has answered.
 */
export function FirstFetch({ meta, onReload }: { meta: FetchMeta; onReload?: () => void }) {
  const failed = firstFetchFailed(meta.connections, meta.accounts, meta.lastSync);
  const waiting = !failed && waitsForFirstFetch(meta.connections, meta.accounts);
  useLookAgain(waiting && onReload !== undefined, () => onReload?.());
  if (failed) {
    return (
      <Card className="first-fetch" title={t("start.fetch_failed_title")}>
        <p>{t("start.fetch_failed")}</p>
        {meta.lastSync?.message && <Notice tone="error">{meta.lastSync.message}</Notice>}
        <Button variant="primary" onClick={() => { window.location.hash = settingsHash("banks"); }}>
          {t("start.fetch_failed_open")}
        </Button>
      </Card>
    );
  }
  if (!waiting) return null;
  return (
    <Card className="first-fetch" title={t("home.first_fetch")} role="status">
      <p>{t("home.first_fetch_text")}</p>
      <FirstFetchStatus lastSync={meta.lastSync} />
      <ul className="first-fetch-list">
        {fetchLines(meta).map((l) => (
          <li key={l.id}>
            {l.bank}: {l.text}
          </li>
        ))}
      </ul>
    </Card>
  );
}
