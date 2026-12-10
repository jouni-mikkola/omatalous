/**
 * The notice of an account whose rows do not follow the bank's own running balance (`rowBalanceChain`, core): a row was
 * lost or is stored twice. It is the member's own, about the accounts they linked, and it lasts while the break does.
 * The same check is drawn under the account in Asetukset > Pankkiyhteydet (services/reconcile.ts); this only brings the
 * member there. The chains are kept per user until the user's rows change (the data version), so the list of notices,
 * which the page reads often, costs two small reads.
 */
import { formatFiDate, rowBalanceChain } from "@banking/core";
import type { Services } from "./context.ts";
import type { Notice } from "./security.ts";

interface Kept {
  version: string;
  /** The accounts with a break: the name and the day of the oldest one. */
  broken: { id: string; name: string; day: string }[];
}
const kept = new WeakMap<Services, Map<string, Kept>>();

export async function rowBalanceNotices(s: Services, user: { id: string }): Promise<Notice[]> {
  const version = await s.settings.dataVersionOf([user.id]);
  const byUser = kept.get(s) ?? kept.set(s, new Map()).get(s)!;
  let hit = byUser.get(user.id);
  if (hit?.version !== version) {
    const repo = s.finance(user.id);
    const broken: Kept["broken"] = [];
    for (const a of await repo.listAccounts()) {
      const chain = rowBalanceChain(await repo.chainRows(a.id));
      if (chain?.usable && chain.breaks.length) broken.push({ id: a.id, name: a.name, day: chain.breaks[0]!.day });
    }
    byUser.set(user.id, (hit = { version, broken }));
  }
  return hit.broken.map((b) => {
    const params = { name: b.name, day: formatFiDate(b.day) };
    return {
      id: `row_balance:${b.id}`,
      kind: "row_balance",
      at: null,
      text: `Tilin ${params.name} tapahtumat eivät täsmää pankin saldoon ${params.day}. Tarkista tili:`,
      code: "notice.row_balance",
      params,
      href: "#/settings/banks#tilit",
      action: true,
    };
  });
}
