import { Button } from "../../components/ui/Button.tsx";
import { Empty } from "../../components/ui/Empty.tsx";
import { CONNECT_BANK_HASH } from "../../routes.ts";
import { t } from "../../text.ts";

/**
 * What an empty list says: only transfers match (and offers them), nothing matches the filters, or the install has no
 * transactions at all. Rows left out as transfers are never taken for an empty history.
 */
export function EmptyList({ hidden, asked, onShowTransfers, onClear }: { hidden: number; asked: boolean; onShowTransfers: () => void; onClear: () => void }) {
  const action = (label: string, onClick: () => void) => (
    <Button variant="link" onClick={onClick}>
      {label}
    </Button>
  );
  return (
    <Empty>
      {hidden > 0 ? (
        <>
          {t("tx.only_transfers")} {action(t("fchip.transfers"), onShowTransfers)}
        </>
      ) : asked ? (
        <>
          {t("tx.no_match")} {action(t("tx.clear"), onClear)}
        </>
      ) : (
        <>
          {t("tx.none_a")} <a href={CONNECT_BANK_HASH}>{t("start.connect")}</a>, {t("tx.none_b")}
        </>
      )}
    </Empty>
  );
}
