# Design

How the web app looks and why. The decision is in [ADR 0050](adr/0050-panels-and-figures.md), which changed
[ADR 0022](adr/0022-look-tokens-and-font.md). The words of the interface are in [UI_STYLE.md](UI_STYLE.md). This page is
for a person who builds a page or a chart.

## Principles

- A page is a grid of panels, not a column of headings and tables. Each panel answers one question and leads with one
  figure. A wide screen has two or three columns, a phone has one.
- A page opens with a few figures. Each figure leads to the rows behind it. A view that answers no question the
  household has is not built.
- A figure and its comparison stand together, and the comparison is a chip (`▲ 255 € vs. marraskuu`) or a mark on a
  bar, never a clause of a sentence. A figure with no comparison is a number the reader cannot judge.
- Every list of money carries a visual: a share bar, a progress bar, a bullet bar with a tick for the usual, a
  sparkline, a timeline or a calendar. A merchant has its initials on a disc, a bank has its logo.
- A sentence stands only where no figure can say it: a cause or an action. Never a caption that repeats the figure,
  never an introduction of a view, never three figures in a sentence.
- The look is one light theme, "Nordic ledger": a cool pale page, white panels with a round corner and a low lift, and a
  dark ink (`--ink`) as the identity: the sidebar, the phone tab bar and the hero panel. Text is dark at 7 to 1 or more,
  parts of the interface are at 3 to 1 or more, and no meaning rests on a colour alone: a status has a sign or a word
  beside its colour.
- Colour carries meaning only: money in (`--good`), money out (`--bad`), the category series, the hatch of an
  estimate and the one accent.

## Tokens

`apps/web/design/tokens.json` is the only place where the look is set. It is in the Design Tokens format (2025.10).
A value of the look is a line in it. `pnpm tokens` writes two files from it, and a test fails when either differs
from the source:

- `apps/web/src/styles/tokens.css`: the custom properties, in `@layer tokens`. A token's CSS name is its key with two
  dashes in front, so the key `surface-2` is `--surface-2`.
- `apps/web/src/design/tokens.ts`: the same values for script. Charts and other code take colours from `color`,
  `series` and `hex` there. A `.ts` file does not hold a colour of its own.

What there is:

- Surfaces are `--page`, `--surface` and `--surface-2`. `--page` is a cool pale grey, a panel is `--surface`.
- Text colours are `--text`, `--text-2` and `--muted`.
- Lines are `--border` and `--grid`. `--accent` marks what is chosen.
- `--good` is money in and `--bad` is money out, `--good-bg` and `--bad-bg` are the tints of a chip. `--warn` is a
  warning.
- `--estimate-fill` and `--estimate-edge` tint an estimate.
- `--ink` and `--ink-2` are the sidebar and the tab bar. `--hero`, `--on-hero`, `--on-hero-2`, `--on-hero-good`,
  `--on-hero-bad`, `--hero-track` and `--hero-edge` are the dark hero panel and what is drawn on it.
- Role colours are `--role-income`, `--role-spending`, `--role-bills`, `--role-kept`, `--role-debt` and `--role-neutral`.
  A sum has the colour of its role in every chart and table (`bar.tone` of a table column). Each reads at 4.5 to 1 on the
  page and both surfaces.
- Category colours are `--series-1` to `--series-7`, always in that order. None is the green of `--role-income` or the blue of `--role-spending`. The heat ladder has four steps and an ink for
  each.
- The type scale is 12 px, 14 px, 16 px, 20 px, 24 px and 32 px at the browser's default size. Body text is 16 px,
  `--fs-small` (14 px) is the largest secondary size, and `--fs-label` (12 px) is for chart axis ticks and chart labels
  and the labels of the phone tab bar, the count chip of the header and the initials disc of a mark. Their tokens start
  with `--fs-` and are in rem, as are the line heights, `--sp-*`, `--pad`, `--gap`, the sidebar and tab bar sizes and the
  register's width, so the browser's font size setting scales the page. A touch target stays in px (`--tap-min` 44 px,
  `--tap-floor` 24 px) so it never gets smaller. `--control-h` on a finger is `max(44px, 2rem)`.
- One display size, `--fs-display` (3.25 rem), is for the answer number of a page. A figure of a panel is `--fs-fig-l`,
  `--fs-fig-m` or `--fs-fig-s`; the cents of a figure are smaller (`--fs-dec`).
- The kicker is the small upper-case name over a figure (`.kicker`, `--track-name`): two to four words.
- Weights are 400 and 600. Sums and tables use `font-variant-numeric: tabular-nums`.
- The font is IBM Plex Sans Variable. Headlines of a tinted panel and the hero figure use Barlow Condensed (`--font-display`,
  `--w-display`; OFL, files and licence in `apps/web/src/fonts`), at `--fs-find` and `--fs-hero`.
- Space is in steps of 4 px, `--sp-4` to `--sp-48`. A test holds every step to a multiple of 4. `--pad` and `--gap`
  change with the width of the page.
- Radii are `--radius` (a control, a disc), `--radius-s`, `--radius-m` (a panel) and `--radius-pill` (a chip, a bar).
- Strokes are `--hairline` (1 px), `--stroke` (2 px) and `--stroke-l` (3 px). `--gap-hair` is the gap between the
  segments of a share bar.
- Shadows are `--panel-shadow`, the soft lift of a panel, and `--pop-shadow`, for a popup. No other shadow is written.
- Motion is `--t-press`, `--t-state`, `--t-open`, `--t-draw`, `--t-stagger`, `--t-pulse` and `--ease-out`. Under
  `prefers-reduced-motion` the durations are 0.

To change the look, change a value in `tokens.json` and run `pnpm tokens`. To add a value, add a line there.
Never write a px value, a colour, a font-size or a duration by hand in a stylesheet. Repo rule 40 refuses it. The rule also refuses
a token set again outside `tokens.css`, a `setProperty` call, a look value in an inline `style` and a colour in a `.ts`
file. The files that still hold such values are on `tools/repo-rules/css-tokens-baseline.txt`. That list only shrinks.

Stylesheets sit in cascade layers. `base.css` declares them once: `reset, tokens, base, components, pages, utilities`.
A shared part such as the table or the shell is in `components`. A page's own sheet is in `pages`. The rules that
measure something real (`marks.css` and `motion.css`) are in `utilities`. The order of imports does not decide the
cascade. There is no Tailwind and no utility class.

`apps/web/test/contrast.test.ts` measures every colour pair against the numbers above, the text on the hero and the
sidebar too. It also checks that the status colours stay apart for a reader with a colour vision deficiency. When a
token fails, move the colour and leave the test.

## Shell

- From 1100 px the header band is a sidebar of `--side-w` on the left, `--ink`, the full height of the window and fixed
  while the page scrolls: the mark at its top, the pages as a column, Tarkistettavat and the user at its foot.
- Under 1100 px the pages are a tab bar fixed to the bottom of the window (`--tabbar-h`), in `--ink`. The page has
  padding under it so that no content hides behind it.
- The page is a grid of panels. Two columns are a main column and a rail; the heights of the columns are balanced, a
  rail does not run long and empty.

## Components

- Tinted panel (`components/ui/Panel.tsx`, `styles/panel.css`): one subject on a full-bleed tone, `panel-ink`, `panel-teal`,
  `panel-sand` or `panel-lime`, `--radius-panel`. A kicker, the headline (`FindingHeadline`, a plain name or a sentence with its key
  figure in `Accent`), the body and the one action in the foot. The tone's text colours are `--tone-fg` and `--tone-fg2`, its accent
  `--tone-hi`, which `.fig`, `.kicker` and the chip (`Chip`, `.pill`) read, so a figure inside needs no colour of its own. The
  one figure a panel is about is `HeroFigure` (`.fig-hero`).
- Panel (`.card`, `components/ui/Card.tsx`): white on the pale page, `--radius-m`, `--panel-shadow`, a hairline edge. It holds a kicker or a name,
  one figure and its visual. A panel inside a panel is a part of it and has no box of its own. The hero panel is `--hero`
  and is the one dark panel of a page.
- Delta (`.delta`, `delta-good`, `delta-bad`): a small pill with a sign and a figure, in the colour of its meaning. It
  is the comparison of a figure. The removable filter pill is `.chip`.
- Bullet bar: a bar of the figure with a tick for the usual (`.cat-bar`, `.cat-bar-mark`). A share bar is one bar cut
  into the shares of a whole.
- Table: every full list of rows is `components/table/Table.tsx`. A page writes cells and never a `<table>`. Under 600 px
  a row becomes a block, except in a table of three columns or fewer, or with `keepColumns`, which keeps its columns
  while they fit. A row is 32 px high (`--row-h`) with a hairline under it, and Tapahtumat shows at least twelve rows
  on a 1440 x 900 screen. A short summary list inside a panel (the top categories, the coming payments) may be a visual
  list with a bar per row; a full list of rows is the table.
- Measure: a table of three columns or fewer, and a list of a name and a sum, is at most `--measure-list` wide
  (`.rt-wrap[data-few]`), so the eye does not cross the page from a name to its sum. A wider list fills its middle with
  a bar of the row's share.
- Titles have two levels. The display face is the finding of a tinted panel (`.finding`). A list or a table on the
  page's own ground is named by `.list-title`, one sans size, and starts with a capital (`monthTitle` for a month).
- A row that opens shows a chevron that turns, at its end in a list (`.ms-group`, `.review-group`) and at its start in
  a table (`.rt-drill`), and takes the hover ground of a table row.
- Selected state of a choice: the pressed key of `Segmented` in the colours of its ground (lime on ink, ink on sand and
  lime, white with the accent underline on the page). A choice never draws its keys as separate boxes; on a phone the
  keys of a long one stand under each other inside the one box.
- A shortened account or card number is `lastFourMask` (`format.ts`): four dots and the last four characters.
- Loading frame: a page that opens on a tinted panel waits as that panel in its own tone at its drawn height
  (`PanelSkeleton`, the page's rule gives the height), with bars in a shade of the tone. A loader that follows another
  shows its frame at once, and the frame says nothing in words until the wait is long (`Loading`).
- Table toolbar: a table whose columns define something to choose, or that has more than ten rows to search, has one
  toolbar above it (`components/table/Toolbar.tsx`, `styles/toolbar.css`). On the left stand a search box and filter
  chips with the number of rows each leaves ("Kaikki 21"). On the right stands the grouping menu. The search box shows
  only for a list of more than ten rows (`LONG_LIST_ROWS`). "Lataa CSV" is no button of the bar: a long table has it as
  one link under it. The chips, the search text and the grouping come from the column definitions (`chips`, `search`,
  `group`), never from the page. A chip's count is the number of rows the table shows when the chip is chosen. The CSV
  holds the rows shown, in the order shown, with sums as numbers. A table with nothing to choose has no toolbar. The
  sorted column shows an arrow and `aria-sort`. Under 600 px the head is hidden, so the toolbar carries a "Järjestys:"
  choice. An opened row shows its newest transactions under one sentence from the server's figures. Ten rows show at
  most, then "Näytä kaikki" opens Tapahtumat with the same filter. Escape closes the row and the focus returns to it.
- The name strip of a panel (`.card-head`): the name on the left and the panel's one action on the right, in the same
  place in every panel. A status of one line may stand under the name (`.card-sub`).
- Empty line (`.empty`, `Empty` with no title): one line in the secondary colour at the height of a row, so a panel keeps
  its height when its first row comes. A part with nothing to show and nothing to do is not drawn.
- Sync stamp (`.sync-stamp`): one quiet line at the foot of the answer panel of Yhteenveto, when the oldest bank account
  was last fetched; not drawn while a notice tells that time. Old data adds one notice (late: with Hae nyt; action: with
  Yhdistä uudelleen), never more than one, and the action question of Tarkistettavat comes from the same data
  (`GET /api/review`).
- Foot (`.sheet-foot`): drawn only while a fetch runs or is held back, one sentence in the secondary text colour under a
  hairline. The app's name, licence and links are in Asetukset > Turvallisuus, not on every page.
- Key figures: a row of panels, one figure each. The first figure of a page may use the display size.
- Marks: a merchant is its initials on a disc, a bank is its logo. A row has one mark, not an icon beside every field.
- `components/ui/` holds the button, the chip, the tabs and the notice. They read tokens only.

## Charts

- Charts are in `apps/web/src/charts` and read their colours from `src/design/tokens.ts`.
- One axis per chart. A chart whose figures a reader may need to read exactly has a table view with the same numbers;
  a small chart in a panel (a sparkline, a runway) has its figures as text beside it.
- A category's colour is its place among the six largest everyday spending categories of the last twelve complete months
  (`categoryTints` in core, the `tint` field of every answer that shows a category). Debt service, a card bill with no
  breakdown, transfers and large one-off purchases (a car) are not counted and have no colour. It is the same on every page, under
  every filter, in every month and in both views (the own view's rows rank them). A category outside the six has the grey rest colour. A merchant's disc is neutral,
  so a disc never looks like a category.
- The heat ladder runs from the surface to a dark blue. The ink on a step reads at 7 to 1.
- Lines and bars are told apart by more than their hue: a dash, a label or a position.
- A value far above the rest is clipped with a mark, so one month does not flatten the others.

## Forbidden

- Gradients, except the drawn face of a bank card in `holdings.css` and a hatch for an estimate.
- A shadow other than `--panel-shadow` and `--pop-shadow`, and a radius or colour written as a literal.
- Emoji and icons used as decoration. An icon stands for an action or a state and has a name for a screen reader.
- Violet or blue-violet as the accent, and a second accent colour.
- A second theme (a dark one too), `light-dark()`, `prefers-color-scheme` or an attribute that switches the look.
- A centred hero with three cards under it.
- A font other than the one in `--font-body`, and a font size or weight outside the scale.
- A sentence that repeats a figure, introduces a view or explains what the page is.
