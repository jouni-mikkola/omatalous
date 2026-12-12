import { leaseSubject } from "@banking/core";
import { useState } from "react";
import { Button } from "../components/ui/Button.tsx";
import { monthYear } from "../format.ts";
import { t } from "../text.ts";
import { ChoiceButton, mark } from "./review-buttons.tsx";

/**
 * "Leasing" on the card of a payment series that is no debt: it opens the one optional field, the month the lease
 * ends, and saves the lease (core `leaseSubject`). Without a month the lease runs on. `suggested` marks the choice the rows' words point at.
 */
export function LeaseChoice({ seriesKey, suggested, busy, onSend }: { seriesKey: string; suggested: boolean; busy: boolean; onSend: (send: () => Promise<string>) => void }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState("");
  if (!open) {
    return (
      <ChoiceButton primary={suggested} busy={busy} onClick={() => setOpen(true)}>
        <span>{t("set.rc.lease")}</span>
      </ChoiceButton>
    );
  }
  return (
    <form
      className="review-plan-row"
      onSubmit={(e) => {
        e.preventDefault();
        onSend(() => mark(leaseSubject(seriesKey, month || null), "in_use")().then(() => (month ? `${t("set.rc.lease")} · ${t("set.rc.lease_ends")} ${monthYear(`${month}-01`)}` : t("set.rc.lease"))));
      }}
    >
      <label className="review-plan-field">
        <span>{t("set.rc.lease_ends")}</span>
        <input type="month" value={month} disabled={busy} onChange={(e) => setMonth(e.target.value)} />
      </label>
      <Button className="review-choice" type="submit" disabled={busy} aria-busy={busy || undefined}>
        {t("set.rc.lease")}
      </Button>
    </form>
  );
}
