// Decision: where a typed question lands, with no menu to walk: a payee, a category, a month or a page.
import { resolveQuestion, UNKNOWN_MERCHANT } from "@banking/core";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { api, query } from "../api.ts";
import { extensionPages } from "../extensions.ts";
import { navigate } from "../hooks.ts";
import { OPEN_SEARCH_EVENT } from "../open-search.ts";
import { Button } from "./ui/Button.tsx";
import { useShell } from "../shell-context.ts";
import { t } from "../text.ts";

/** The most payees the box reads: the largest ones, which the question is most likely about. */
const MERCHANT_LIMIT = 1000;

/** A key typed into a field or a menu is no shortcut. */
const typing = (target: EventTarget | null): boolean => target instanceof HTMLElement && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName));

/**
 * The question box of the header: a button, `/` from anywhere, and a field under the bar. The text is read in the
 * browser against the household's own payee names and categories (core `resolveQuestion`); nothing is sent anywhere
 * and the answer is the page that already shows it. The payee names are fetched when the box is first opened.
 */
export default function SearchBox() {
  const { meta, scope } = useShell();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const merchants = useRef<Promise<string[]> | null>(null);

  const load = () => (merchants.current ??= api<{ items: { merchant: string }[] }>(`/api/merchants${query({ scope, limit: MERCHANT_LIMIT })}`).then(
    (r) => r.items.map((m) => m.merchant).filter((name) => name !== UNKNOWN_MERCHANT),
    () => [],
  ));

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(e.target)) {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === "Escape" && open) {
        setOpen(false);
      }
    };
    const away = (e: PointerEvent) => {
      if (open && !root.current?.contains(e.target as Node)) setOpen(false);
    };
    const ask = () => setOpen(true);
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", away);
    window.addEventListener(OPEN_SEARCH_EVENT, ask);
    return () => {
      window.removeEventListener(OPEN_SEARCH_EVENT, ask);
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", away);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    field.current?.focus();
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the names are read once per open
  }, [open]);

  const ask = async (e: FormEvent) => {
    e.preventDefault();
    if (text.trim() === "") return;
    const route = resolveQuestion(text, { merchants: await load(), categories: meta.categories, pages: extensionPages().map((e) => ({ id: e.id, label: e.page!.label })) }, meta.today);
    setOpen(false);
    setText("");
    navigate(route.page, route.params);
  };

  return (
    <div className="search-box" ref={root}>
      <button type="button" className="search-open" aria-expanded={open} aria-controls="search-panel" aria-keyshortcuts="/" onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="10.5" cy="10.5" r="6" />
          <path d="m15 15 5 5" />
        </svg>
        <span className="search-label">{t("search.open")}</span>
      </button>
      {open && (
        <form id="search-panel" className="search-panel" role="search" onSubmit={(e) => void ask(e)}>
          <input ref={field} type="search" value={text} onChange={(e) => setText(e.target.value)} aria-label={t("search.label")} placeholder={t("search.placeholder")} enterKeyHint="search" autoComplete="off" />
          <Button variant="primary" type="submit">{t("search.go")}</Button>
        </form>
      )}
    </div>
  );
}
