/**
 * Decision: which kind of question the household answers now: each panel says how many of a kind wait and what money
 * rides on them (the bar is its share of the largest), and a panel opens the one-at-a-time flow limited to that kind.
 */
import { css } from "../css.ts";
import { answerMoney } from "../format.ts";
import { t } from "../text.ts";
import type { GroupId } from "./review-groups.ts";

const title = (id: GroupId): string =>
  ({ debts: t("set.rv.group_debts"), merchants: t("set.rv.group_merchants"), payers: t("set.rv.group_payers"), banks: t("set.rv.group_banks"), bills: t("set.rv.group_bills"), other: t("set.rv.group_other"), small: t("set.rv.group_small") })[id];

export function ReviewGroups({ groups, heading, onOpen }: { groups: { id: GroupId; count: number; cents: number }[]; heading: React.RefObject<HTMLHeadingElement | null>; onOpen: (id: GroupId) => void }) {
  const largest = Math.max(1, ...groups.map((g) => g.cents));
  return (
    <section className="review-groups" aria-labelledby="review-groups-h">
      <h2 id="review-groups-h" className="kicker review-groups-title" ref={heading} tabIndex={-1}>
        {t("set.rv.groups")}
      </h2>
      <ul className="review-group-list">
        {groups.map((g) => (
          <li key={g.id}>
            <button className="card review-group" type="button" onClick={() => onOpen(g.id)}>
              <span className="kicker">{title(g.id)}</span>
              {/* the space keeps the accessible name "Name (n)" */}
              {" "}
              <span className="review-group-count" aria-hidden="true">
                {g.count}
              </span>
              <span className="sr-only">{`(${g.count})`}</span>
              {g.cents > 0 && (
                <>
                  <span className="review-group-sum">{t("set.rv.group_a_year", { sum: answerMoney(g.cents) })}</span>
                  <span className="review-group-bar" aria-hidden="true">
                    <i ref={css({ "inline-size": `${Math.max(2, Math.round((g.cents / largest) * 100))}%` })} />
                  </span>
                </>
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
