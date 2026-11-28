/**
 * Decision: whether the merchants of the same chain take the category the household just gave one of them. The offer
 * sits in the notice of a change that made a merchant rule; the server names the merchants and their sum.
 */
import { useState } from "react";
import { api, query } from "../../api.ts";
import { Button } from "../../components/ui/Button.tsx";
import { money } from "../../format.ts";
import { t, tn } from "../../text.ts";

export interface Siblings {
  items: { merchant: string }[];
  totalCents: number;
  /** The category went to them too. */
  applied: boolean;
}

/** Null when there is none or the answer cannot be read: the change stands without the offer. */
export async function fetchSiblings(merchant: string, category: string): Promise<Siblings | null> {
  try {
    const found = await api<{ items: { merchant: string }[]; totalCents: number }>(`/api/merchants/siblings${query({ merchant, category })}`);
    return found.items.length ? { ...found, applied: false } : null;
  } catch {
    return null;
  }
}

/** The offered merchants had no rule and no row set by hand, so deleting their rules gives them back. */
export async function removeSiblings(siblings: Siblings): Promise<void> {
  for (const { merchant } of siblings.items) await api("/api/merchants/rule", { method: "DELETE", body: { merchant } });
}

export function SiblingsLine({ siblings, categoryId, onApplied, onError }: { siblings: Siblings; categoryId: string; onApplied: (applied: Siblings) => void; onError: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const names = siblings.items.map((i) => i.merchant).join(", ");
  if (siblings.applied) return <> {t("tx.siblings_done", { names })}</>;
  const apply = async () => {
    setBusy(true);
    const done: Siblings["items"] = [];
    try {
      for (const item of siblings.items) {
        await api("/api/merchants/category", { method: "PUT", body: { merchant: item.merchant, category: categoryId } });
        done.push(item);
      }
      onApplied({ ...siblings, applied: true });
    } catch (err) {
      // The rules already made stay, so the notice names them and its undo removes them.
      if (done.length) onApplied({ ...siblings, items: done, applied: true });
      onError((err as Error).message);
      setBusy(false);
    }
  };
  return (
    <>
      {" "}
      {tn(siblings.items.length, "tx.siblings_one", "tx.siblings_many", { sum: money(siblings.totalCents), names })}{" "}
      <Button variant="link" busy={busy} onClick={() => void apply()}>
        {tn(siblings.items.length, "tx.siblings_apply_one", "tx.siblings_apply_many")}
      </Button>
    </>
  );
}
