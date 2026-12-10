/**
 * A lender the rows show, typed once: what is owed and on which day, the rate, and the instalment filled with the base
 * the rows show (core `baseInstalment`). One save makes the loan, linked to the lender's series (POST /api/loans), so
 * its balance follows the payments booked after that day. Aloitus and Varat ja velat ask with this one form. A loan
 * whose payments step with a euribor is saved as an annuity on it, with the margin the typed rate holds over the fixing
 * (`withMarginOfRate`), and the form shows what the payments tell (`LoanRead`).
 */
import { LOAN_KINDS, type Loan, type LoanKind, type SetupLoan, isRevolving } from "@banking/core";
import { type FormEvent, useId, useState } from "react";
import { loanCalls } from "../../api.ts";
import { eurosText } from "../../format.ts";
import { t } from "../../text.ts";
import type { LoansAnswer } from "../../types.ts";
import { Button } from "../ui/Button.tsx";
import { Notice } from "../ui/Notice.tsx";
import { formOfProposal, PAYMENT, readForm, withMarginOfRate } from "./form.ts";
import { LoanRead } from "./LoanRead.tsx";
import { KIND_LABEL } from "./labels.ts";
import "../../styles/loans.css";
import "../../styles/setup.css";

/** What the fields need of a lender. */
export type Lender = Pick<SetupLoan, "key" | "name" | "kind" | "kindUnknown" | "baseCents" | "euribor" | "estimate">;

type Key = "balance" | "date" | "rate" | "payment" | "kind";

function Field({ label, error, children }: { label: string; error?: string; children: (ids: { id: string; invalid: true | undefined; describedBy: string | undefined }) => React.ReactNode }) {
  const id = useId();
  return (
    <div className="loan-field">
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      {children({ id, invalid: error ? true : undefined, describedBy: error ? `${id}-error` : undefined })}
      {error && (
        <span id={`${id}-error`} className="field-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

export function LenderFields({ lender, today, answer, children, onSaved }: { lender: Lender; today: string; answer: LoansAnswer; children?: React.ReactNode; onSaved: (loan: Loan) => void }) {
  const [kind, setKind] = useState<LoanKind | "">(lender.kindUnknown ? "" : lender.kind);
  const [typed, setTyped] = useState({ balance: "", date: today, rate: "", payment: lender.baseCents === null ? "" : eurosText(lender.baseCents) });
  const [errors, setErrors] = useState<Partial<Record<Key | "other", string>>>({});
  const [saving, setSaving] = useState(false);
  const set = (change: Partial<typeof typed>) => setTyped({ ...typed, ...change });
  // a card or a credit line has no instalment to plan with
  const planned = kind === "" || !isRevolving(kind);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (kind === "") return setErrors({ kind: t("set.start.need_kind") });
    if (typed.balance.trim() === "") return setErrors({ balance: t("set.start.need_balance") });
    const form = formOfProposal({ key: lender.key, payee: lender.name, [PAYMENT]: lender.baseCents ?? 0, kind }, today, [], answer.loans);
    const payment = planned ? typed.payment.trim() : "";
    // the instalment typed is the one paid: a payment above it shortens the loan
    const stepped = payment !== "" && lender.euribor ? { repayment: "annuity", reference: lender.euribor.reference, rateReviewDate: lender.euribor.nextReview } : {};
    const values = { ...form.values, balanceCents: typed.balance, balanceDate: typed.date || today, rateBp: typed.rate.trim(), [PAYMENT]: payment, repayment: payment === "" ? "" : "fixed_instalment", ...stepped };
    const read = readForm(withMarginOfRate({ ...form, values }, answer.fixings), answer.fixings);
    if (!read.body) {
      const own = { balance: read.errors.balanceCents, date: read.errors.balanceDate, rate: read.errors.rateBp, payment: read.errors[PAYMENT] };
      return setErrors({ ...own, other: Object.values(own).some(Boolean) ? undefined : Object.values(read.errors)[0] });
    }
    setErrors({});
    setSaving(true);
    try {
      onSaved((await loanCalls.add(read.body)).loan);
    } catch (err) {
      setErrors({ other: err instanceof Error ? err.message : String(err) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="lender-fields" onSubmit={(e) => void submit(e)} noValidate>
      {planned && <LoanRead euribor={lender.euribor} estimate={lender.estimate} />}
      {/* the kind the rows guess is a guess: it is always shown, and changed here */}
      {(
        <Field label={t("set.start.kind")} error={errors.kind}>
          {({ id, invalid, describedBy }) => (
            <select id={id} value={kind} aria-invalid={invalid} aria-describedby={describedBy} onChange={(e) => setKind(e.target.value as LoanKind | "")}>
              <option value="">{t("set.start.choose_kind")}</option>
              {LOAN_KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          )}
        </Field>
      )}
      <div className="lender-fields-row">
        <Field label={t("set.start.balance_left")} error={errors.balance}>
          {({ id, invalid, describedBy }) => <input id={id} type="text" inputMode="decimal" autoComplete="off" value={typed.balance} aria-invalid={invalid} aria-describedby={describedBy} onChange={(e) => set({ balance: e.target.value })} />}
        </Field>
        <Field label={t("set.start.balance_date")} error={errors.date}>
          {({ id, invalid, describedBy }) => <input id={id} type="date" max={today} value={typed.date} aria-invalid={invalid} aria-describedby={describedBy} onChange={(e) => set({ date: e.target.value })} />}
        </Field>
        <Field label={t("set.start.rate")} error={errors.rate}>
          {({ id, invalid, describedBy }) => <input id={id} type="text" inputMode="decimal" autoComplete="off" value={typed.rate} aria-invalid={invalid} aria-describedby={describedBy} onChange={(e) => set({ rate: e.target.value })} />}
        </Field>
        {planned && (
          <Field label={t("set.start.payment")} error={errors.payment}>
            {({ id, invalid, describedBy }) => (
              <input id={id} type="text" inputMode="decimal" autoComplete="off" placeholder="?" value={typed.payment} aria-invalid={invalid} aria-describedby={describedBy} onChange={(e) => set({ payment: e.target.value })} />
            )}
          </Field>
        )}
      </div>
      {errors.other && (
        <Notice tone="error" as="p">
          {errors.other}
        </Notice>
      )}
      <div className="lender-fields-actions">
        <Button variant="primary" type="submit" busy={saving}>
          {t("set.start.save")}
        </Button>
        {children}
      </div>
    </form>
  );
}
