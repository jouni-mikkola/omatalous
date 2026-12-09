# 0050 The look: panels, one figure each, and a dark sidebar

Supersedes the direction "Grafiitti" of [ADR 0022](0022-look-tokens-and-font.md): the sections without a box, the radii
of 0 to 4 px, the single popup shadow. The font, the tokens, the one light theme, the layers and rule 40 of 0022
stay.

## Context

The pages were headings and hairlines over long tables. The household reads the app for a few minutes, and the page
gave no answer at a glance: figures were in sentences, lists of money had no picture, and every page looked the same.
The comparison with other finance apps showed that a page of panels, each with one figure and one picture, is read
faster than a column of sections.

## Decision

- A page is a grid of panels. A panel is white on the pale page, with `--radius-m`, a hairline edge and the soft lift
  `--panel-shadow`. It has a kicker (two to four upper-case words) or a name, one figure that answers its question, and
  a visual. Wide screens use two or three columns, a phone one.
- The comparison of a figure is a chip or a mark on a bar. A sentence stands only for a cause or an action.
- Every list of money in a panel carries a visual: a share bar, a progress bar, a bullet bar with a tick for the usual,
  a sparkline, a timeline or a calendar. A full list of rows stays `Table.tsx`.
- Dark ink is the identity: the sidebar from 1100 px, the fixed tab bar under it, and one hero panel on the front page.
  Colour is for meaning: in, out, the category series, the estimate hatch and one accent.
- Radii are 6, 8 and 14 px and a pill. Two shadows: `--panel-shadow` and `--pop-shadow`. Strokes, gaps and the sidebar
  width are tokens too, so rule 40 stays at zero for new code.
- Font: IBM Plex Sans Variable stays (ADR 0022).
- Tavallinen kuukausi sets the mean income against the usual spending. Both are means over the same complete months;
  the usual spending leaves out the large purchases (a car), which income has no counterpart of. Without large purchases
  the figure is the mean net, give or take a cent of rounding.
- The figures of a panel are fields of the answer, and so is the colour of a category: `tint` is its place among the
  six largest everyday spending categories of the last twelve complete months (`categoryTints`), ranked by the own view's rows in
  every view, so Oma and Koko talous show one colour for a category.
  Everyday spending leaves out debt service, a card bill with no breakdown, transfers and the large purchases of the
  `large` policy (a car), so the colours mark where everyday money goes and a loan never takes one. Every
  answer that shows a category carries it: the front page's categories and latest rows, Tapahtumat's rows,
  Kauppiaat's merchants and the category tiles and share bar of the spending reports. It does not depend on the page, the period or a filter, so a category keeps its colour from
  month to month; one outside the six has none. A merchant's initials disc is neutral.
- The change chips of Tapahtumat's month panel are the front page's comparison: the same days of the month before, with
  the fixed costs matched up, for the whole running month. Under a filter, or for any other period, the same filter is
  read over the days before.
- A chart no longer needs a table view. A chart whose exact figures a reader may need keeps it; a small chart in a panel
  has its figures as text. The legend stays where a chart has more than one series.
- The repo rules that held the old look are removed or rewritten: the list of files that may import `Card` (rule 41) is
  gone, because `Card` (`components/ui/Card.tsx`) is the panel and any page may use it. Rule 40 (tokens), the contrast
  tests and the one-light-theme checks stay. The test that held the shadows to one now holds them to two.

## Rejected

- Keeping the hairline sections and adding only a chip: the page stays a column of tables.
- A dark theme as a second look: it doubles the contrast tests and the pictures to check ([ADR 0022](0022-look-tokens-and-font.md)).
- A violet or gradient hero: it is the look of a generated page. The hero is plain ink with one figure and a drawn line.

## Consequences

- A new look value is a line in `tokens.json` and a run of `pnpm tokens`.
- `docs/DESIGN.md` has the principles, the components and the forbidden list.
- Each page of the app is moved to panels in its own change. A page not yet moved still reads as a panel through `.card`.
