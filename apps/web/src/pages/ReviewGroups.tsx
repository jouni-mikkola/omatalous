/**
 * Decision: which kind of question the household answers now: the list says how many of each wait and what money rides
 * on them, and a row opens the one-at-a-time flow limited to that kind.
 */
import { money } from "../format.ts";
import { t } from "../text.ts";
import type { GroupId } from "./review-groups.ts";

const title = (id: GroupId): string =>
  ({ debts: t("set.rv.group_debts"), merchants: t("set.rv.group_merchants"), payers: t("set.rv.group_payers"), banks: t("set.rv.group_banks"), bills: t("set.rv.group_bills"), other: t("set.rv.group_other"), small: t("set.rv.group_small") })[id];

export function ReviewGroups({ groups, heading, onOpen }: { groups: { id: GroupId; count: number; cents: number }[]; heading: React.RefObject<HTMLHeadingElement | null>; onOpen: (id: GroupId) => void }) {
  return (
    <section className="card review-groups" aria-labelledby="review-groups-h">
      <h2 id="review-groups-h" className="review-groups-title" ref={heading} tabIndex={-1}>
        {t("set.rv.groups")}
      </h2>
      <ul className="review-group-list">
        {groups.map((g) => (
          <li key={g.id}>
            <button className="review-group" type="button" onClick={() => onOpen(g.id)}>
              <span className="review-group-name">{`${title(g.id)} (${g.count})`}</span>
              {g.cents > 0 && <span className="review-group-sum">{t("set.rv.group_a_year", { sum: money(g.cents) })}</span>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
