import { useState } from "react";
import { MAX_ROW_PARTS } from "@banking/core";
import { api } from "../../api.ts";
import { eurosText, money, parseEuros } from "../../format.ts";
import { t as msg } from "../../text.ts";
import { Button } from "../../components/ui/Button.tsx";
import type { Category, TransactionItem } from "../../types.ts";

// Decision: the household says where the money of one payment went (ADR 0032). The parts are typed as amounts spent;
// the server takes them with the row's sign and refuses a split that does not add up.

/** A payment out on a spending category is the only row that can be split. */
export const splittable = (t: Pick<TransactionItem, "own" | "amountCents" | "isTransfer" | "category">, categories: readonly Category[]): boolean =>
  t.own && !t.isTransfer && t.amountCents < 0 && categories.find((c) => c.id === t.category)?.kind === "expense";

interface Draft {
  category: string;
  amount: string;
}

/** The parts of a split row, by category and sum. */
export function RowParts({ t, categories }: { t: TransactionItem; categories: readonly Category[] }) {
  return (
    <ul className="tx-parts" aria-label={msg("row.split_parts")}>
      {(t.split ?? []).map((p, i) => (
        <li key={i}>
          <span className="tx-part-category">{categories.find((c) => c.id === p.category)?.label ?? p.category}</span>
          <span className="tx-part-amount">{money(p.amountCents)}</span>
        </li>
      ))}
    </ul>
  );
}

/** The parts editor: a category and an amount for each part; the sum is saved only when nothing is left of the row. */
export function RowSplit({ t, categories, onSaved, onClose }: { t: TransactionItem; categories: readonly Category[]; onSaved: () => void; onClose: () => void }) {
  const spending = categories.filter((c) => c.kind === "expense");
  const [parts, setParts] = useState<Draft[]>(
    t.split ? t.split.map((p) => ({ category: p.category, amount: eurosText(-p.amountCents) })) : [{ category: t.category, amount: eurosText(-t.amountCents) }, { category: "", amount: "" }],
  );
  // the first part takes what the others leave until the reader types in it; a saved split keeps its parts as they are
  const [firstTyped, setFirstTyped] = useState(Boolean(t.split));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const othersCents = parts.slice(1).reduce((sum, p) => sum + (parseEuros(p.amount) ?? 0), 0);
  const shown = firstTyped ? parts : parts.map((p, i) => (i === 0 ? { ...p, amount: -t.amountCents - othersCents > 0 ? eurosText(-t.amountCents - othersCents) : "" } : p));
  const cents = shown.map((p) => parseEuros(p.amount));
  const left = -t.amountCents - cents.reduce<number>((sum, c) => sum + (c ?? 0), 0);
  const ready = left === 0 && parts.length >= 2 && parts.every((p, i) => p.category && (cents[i] ?? 0) > 0);
  const change = (i: number, next: Partial<Draft>) => {
    if (i === 0 && next.amount !== undefined) setFirstTyped(true);
    setParts(shown.map((p, j) => (j === i ? { ...p, ...next } : p)));
  };
  const hint = parts.some((p) => !p.category) ? msg("row.split_pick") : cents.some((c) => !c) ? msg("row.split_sum") : msg("row.split_left", { amount: money(left) });
  const run = async (request: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await request();
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  const path = `/api/transactions/${encodeURIComponent(t.id)}/parts`;
  return (
    <form
      className="tx-split"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void run(() => api(path, { method: "PUT", body: { parts: parts.map((p, i) => ({ category: p.category, amountCents: -(cents[i] ?? 0) })) } }));
      }}
    >
      <h3 className="tx-split-title">{msg("row.split_title")}</h3>
      {shown.map((p, i) => (
        <div className="tx-split-part" key={i}>
          <label>
            <span className="field-label">{msg("row.split_category")}</span>
          <select value={p.category} aria-label={`${msg("row.split_part", { n: String(i + 1) })}: ${msg("row.split_category")}`} onChange={(e) => change(i, { category: e.target.value })}>
            <option value="" disabled>{msg("row.split_category")}</option>
            {spending.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
          </label>
          <label>
            <span className="field-label">{msg("row.split_amount")}</span>
          <input type="text" inputMode="decimal" value={p.amount} aria-label={`${msg("row.split_part", { n: String(i + 1) })}: ${msg("row.split_amount")}`} onChange={(e) => change(i, { amount: e.target.value })} />
          </label>
          {parts.length > 2 && (
            <Button type="button" onClick={() => setParts(shown.filter((_, j) => j !== i))}>
              {msg("row.split_remove", { n: String(i + 1) })}
            </Button>
          )}
        </div>
      ))}
      <p className="tx-split-left" role="status">{hint}</p>
      <div className="tx-split-acts">
        {parts.length < MAX_ROW_PARTS && (
          <Button type="button" onClick={() => setParts([...shown, { category: "", amount: firstTyped && left > 0 ? eurosText(left) : "" }])}>
            {msg("row.split_add")}
          </Button>
        )}
        <Button type="submit" variant="primary" busy={busy} disabled={!ready}>
          {msg("row.split_save")}
        </Button>
        <Button type="button" onClick={onClose}>
          {msg("row.split_cancel")}
        </Button>
        {t.split && (
          <Button type="button" danger onClick={() => void run(() => api(path, { method: "DELETE" }))}>
            {msg("row.split_clear")}
          </Button>
        )}
      </div>
      {error && <span role="alert">{error}</span>}
    </form>
  );
}
