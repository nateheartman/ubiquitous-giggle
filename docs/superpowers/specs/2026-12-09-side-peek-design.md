# Side peek for database rows — design

Date: 2026-12-09
Status: draft for approval

## Intent

Skimming a database is slow today: every row click replaces the whole page,
and getting back means Back plus finding your place again. A side peek opens
the row's page in a panel that slides over the right of the page area, so the
database stays put underneath and you can move from row to row quickly.

The behavior is Notion's side peek. It applies **only to opening a page from a
database row**, in a full-page database, an inline (embedded) database, or a
linked view. Every other click (sidebar, search, links, calendar view, galaxy,
etc.) keeps opening the full page.

## Goals

- A plain click on a database row opens it in a side peek by default.
- Each database view can change that default: **Open pages in: Side peek / Full page**.
- Modifier keys on a row: **Shift+click → new tab**, Cmd/Ctrl+click → new tab
  (same as the sidebar), **Alt+click → split view** (same as the sidebar).
- From the peek, you can step to the previous/next row, open the full page, or close.
- The peek slides in and out (respecting reduced motion).

## Non-goals

- Peek for non-database clicks (sidebar, links, search, backlinks, home, the app calendar).
- A centered/modal peek ("center peek").
- Saving the peek across restarts or tabs. It's temporary.
- Changing split view's behavior.

## Anti-goals (failure even if it "works")

- Two live editors on the same page at once (e.g. peek and split both editing one row).
- The peek feeling like a second split view: it must be quick to dismiss and
  must not reflow the database underneath.
- Shift+click on table **cells** losing range selection. Shift only means "new
  tab" on the things that open a row (title/open button, card, list line,
  calendar/timeline item), not on cells.

## Constraints

- Svelte 5 runes app (`thought-desk`). Navigation goes through `store.open` /
  `store.go`; tabs through `tabs.openPage`; split through `split.show`.
- `PageView` and `DatabaseView` can already be mounted twice (see `SplitPane.svelte`).
- View options live in `ViewConfig` (`src/lib/types.ts`) and are edited in
  `src/lib/db/ViewSettings.svelte`. They save and sync with the database.
- UI strings go through i18n (`src/lib/i18n/en.ts`, see `docs/TRANSLATING.md`).
- Motion goes through `src/lib/motion.ts` (honors `prefers-reduced-motion`).

## Approaches considered

**A. A new peek panel of its own. Chosen.** A new `PeekPane` component and a
small `peek` store. It overlays the page area, reuses `PageView`/`DatabaseView`,
and isn't persisted. It keeps split view unchanged and lets the peek have
temporary, overlay rules (Esc, click outside, row stepping). Cost: some
overlap with SplitPane's page loading and header, kept small by pulling the
loading into a shared helper.

**B. A "peek mode" on SplitPane.** Less new code at first, but one component
would carry two sets of rules (persisted vs. temporary, side by side vs.
overlay). Alt+click into split while peeking gets confusing. Rejected.

(A centered modal peek was ruled out: the user wants the slide-over.)

## Design

### Per-view setting

- `ViewConfig.openIn?: 'peek' | 'page'`. Unset means `'peek'`, so existing
  views get the peek right away. *(Builder's call: unset = peek, per the user's preference.)*
- `ViewSettings.svelte` gets an **Open pages in** row (Segmented: Side peek /
  Full page) for every view type that lists rows: table, board, list, gallery,
  calendar, timeline. Not for form views, which open full page as today.
  *(Builder's call.)*

### One way to open a row

A new helper, e.g. `openRow(id, { view, order, event })` in a new
`src/lib/peek.svelte.ts` (or next to it), that every row-opening site calls
instead of `store.open`:

| Input | Result |
|---|---|
| Shift or Cmd/Ctrl held | `tabs.openPage(id, { focus: false })` (background tab, like the sidebar's Cmd+click) |
| Alt held | `split.show(id)` |
| plain, view's `openIn` is `'page'` | `store.open(id)` |
| plain, `'peek'` (default) | `peek.show(id, order)` |

`order` is the row ids in the order the view shows them (after filters, sorts,
and groups, with collapsed groups left out), used for previous/next.

Sites to switch (from current code): `TableView` (open button, Mod+Enter),
`Card` (board/gallery click, Enter, menu "Open"), `ListView` (line click, menu
"Open"), `db/CalendarView`, `TimelineView` (title, Enter, click-to-open after
move), and `DatabaseView.addRow` for non-table views (new rows open the way the
view opens pages, and the title gets focus). The table's open-button tooltip
reads "Open in side peek" or "Open as page" to match.

Not switched: `DatabaseView`'s embedded title button ("open full page" of the
database itself), `TemplatesPanel`, `RowProperties` links, `FormView`.
Relation chips (`Value.svelte`) inside a view follow that view's setting.
Elsewhere (e.g. on a row page's properties) they open the full page.
*(Builder's call on relation chips.)*

### The peek store (`peek`)

- `pageId: string | null`, `order: string[]`. In memory only.
- `show(id, order)`, `close()`, `prev()`, `next()` (stop at the ends, no
  wrap-around), `expand()`: closes the peek and `store.open(id)`.
- Closes when main navigation moves (the store's place changes), when the
  active tab changes, or when the peeked page is deleted/trashed.
- Width: remembered in prefs (`peekWidth`), resizable by dragging the left
  edge, with sensible min/max (about 380px up to 70% of the page area).
  *(Builder's call.)*

### The panel (`PeekPane.svelte`)

- Mounted once in `App.svelte`, positioned over the right edge of the whole
  page area (over the split pane too, if it's open). No dimmed backdrop, so
  the database stays readable and clickable.
- Header: ⤢ Open as full page · ↑ ↓ previous/next row (disabled at the ends) ·
  ✕ close. The page's icon/title shows in the body as usual.
- Body: the row's `PageView`, loaded the same way SplitPane loads its page.
  Pull that loading (flush, `api.getPage`, cancel on change, reload on shared
  room change) into a shared helper both panes use.
- **Duplicate rule:** if the row is the page already shown in the main view or
  in the split pane, the peek doesn't mount a second editor. It shows a short
  note ("Open beside you") with a button that closes the peek. Same idea as
  `split.duplicate`.
- Clicking another row while peeking switches the peek to that row. A click
  anywhere else outside the panel closes it. Esc closes it, unless an editor
  popup or menu inside the peek uses that Esc first.
- Keyboard: previous/next row get shortcuts registered in
  `shortcuts.svelte.ts` (so they show up in the editable list). The builder
  picks combos that don't clash, e.g. Mod+Shift+↑ / ↓ while the peek is open.
- Slides in from the right on open and out on close using `motion.ts`.
  Switching rows swaps content without re-sliding.
- Focus: opening the peek moves focus into it. Closing returns focus to the
  row that opened it, where possible.

### Strings

New i18n keys in `en.ts` (+ pseudo locale): "Open pages in", "Side peek",
"Full page", "Open in side peek", "Open as full page", "Previous row",
"Next row", "Close peek", the duplicate note, and the two shortcut names.

### Tests

- Unit: `openRow` routing (modifiers × setting) and the `peek` store
  (prev/next ends, closing on navigation and tab change).
- E2E (`tests/e2e/peek.spec.ts`): a click opens the peek in table/board/list.
  Stepping works. ⤢ opens the full page. Esc and a click outside close it.
  Setting the view to Full page switches to full navigation. Shift+click
  opens a background tab. Alt+click opens split. The duplicate rule holds.
  Inline and linked views also peek. Shift+click on table cells still
  range-selects.

## What's left to the builder

Exact component split and file names, the shortcut combos, the width bounds,
how "click outside" is detected (without stealing clicks meant for rows),
and the animation curve/duration within `motion.ts` conventions.
