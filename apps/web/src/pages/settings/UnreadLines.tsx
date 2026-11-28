/** The warning of a statement file whose lines did not read, folded open to the lines themselves. They stay in the browser. */
// Decision: a household that is told lines were left out sees which, and so whether to fix the file or add them by hand
import { Table } from "../../components/table/Table.tsx";
import { Notice } from "../../components/ui/Notice.tsx";
import { t, tn } from "../../text.ts";

const SHOWN = 50;

export function UnreadLines({ lines }: { lines: string[] }) {
  if (lines.length === 0) return null;
  const rest = lines.length - SHOWN;
  return (
    <Notice tone="warning">
      <details>
        <summary>{tn(lines.length, "card_file.unread_one", "card_file.unread")}</summary>
        <Table
          caption={t("card_file.unread_caption")}
          rows={lines.slice(0, SHOWN).map((text, i) => ({ i, text }))}
          rowKey={(r) => String(r.i)}
          columns={[{ key: "text", label: t("card_file.unread_col"), kind: "text", rowHead: true, cell: (r) => r.text }]}
        />
        {rest > 0 && <p>{tn(rest, "card_file.unread_rest_one", "card_file.unread_rest")}</p>}
      </details>
    </Notice>
  );
}
