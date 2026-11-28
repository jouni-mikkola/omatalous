/** The steps of the Enable Banking registration guide, and the checklist lines of Asetukset. */
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { Button } from "../../components/ui/Button.tsx";
import { t } from "../../text.ts";

export const GUIDE_STEPS = ["signin", "key", "register", "activate", "id"] as const;
export type GuideStepId = (typeof GUIDE_STEPS)[number];
export const STEP_TITLE = { signin: "set.app.step_signin", key: "set.app.step_key", register: "set.app.step_register", activate: "set.app.step_activate", id: "set.app.step_id" } as const;

/**
 * One step of the registration guide. On Asetukset (`calm`) every step shows its text and actions. In the first-run
 * wizard a step is a title with a tick, and only the open one shows its text and actions.
 */
export function GuideStep({ calm, title, done, open, onOpen, pressed, lead, children }: { calm: boolean; title: string; done: boolean; open: boolean; onOpen: () => void; pressed: RefObject<boolean>; lead: ReactNode; children: ReactNode }) {
  if (calm) {
    return (
      <li>
        {lead}
        {children}
      </li>
    );
  }
  return (
    <WizardStep title={title} done={done} open={open} onOpen={onOpen} pressed={pressed} lead={lead}>
      {children}
    </WizardStep>
  );
}

function WizardStep({ title, done, open, onOpen, pressed, lead, children }: { title: string; done: boolean; open: boolean; onOpen: () => void; pressed: RefObject<boolean>; lead: ReactNode; children: ReactNode }) {
  const heading = useRef<HTMLElement>(null);
  // a step that opens after a press takes the focus, so it is not lost with the button that was pressed
  useEffect(() => {
    if (open && pressed.current) {
      heading.current?.focus();
      pressed.current = false;
    }
  }, [open, pressed]);
  return (
    <li className={`guide-step${done ? " done" : ""}`} aria-current={open ? "step" : undefined}>
      <div className="guide-title">
        {open ? (
          <strong ref={heading} tabIndex={-1}>
            {title}
          </strong>
        ) : (
          <Button variant="link" aria-expanded={false} onClick={onOpen}>
            {title}
          </Button>
        )}
        <span className="sr-only"> {t(done ? "start.done" : "set.app.step_open")}</span>
      </div>
      {open && (
        <>
          {lead}
          {children}
        </>
      )}
    </li>
  );
}

/**
 * One line of the checklist. Each line is worded as done ("Salausavain luotu") and the tick or dash before it has no
 * text, so a screen reader is told in words whether the step is done or still open.
 */
export function Step({ done, children }: { done: boolean; children: ReactNode }) {
  return (
    <li className={done ? "done" : undefined}>
      {children}
      <span className="sr-only"> {t(done ? "start.done" : "set.app.step_open")}</span>
    </li>
  );
}
