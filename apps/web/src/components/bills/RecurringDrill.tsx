/**
 * Decision: whether to end a subscription, take a bill off the list or keep it, with the payments of the bill in sight.
 *
 * The row of the list of bills opened. A row of a series: how often it comes, a year of it, its last day, its history (the
 * earlier payments and their sum) and its action. The history is the payee's rows on the bill's account, which are the
 * series' own only when the payee has one product there: a series that is one product among several (`product` of its id)
 * shows none. A bill typed in: when it repeats and its next day, and its removal. The action of a subscription is the mark
 * "Merkitse lopetetuksi" with its undo; a bill or contract the rows gave and the household says is none is removed.
 */
import { type MarkKind, parseSeriesId, seriesOfMarkSubject, type UserMark } from "@banking/core";
import { useEffect, useState } from "react";
import { answerMoney, CADENCE_LABEL, date } from "../../format.ts";
import { t } from "../../text.ts";
import type { Recurring as Series, Scope } from "../../types.ts";
import { DrillRows } from "../table/DrillRows.tsx";
import { Button } from "../ui/Button.tsx";
import { cadenceLabel } from "./cadence-label.ts";
import type { Item, TypedBill } from "./items.ts";

/** What one subscription row can do next to the mark it already has. */
export interface MarkControls {
  /** The mark on this series that still counts today, or null: its own, or an old one on its merchant. */
  markOf: (s: Series) => UserMark | null;
  busy: boolean;
  /** Marks this one series. */
  set: (s: Series, mark: MarkKind) => void;
  /** Takes a mark away under the subject it was stored with: an old mark on a merchant goes for every series of it. */
  clear: (mark: UserMark) => void;
}

/** "kuukausittain", or "11 kertaa vuodessa" for a monthly fee with a summer break. */
function frequency(s: Series): string {
  if (!s.cadence) return "–";
  const perYear = Math.round(s.perMonth * 12);
  return s.cadence === "monthly" && perYear < 12 ? t("bills.times_year", { n: perYear }) : (CADENCE_LABEL[s.cadence] ?? "–");
}

/** How many earlier payments an opened row lists before the link to the whole list. */
const HISTORY_ROWS = 100;

export function RecurringDrill({ item, name, controls, scope, loanPays, onRemove, onWrong }: { item: Item; name: string; controls: MarkControls; scope: Scope; loanPays: boolean; onRemove: (b: TypedBill) => void; onWrong: (s: Series) => void }) {
  const { typed } = item;
  if (typed) {
    return (
      <div className="sub-drill">
        <dl className="sub-facts">
          <div>
            <dt>{t("bills.repeats")}</dt>
            <dd>{cadenceLabel(typed.cadence)}</dd>
          </div>
          <div>
            <dt>{typed.nextDate ? t("bills.next") : t("bills.due_was")}</dt>
            <dd>{date(typed.nextDate ?? typed.dueDate)}</dd>
          </div>
        </dl>
        <div className="sub-actions">
          <Button aria-label={t("bills.remove_named", { name: typed.name })} onClick={() => onRemove(typed)}>
            {t("bills.remove")}
          </Button>
        </div>
      </div>
    );
  }
  const s = item.series;
  if (!s) return null;
  const id = parseSeriesId(s.id);
  return (
    <div className="sub-drill">
      <dl className="sub-facts">
        <div>
          <dt>{t("bills.frequency")}</dt>
          <dd>{frequency(s)}</dd>
        </div>
        <div>
          <dt>{t("bills.per_year")}</dt>
          <dd>{answerMoney(s.yearlyCents)}</dd>
        </div>
        <div>
          <dt>{t("bills.last")}</dt>
          <dd>{date(s.lastDate)}</dd>
        </div>
      </dl>
      {id && id.product === null && (
        <DrillRows
          filter={{ merchant: s.merchant, accountId: id.accountId || undefined, scope }}
          name={name}
          limit={HISTORY_ROWS}
          payee={false}
          sign={id.direction === "out" ? -1 : 1}
          sumLabel={t("bills.contract.total")}
        />
      )}
      {item.twins?.map((b) => (
        <div key={b.id} className="sub-actions">
          <Button aria-label={t("bills.remove_named", { name: b.name })} onClick={() => onRemove(b)}>
            {t("bills.remove_typed")}
          </Button>
        </div>
      ))}
      {/* a bill that did not come is ended by the mark Tarkistettavat's answer Lopetettu sets; one that was never a bill is still removed */}
      {(item.kind === "subscription" || item.stopped || item.missed) && <MarkAction s={s} name={name} controls={controls} />}
      {(item.kind === "bill" || item.kind === "contract") && !item.twins?.length && !loanPays && (
        // a bill or a contract the rows gave and the household says is none: out of the list and of the sums of what is coming
        <div className="sub-actions">
          <Button aria-label={t("bills.remove_named", { name })} onClick={() => onWrong(s)}>
            {t("bills.remove")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** "Merkitse lopetetuksi", or the mark and its undo while it stands. */
export function MarkAction({ s, name, controls }: { s: Series; name: string; controls: MarkControls }) {
  const mark = controls.markOf(s);
  // the button of this row that was pressed; only it shows the wait
  const [pressed, setPressed] = useState(false);
  useEffect(() => {
    if (!controls.busy) setPressed(false);
  }, [controls.busy]);
  const waits = (controls.busy && pressed) || undefined;
  if (mark?.mark === "cancelled") {
    // a mark from before marks named one subscription is on the merchant: it covers every row of it, and Kumoa takes it from all
    const onMerchant = seriesOfMarkSubject(mark.subject) === null;
    return (
      <div className="sub-actions">
        <span className="badge warn">{t("bills.stopped")}</span>
        {onMerchant && <span className="muted small">{t("bills.merchant_wide")}</span>}
        <Button
          disabled={controls.busy}
          aria-busy={waits}
          aria-label={t("bills.undo_named", { name: onMerchant ? s.merchant : name })}
          onClick={() => {
            setPressed(true);
            controls.clear(mark);
          }}
        >
          {t("bills.undo")}
        </Button>
      </div>
    );
  }
  return (
    <div className="sub-actions">
      <Button
        disabled={controls.busy}
        aria-busy={waits}
        aria-label={t("bills.mark_named", { name })}
        onClick={() => {
          setPressed(true);
          controls.set(s, "cancelled");
        }}
      >
        {t("bills.mark")}
      </Button>
    </div>
  );
}
