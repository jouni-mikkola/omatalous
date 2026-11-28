import { cellClass, type Column, FIGURE, textOf, valueOf } from "./columns.ts";
import { SortHead } from "./Cells.tsx";
import type { HeadCell, TableProps } from "./types.ts";
import type { TableView } from "./view.ts";

const spanOf = (h: HeadCell) => ({
  key: h.key,
  colSpan: h.colSpan,
  rowSpan: h.rowSpan,
  className: h.className,
});

/** The head of a table: the upper row of a two-row head, then one cell per column, pressable where the column sorts. */
export function TableHead<R>({ columns, headTop, sort, onSort }: { columns: Column<R>[]; headTop: TableProps<R>["headTop"]; sort: TableView["sort"]; onSort: (key: string) => void }) {
  return (
    <thead>
      {headTop && (
        <tr>
          {headTop.cells.map((h) => (
            <th
              {...spanOf(h)}
              scope={h.colSpan && h.colSpan > 1 ? "colgroup" : "col"}
            >
              {h.hidden ? <span className="sr-only">{h.label}</span> : h.label}
            </th>
          ))}
        </tr>
      )}
      <tr>
        {columns
          .filter((c) => !headTop?.covered?.includes(c.key))
          .map((c) => {
            const value = valueOf(c);
            if (!value || c.headHidden) {
              return (
                <th key={c.key} scope="col" className={cellClass(c, c.headClass)}>
                  {c.headHidden ? <span className="sr-only">{textOf(c)}</span> : c.label}
                </th>
              );
            }
            const dir = sort?.key === c.key ? sort.dir : null;
            return (
              <SortHead
                key={c.key}
                label={c.label}
                dir={dir}
                numeric={FIGURE.includes(c.kind)}
                className={cellClass(c, c.headClass)}
                onSort={() => onSort(c.key)}
              />
            );
          })}
      </tr>
    </thead>
  );
}
