import { lazy, type ReactNode, Suspense, useEffect, useRef } from "react";
import { t } from "../../text.ts";
import type { Meta } from "../../types.ts";
import { Button } from "../ui/Button.tsx";
import { useInPlaceForm } from "../ui/in-place-form.ts";

// The form and the reader of a loan's text or picture load when the form opens, not with the page that has the button.
const AddLoan = lazy(async () => ({ default: (await import("./AddLoan.tsx")).AddLoan }));

/** The line a panel says after a save of new loans. */
const savedText = (count: number): string => t(count === 1 ? "set.loans.loan_saved" : "set.loans.loans_saved");

/**
 * Lisää laina for a panel's head and the form it opens under the head. The button stays in the head, so the focus goes
 * back to it when the form closes, by a button of the form or by Escape. `say` tells what was saved.
 */
export function useAddLoan(meta: Pick<Meta, "accounts" | "today">, say?: (text: string | null) => void): { opener: ReactNode; form: ReactNode } {
  const { open, setOpen, region } = useInPlaceForm();
  const opener = useRef<HTMLButtonElement>(null);
  const was = useRef(open);
  useEffect(() => {
    if (was.current && !open) opener.current?.focus();
    was.current = open;
  }, [open]);
  return {
    opener: (
      <Button
        ref={opener}
        aria-expanded={open}
        onClick={() => {
          say?.(null);
          setOpen(true);
        }}
      >
        {t("set.loans.add_loan")}
      </Button>
    ),
    form: open && (
      <div {...region}>
        <Suspense fallback={null}>
          <AddLoan meta={meta} onSaved={(count) => say?.(savedText(count))} onClose={() => setOpen(false)} />
        </Suspense>
      </div>
    ),
  };
}
