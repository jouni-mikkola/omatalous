import { useState } from "react";
import { api } from "../../api.ts";
import { t as msg } from "../../text.ts";
import { Button } from "../../components/ui/Button.tsx";

/** The longest note the server keeps (`PUT /api/transactions/:id/note`). */
const NOTE_MAX = 200;

/** The reader's own note on a row: a line of text kept with the row, found by the search. An empty note removes it. */
export function RowNote({ id, note, onSaved }: { id: string; note: string | undefined; onSaved: () => void }) {
  const [draft, setDraft] = useState(note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = draft.trim() !== (note ?? "");
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/transactions/${encodeURIComponent(id)}/note`, { method: "PUT", body: { note: draft.trim() || null } });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="tx-note"
      onSubmit={(e) => {
        e.preventDefault();
        if (changed) void save();
      }}
    >
      <input type="text" value={draft} maxLength={NOTE_MAX} placeholder={msg("row.note_placeholder")} aria-label={msg("row.note")} onChange={(e) => setDraft(e.target.value)} />
      {changed && (
        <Button type="submit" busy={busy}>
          {msg("row.note_save")}
        </Button>
      )}
      {error && <span role="alert">{error}</span>}
    </form>
  );
}
