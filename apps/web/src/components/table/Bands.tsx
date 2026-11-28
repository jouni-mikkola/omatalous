import type { ReactNode } from "react";
import { cellClass, type Column, textOf } from "./columns.ts";
import type { Section } from "./model.ts";
import type { RowGroup, Total } from "./types.ts";
import { t } from "../../text.ts";

/** The head row of one of the reader's groups (the toolbar's grouping): its title, its row count and the page's figure. */
export function SectionHead<R>({ section, columns, figure }: { section: Section<R>; columns: Column<R>[]; figure: { figure: ReactNode; span: number } | null }) {
  return (
    <tr className="rt-group">
      <th colSpan={columns.length - (figure ? figure.span : 0)} scope="rowgroup">
        {section.title || t("table.no_value")}
        <span className="rt-group-count">{section.rows.length}</span>
      </th>
      {figure && (
        <td colSpan={figure.span} className={cellClass(columns[columns.length - 1]!)}>
          {figure.figure}
        </td>
      )}
    </tr>
  );
}

/** The head row of one of the page's groups, with its own figures per column or one figure at the end. `first` and `last` are its place among the groups. */
export function GroupHead<R>({ group: g, columns, summed, first, last }: { group: RowGroup<R>; columns: Column<R>[]; summed: ReadonlySet<string>; first: boolean; last: boolean }) {
  return (
    <tr className={["rt-group", g.adds && g.cells ? (first ? "part-first" : "") : "", g.adds && g.cells && last ? "part-last" : ""].filter(Boolean).join(" ")}>
      {g.cells ? (
        <>
          <th scope="rowgroup" className={cellClass(columns[0]!)}>
            {g.title}
          </th>
          {columns.slice(1).map((c) => (
            <td
              key={c.key}
              className={cellClass(c, summed.has(c.key) ? "sum" : undefined)}
              data-label={c.main || c.headHidden ? undefined : textOf(c)}
              data-rt={c.main ? "main" : undefined}
            >
              {g.cells![c.key] ?? null}
            </td>
          ))}
        </>
      ) : (
        <>
          <th
            colSpan={columns.length - (g.figure === undefined ? 0 : (g.figureSpan ?? 1))}
            scope="rowgroup"
          >
            {g.title}
          </th>
          {g.figure !== undefined && (
            <td colSpan={g.figureSpan} className={cellClass(columns[columns.length - 1]!)}>
              {g.figure}
            </td>
          )}
        </>
      )}
    </tr>
  );
}

/** The foot of a table: the page's totals, each a row of its own. A block's total opens its `series` cells like a row does. */
export function TotalRows<R>({ totals, columns, summed, hasSeries, folded, foldButton }: { totals: Total[]; columns: Column<R>[]; summed: ReadonlySet<string>; hasSeries: boolean; folded: ReadonlySet<string>; foldButton: (key: string) => ReactNode }) {
  return (
    <tfoot>
      {totals.map((total) => (
        <tr key={total.label} className="rt-total" data-series-open={hasSeries && folded.has(`total:${total.label}`) ? "" : undefined}>
          {columns.map((c, i) =>
            i === 0 ? (
              <th key={c.key} scope="row">
                {total.label}
                {hasSeries ? foldButton(`total:${total.label}`) : null}
              </th>
            ) : (
              <td
                key={c.key}
                className={cellClass(
                  c,
                  summed.has(c.key) ? "sum-pad" : undefined,
                )}
                data-label={c.main ? undefined : textOf(c)}
                data-rt={c.main ? "main" : undefined}
              >
                {total.cells[c.key] ?? null}
              </td>
            ),
          )}
        </tr>
      ))}
    </tfoot>
  );
}
