/**
 * Decision: whether a change of category also moves the payee's other rows and the later ones. The opened row says so
 * before the change, with the count the server gives for the rule, and "Vain tämä tapahtuma" turns the rule off.
 */
import { useEffect, useState } from "react";
import { api, query } from "../../api.ts";
import { Button } from "../../components/ui/Button.tsx";
import { t, tn } from "../../text.ts";

export function RememberLine({ merchant, inCount, remember, onRemember }: { merchant: string; inCount: boolean; remember: boolean; onRemember: (on: boolean) => void }) {
  const [rows, setRows] = useState<number | null>(null);
  useEffect(() => {
    let current = true;
    api<{ count: number }>(`/api/merchants/preview${query({ merchant })}`).then(
      (found) => current && setRows(found.count),
      () => current && setRows(null),
    );
    return () => {
      current = false;
    };
  }, [merchant]);
  if (!remember) {
    return (
      <p className="tx-remember">
        {t("tx.preview_only")}{" "}
        <Button variant="link" onClick={() => onRemember(true)}>{t("tx.preview_all_link")}</Button>
      </p>
    );
  }
  // the count holds the row itself unless it was set by hand
  const others = rows === null ? 0 : Math.max(0, rows - (inCount ? 1 : 0));
  return (
    <p className="tx-remember">
      {others === 0 ? t("tx.preview_none", { merchant }) : tn(others, "tx.preview_one", "tx.preview_many", { merchant })}{" "}
      <Button variant="link" onClick={() => onRemember(false)}>{t("tx.preview_only_link")}</Button>
    </p>
  );
}
