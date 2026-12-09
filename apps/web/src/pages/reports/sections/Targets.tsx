// Decision: whether to hold back on a category this month: what it has cost so far beside the target the household set
import { type FormEvent, useId, useState } from "react";
import type { CategoryTarget } from "@banking/core";
import { ReportPanel } from "../../../charts/forms/parts.tsx";
import { css } from "../../../css.ts";
import { Chip } from "../Bento.tsx";
import { Button } from "../../../components/ui/Button.tsx";
import { Notice } from "../../../components/ui/Notice.tsx";
import { api } from "../../../api.ts";
import { money, parseEuros } from "../../../format.ts";
import { t } from "../../../text.ts";
import type { ReportContext, ReportSection, SectionProps } from "../types.ts";

/** One target with the month so far; `spentCents` is null while the month has no usual figure by day, so only the target is drawn. */
interface Row {
  category: string;
  targetCents: number;
  spentCents: number | null;
  usualCents: number | null;
  overCents: number;
}

const eur = (cents: number) => money(cents, false);

/** The rows are the server's: its order (the one most over first) and its figures, nothing added up here. */
function rowsOf(ctx: ReportContext): Row[] {
  const r = ctx.data.targets;
  if (!r) return [];
  return r.figures ?? r.targets.map((x) => ({ category: x.category, targetCents: x.monthlyCents, spentCents: null, usualCents: null, overCents: 0 }));
}

/** The whole list goes in one PUT: the targets as stored, with this category set (cents above 0) or left out (null). */
async function saveTargets(ctx: ReportContext, category: string, cents: number | null): Promise<void> {
  const kept: CategoryTarget[] = (ctx.data.targets?.targets ?? []).filter((x) => x.category !== category);
  await api("/api/targets", { method: "PUT", body: { targets: cents === null ? kept : [...kept, { category, monthlyCents: cents }] } });
  ctx.reload?.();
}

function TargetForm({ ctx }: { ctx: ReportContext }) {
  const categoryId = useId();
  const amountId = useId();
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const options = ctx.meta.categories.filter((c) => c.kind === "expense");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const cents = parseEuros(amount);
    if (!category || cents === null || cents < 0) {
      setProblem(t("rpt.tg_bad_input"));
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await saveTargets(ctx, category, cents > 0 ? cents : null);
      setAmount("");
    } catch (err) {
      setProblem(err instanceof Error ? err.message : t("rpt.tg_failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="tg-form" onSubmit={submit}>
      <label htmlFor={categoryId}>
        <span className="field-label">{t("rpt.sm_category")}</span>
        <select id={categoryId} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">{t("rpt.tg_pick")}</option>
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label htmlFor={amountId}>
        <span className="field-label">{t("rpt.tg_amount")}</span>
        <input id={amountId} type="text" inputMode="decimal" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <Button type="submit" variant="primary" busy={busy}>
        {t("rpt.tg_save")}
      </Button>
      {problem && (
        <Notice tone="error" role="alert">
          {problem}
        </Notice>
      )}
    </form>
  );
}

function Targets({ ctx }: SectionProps) {
  const rows = rowsOf(ctx);
  const [problem, setProblem] = useState<string | null>(null);
  const remove = async (category: string) => {
    setProblem(null);
    try {
      await saveTargets(ctx, category, null);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : t("rpt.tg_failed"));
    }
  };
  const toDay = ctx.data.targets?.figures != null;
  // one scale per row: the bar runs to the largest of the target, the sum so far and the usual month
  const rowOf = (x: Row) => {
    const spent = toDay ? x.spentCents : null;
    const scale = Math.max(1, x.targetCents, spent ?? 0, x.usualCents ?? 0);
    return (
      <li key={x.category} className={x.overCents > 0 ? "q-goal is-over" : "q-goal"}>
        <span className="q-goal-name">{ctx.label(x.category)}</span>
        <span className="q-goal-side">
          <span className="q-goal-figs">
            {spent !== null && (
              <>
                <span className="sr-only">{t("rpt.tg_so_far")} </span>
                {eur(spent)} /{" "}
              </>
            )}
            <span className="sr-only">{t("rpt.tg_target")} </span>
            {eur(x.targetCents)}
          </span>
          {x.overCents > 0 && (
            <Chip tone="bad">
              <span className="tg-over">{t("rpt.tg_over_by", { sum: eur(x.overCents) })}</span>
            </Chip>
          )}
          <Button variant="link" aria-label={t("rpt.tg_remove_of", { name: ctx.label(x.category) })} onClick={() => remove(x.category)}>
            {t("rpt.tg_remove")}
          </Button>
        </span>
        {spent !== null && (
          <span className="q-goal-bar" aria-hidden="true">
            <span className="q-goal-fill" ref={css({ width: `${(spent / scale) * 100}%` })} />
            <span className="q-goal-tick" ref={css({ left: `${(x.targetCents / scale) * 100}%` })} />
            {x.usualCents !== null && <span className="q-goal-usual" title={t("rpt.tg_usual")} ref={css({ left: `${(x.usualCents / scale) * 100}%` })} />}
          </span>
        )}
      </li>
    );
  };
  return (
    <ReportPanel id={section.id} title={section.title}>
      {rows.length > 0 && <ul className="q-goals">{rows.map(rowOf)}</ul>}
      {problem && (
        <Notice tone="error" role="alert">
          {problem}
        </Notice>
      )}
      {rows.length === 0 && <p>{t("rpt.tg_empty")}</p>}
      <TargetForm ctx={ctx} />
    </ReportPanel>
  );
}

export const section: ReportSection = {
  id: "tavoitteet",
  get title() {
    return t("rpt.sec_targets");
  },
  order: 35,
  page: "reports",
  open: true,
  reports: ["targets"],
  Component: Targets,
};
