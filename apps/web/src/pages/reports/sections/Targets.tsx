// Decision: whether to hold back on a category this month: what it has cost so far beside the target the household set
import { type FormEvent, useId, useState } from "react";
import type { CategoryTarget } from "@banking/core";
import { ReportPanel } from "../../../charts/forms/parts.tsx";
import { type Column, Table } from "../../../components/table/Table.tsx";
import { css } from "../../../css.ts";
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
  const columns: Column<Row>[] = [
    { key: "category", label: t("rpt.sm_category"), kind: "text", rowHead: true, cell: (x) => ctx.label(x.category) },
    ...(toDay
      ? ([
          { key: "spent", label: t("rpt.tg_so_far"), kind: "money", precision: "euros", cents: (x) => x.spentCents },
          { key: "usual", label: t("rpt.tg_usual"), kind: "money", precision: "euros", cents: (x) => x.usualCents },
        ] satisfies Column<Row>[])
      : []),
    { key: "target", label: t("rpt.tg_target"), kind: "money", main: true, precision: "euros", cents: (x) => x.targetCents },
    // the figures of the columns drawn on one scale: the sum so far as the bar, the target as the dark tick, the usual month's as the light one
    ...(toDay
      ? ([
          {
            key: "bar",
            label: "",
            kind: "text",
            csv: false,
            cell: (x) => {
              if (x.spentCents === null) return "";
              const scale = Math.max(1, x.targetCents, x.spentCents, x.usualCents ?? 0);
              return (
                <span className="q-goal-bar" aria-hidden="true">
                  <span className={x.overCents > 0 ? "q-goal-fill is-over" : "q-goal-fill"} ref={css({ width: `${(x.spentCents / scale) * 100}%` })} />
                  <span className="q-goal-tick" title={t("rpt.tg_target")} ref={css({ left: `${(x.targetCents / scale) * 100}%` })} />
                  {x.usualCents !== null && <span className="q-goal-usual" title={t("rpt.tg_usual")} ref={css({ left: `${(x.usualCents / scale) * 100}%` })} />}
                </span>
              );
            },
          },
        ] satisfies Column<Row>[])
      : []),
    ...(toDay
      ? ([{ key: "over", label: t("rpt.tg_over"), kind: "text", cell: (x) => (x.overCents > 0 ? <strong className="tg-over">{t("rpt.tg_over_by", { sum: eur(x.overCents) })}</strong> : "") }] satisfies Column<Row>[])
      : []),
    {
      key: "remove",
      label: "",
      kind: "text",
      csv: false,
      cell: (x) => (
        <Button variant="link" aria-label={t("rpt.tg_remove_of", { name: ctx.label(x.category) })} onClick={() => remove(x.category)}>
          {t("rpt.tg_remove")}
        </Button>
      ),
    },
  ];
  return (
    <ReportPanel id={section.id} title={section.title}>
      {rows.length > 0 && <Table<Row> caption={section.title} rows={rows} rowKey={(x) => x.category} columns={columns} toolbar={false} csv={false} />}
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
  reports: ["targets"],
  Component: Targets,
};
