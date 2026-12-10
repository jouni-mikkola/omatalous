import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ConfirmDialog } from "../src/components/ConfirmDialog.tsx";

const SRC = join(import.meta.dirname, "../src");

// a `private` folder, which a build of its own may add, checks itself with its own list of reasons
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "private" ? [] : sources(join(dir, e.name))) : e.name.endsWith(".tsx") ? [join(dir, e.name)] : []));
}

// The opening tags of every <button and <Button, read to the closing ">" outside braces (an arrow "=>" sits inside them).
function buttonTags(src: string): string[] {
  const tags: string[] = [];
  for (const m of src.matchAll(/<[bB]utton\b/g)) {
    let depth = 0;
    let i = m.index!;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    tags.push(src.slice(m.index!, i + 1));
  }
  return tags;
}

// A button disabled by a name of "something is running" must say so. Not "disabled={disabled}": that one is the parent's.
const WAITING = /disabled=\{[^}]*\b(?:busy|saving|working|pending|loading|sending|finishing)\b/;

// Buttons the waiting mark does not belong on: file, a piece of the tag, why.
const NOT_OWN_ACTION: [string, string, string][] = [
  ["components/loans/LoanEditor.tsx", "onCancel", "cancel is held while the save beside it runs"],
  ["components/loans/LoanDraftTable.tsx", "setChecking(", "opens the dialog of one loan; the dialog's button waits"],
  ["components/loans/LoanDraftTable.tsx", "onClose", "cancel is held while the save beside it runs"],
  ["components/ops/ResetCard.tsx", "setAsk(true)", "opens the dialog; the dialog's button waits"],
  ["pages/ReviewChoices.tsx", "setSheet(true)", "opens the sheet of categories; a category's button there sends"],
  ["pages/Review.tsx", "onSkip", "Ohita sends nothing; it is held while an answer is on its way"],
  ["pages/ReviewLoanChoices.tsx", "setKind(", "picks the kind of the form below and sends nothing; the form's save waits"],
  ["pages/Setup.tsx", "go(at - 1)", "moves to the screen before and sends nothing; held while an answer is on its way"],
  ["pages/Setup.tsx", "go(at + 1)", "moves to the next screen and sends nothing; held while an answer is on its way"],
  ["pages/Transactions.tsx", "setPaging", "disabled also at the last page, and a page fetch is not this click"],
  ["pages/settings/AccountSplit.tsx", "setOpen(null)", "cancel is held while the save beside it runs"],
  ["pages/settings/Members.tsx", "setAsking(", "opens the dialog; the dialog's button waits"],
  ["pages/settings/Members.tsx", "setRemovingNameless(", "opens the dialog; the dialog's button waits"],
  ["pages/settings/Security.tsx", "setRevoking(", "opens the dialog; the dialog's button waits"],
];

const confirm = (busy: boolean) => renderToStaticMarkup(createElement(ConfirmDialog, { title: "Poistetaanko?", children: "ESIMERKKI OY", confirmLabel: "Poista", busy, onConfirm: () => {}, onCancel: () => {} }));

describe("a button that waits for its request", () => {
  it("carries aria-busy beside disabled while it waits, and neither after", () => {
    const waiting = confirm(true).match(/<button[^>]*>Poista<\/button>/)![0];
    expect(waiting).toContain("disabled");
    expect(waiting).toContain('aria-busy="true"');
    const rest = confirm(false).match(/<button[^>]*>Poista<\/button>/)![0];
    expect(rest).not.toContain("disabled");
    expect(rest).not.toContain("aria-busy");
  });

  it("is so on every submit button disabled by a plain busy or saving flag", () => {
    const bare: string[] = [];
    for (const file of sources(SRC)) {
      for (const m of readFileSync(file, "utf8").matchAll(/<button\b[^>]*type="submit"[^>]*>/g)) {
        const flag = /disabled=\{(busy|saving|finishing)(?:\}| \|\|)/.exec(m[0]);
        if (flag && !m[0].includes(`aria-busy={${flag[1]}`)) bare.push(`${file}: ${m[0].slice(0, 80)}`);
      }
    }
    expect(bare).toEqual([]);
  });

  it("is so on every button disabled by a waiting flag, but the ones listed with a reason", () => {
    const bare: string[] = [];
    for (const file of sources(SRC)) {
      for (const tag of buttonTags(readFileSync(file, "utf8"))) {
        if (!WAITING.test(tag) || tag.includes("aria-busy") || /\sbusy[={ ]/.test(tag)) continue;
        const where = relative(SRC, file).replaceAll("\\", "/");
        if (NOT_OWN_ACTION.some(([f, needle]) => f === where && tag.includes(needle))) continue;
        bare.push(`${where}: ${tag.replace(/\s+/g, " ").slice(0, 90)}`);
      }
    }
    expect(bare).toEqual([]);
  });

  it("finds the opening tag across lines and arrows, passes a busy button, fails a bare one", () => {
    const tags = (src: string) => buttonTags(src).filter((t) => WAITING.test(t) && !t.includes("aria-busy") && !/\sbusy[={ ]/.test(t));
    expect(tags("<button\n  disabled={busy}\n  onClick={() => go()}\n>")).toHaveLength(1);
    expect(tags("<button disabled={busy} aria-busy={busy || undefined} onClick={() => go()}>")).toHaveLength(0);
    expect(tags("<button disabled={text === \"\"} onClick={() => go()}>")).toHaveLength(0);
    expect(tags("<Button disabled={busy} onClick={() => go()}>")).toHaveLength(1);
    expect(tags("<Button busy={busy} onClick={() => go()}>")).toHaveLength(0);
  });
});
