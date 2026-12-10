/**
 * The view of a table the reader chose: the search, the chip, the grouping and the sort. A table keeps it in its own
 * state until a page hands it over (`view` and `onView` of Table).
 */
import { nextSort, type Sort } from "./sort.ts";

export type TableView = {
  /** The words in the search box. */
  query: string;
  /** The key of the chosen chip; null is "Kaikki". */
  chip: string | null;
  /** The key of the column the rows are grouped by; null is no grouping. */
  group: string | null;
  sort: Sort<string>;
};

export const EMPTY_VIEW: TableView = { query: "", chip: null, group: null, sort: null };

/** A press on a head: the next step of that column's cycle, in the view. */
export const pressSort = (view: TableView, key: string, textKeys: readonly string[]): TableView => ({ ...view, sort: nextSort(view.sort, key, textKeys) });

/**
 * The length from which a list is worth searching and saving as a file. The one place for it. Ten rows fit a desktop screen
 * and nearly a phone's, so the eye finds a row faster than a search box does; above ten it starts to lose. A short table
 * (the security log, the members, the accounts) has no search box and no CSV link: both only add controls to look past.
 */
export const LONG_LIST_ROWS = 10;
