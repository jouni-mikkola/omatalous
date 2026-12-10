/** Small parts of the shell (Shell.tsx): the link to a page, the scope a user chose in this browser, and when Aloitus opens by itself. */
import { Link } from "@tanstack/react-router";
import { type ComponentProps, useEffect, useRef } from "react";
import { waitsForFirstFetch } from "./first-fetch.ts";
import { navigate } from "./hooks.ts";
import { SETUP } from "./nav.ts";
import type { Meta, Scope } from "./types.ts";

/** A link to a page by its id: the router loads the page's chunk when the pointer or focus comes near. */
export function PageLink({ id, current, className, children, ...rest }: { id: string; current: boolean } & Omit<ComponentProps<"a">, "href" | "id">) {
  return (
    <Link to={`/${id}` as "/"} preload="intent" className={className} aria-current={current ? "page" : undefined} {...rest}>
      {children}
    </Link>
  );
}

/** Per user: household members often share one browser. null = never chosen. */
export function readScope(userId: string): Scope | null {
  try {
    const v = localStorage.getItem(`scope:${userId}`);
    return v === "household" || v === "own" ? v : null;
  } catch {
    return null;
  }
}

/**
 * Opens Aloitus once: when the first fetch of the household's first bank ends while the app is open (ADR 0034). A
 * fetch that began with an account fetched before is a later bank, and opens nothing.
 */
export function useSetupAfterFirstFetch(meta: Pick<Meta, "connections" | "accounts"> | null): void {
  const first = useRef(false);
  useEffect(() => {
    if (!meta) return;
    const fetched = meta.accounts.some((a) => a.lastSyncedAt);
    if (waitsForFirstFetch(meta.connections, meta.accounts)) {
      if (!fetched) first.current = true;
    } else if (first.current) {
      first.current = false;
      if (fetched) navigate(SETUP.id);
    }
  }, [meta]);
}
