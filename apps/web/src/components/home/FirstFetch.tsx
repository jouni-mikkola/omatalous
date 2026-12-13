import "../../styles/home.css";
import { FirstFetchStatus } from "../FirstFetchStatus.tsx";
import { firstFetchFailed, useLookAgain, waitsForFirstFetch } from "../../first-fetch.ts";
import type { Meta } from "../../types.ts";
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
            <b>{l.bank}</b><span>{l.text}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
