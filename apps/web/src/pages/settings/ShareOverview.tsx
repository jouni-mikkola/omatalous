/**
 * Asetukset > Pankit ja tilit, under the accounts: who sees what in one view.
 * Decision: the owner checks which member sees which of their accounts without opening each account, and a member
 * sees which accounts are another member's, read-only.
 */
import type { Meta } from "../../types.ts";
import { AccountShares } from "./AccountShares.tsx";
import { t } from "../../text.ts";

export function ShareOverview({ meta, onChange }: { meta: Meta; onChange: () => void }) {
  const hasOthers = meta.members.some((m) => m.id !== meta.user.id);
  // the fixtures of older tests carry no list of shared accounts
  const shared = meta.sharedAccounts ?? [];
  const own = hasOthers ? meta.accounts : [];
  if (!own.length && !shared.length) return null;
  return (
    <section className="share-overview">
      <h3>{t("set.ash.who_sees_what")}</h3>
      {own.map((a) => (
        <div key={a.id}>
          <div className="sub">{a.name}</div>
          <AccountShares accountId={a.id} meta={meta} onChange={onChange} />
        </div>
      ))}
      {shared.length > 0 && (
        <ul className="share-readonly">
          {shared.map((a) => (
            <li key={a.id}>
              {a.name}: {t("set.ash.read_only_owner", { name: a.ownerName })}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
