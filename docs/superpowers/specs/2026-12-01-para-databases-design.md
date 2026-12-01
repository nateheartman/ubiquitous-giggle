# PARA on databases — design

Status: approved · 2026-12-01

## Intent

Thought Desk is becoming a work-first tool organised by PARA (Projects, Areas,
Resources, Archives). Today Projects, Areas (courses) and Tasks (assignments)
are fixed records in their own tables, and a project's notes are just the
children of a folder page. That means none of them can take the things the
database system already does well: extra fields, relations, rollups, tags,
views, automations.

The change: **Projects, Areas, Tasks and Notes become real databases**, and the
current Project and Area screens become specialised views over them. The
sidebar is reorganised around PARA, any page can be linked to an Area, and
anything can be archived and found again in one place.

School mode is removed entirely. The person is using the app for work.

## Goals

- Projects, Areas, Tasks and Notes are databases: you can add any field,
  view, relation, rollup or automation to them.
- The Project and Area screens, Home, Calendar and reminders keep working,
  reading from those databases.
- Any page (a plain page, a database, a database row) can be linked to an Area.
- Anything can be archived. An **Archives** section lists everything that's
  archived, in one filterable table, with quick filters for Projects / Areas /
  Resources.
- Sidebar: **Favorites · Projects · Areas · Resources · Archives** (plus the
  top items such as Home and Calendar, and Tags).
- Leave room for a later two-way Google Calendar sync without needing to
  change the shape again.

## Non-goals

- Migrating existing Projects, Areas, Tasks or courses. **Start fresh**: the
  old tables are dropped.
- Building the Google Calendar sync (later, see the last section).
- Changing Calendar events into a database (decided when the sync is built).
- Reworking Flashcards, Galaxy, Meet, Files or Cowork beyond removing their
  references to courses and assignments.

## Anti-goals (would make this a failure even if it works)

- Two systems for the same thing: projects or tasks living both in a fixed
  table and in a database.
- The specialised Project or Area screens quietly breaking because someone
  renamed or reconfigured a field.
- Two devices with sync on each creating their own "Tasks" database, so the
  person ends up with duplicates.
- Archiving that deletes anything, or hides something with no way back.

## Constraints

- Svelte 5 front end, Tauri + Rust + SQLite back end (`src-tauri/src/db.rs`,
  migrations by `PRAGMA user_version`, currently 15).
- Databases already exist: pages with `kind = 'database'`, rows are sub-pages,
  schema in `databases`, `db_properties`, `db_views`, `db_rows`,
  `db_automations`.
- Sync (`docs/sync.md`) merges records field by field with stamps. Pages,
  database rows, properties, views and automations already sync. Any new
  column has to be added to the sync record of its entity.
- All UI text goes through i18n (`src/locales/*`).

## Approaches considered

- **A. Built-in databases (chosen).** The four are ordinary databases, marked
  with a role. Their core fields are tied to the role, so they can't be
  deleted. Everything else is the person's. The specialised screens read the
  databases by role. One system. Biggest rewrite, but nothing needs migrating.
- **B. Keep the fixed tables, show them as databases.** An adapter plus a side
  table for custom fields. Less churn now, but two systems forever, with
  special cases in relations, rollups and automations. Rejected: starting
  fresh removed its main advantage.
- **C. No built-ins; you choose which database plays "Projects".** The most
  flexible, but the screens break when a mapping is missing, and it needs a
  mapping settings screen. Rejected as more setup than wanted.

## The design

### 1. Built-in databases

On first launch, four databases are created. Each has a **role**, kept in a
new `databases.role` column (`'projects' | 'areas' | 'tasks' | 'notes' | ''`),
and at most one database per role.

- **Fixed IDs.** Built-ins use deterministic page IDs (e.g. `builtin-tasks`)
  and deterministic property IDs. That way two devices that each create them
  merge into one under sync instead of duplicating.
- **Core fields.** These are tied to the role by property ID. They can be
  renamed, recoloured or hidden in a view, but not deleted or changed to
  another type. Everything else is the person's to add.
- **Can't be trashed.** Built-in databases can't be trashed (they can't be
  archived either).

Core fields (my call; the builder may adjust names):

| Database | Core fields |
|---|---|
| Areas | Name, Color (select), Description (text) |
| Projects | Name, Status (status: Active / Done), Deadline (date), Outcome (text), Area, Tasks (relation ↔ Tasks.Project), Notes (relation ↔ Notes.Project), Progress (rollup: % done of Tasks) |
| Tasks | Name, Status (status: To do / Doing / Done), Due (date with optional time, shown on Calendar), Priority (select: Low / Medium / High), Project (relation ↔ Projects.Tasks), Notes (relation ↔ Notes.Task), Area |
| Notes | Name, Tags (what kind of note it is), Project (relation ↔ Projects.Notes), Task (relation ↔ Tasks.Notes), Area, Created |

**Notes and the inbox.** This mirrors the person's current Notion setup.

- **Tags.** A Notes row's **Tags** says what kind of note it is. It is the
  existing page-level tags (property type `tags`), so the tags are shared with
  the Tags sidebar section and with every other page.
- **Default tags.** These are seeded on first launch and can be edited:
  *Meeting, Idea, Reference, Journal, Research*.
- **Inbox view.** The Notes database's default first view is **Inbox**: notes
  whose Tags is empty, *or* whose Project and Task are both empty. That makes
  the view rule: Tags is empty OR (Project is empty AND Task is empty), built
  with filter groups (§7). Other default views are *All notes* (table) and
  *By tag* (board grouped by Tags).
- **What's a Note.** Notes are anything written about the work: meetings,
  ideas, captures. Plain pages (Resources → Pages) are reference material
  built up over time.

**Quick Capture.**

- *Note* creates a Notes row.
- *To-do* creates a Tasks row.

Both land in their database's inbox or *Unsorted* view until they're filed.
The old Inbox page and its capture-as-child-page behaviour go away.

**Default views.**

- **Tasks:** *Unsorted* (no Project and no Area), *By due date* (a table of
  open tasks sorted by Due), *Board* (by Status) and *Calendar*.
- **Projects and Areas:** a sensible default table view each.

**Dashboards.** People build their own home pages and dashboards from ordinary
pages with linked database views (`DatabaseBlock`, which already exists, with
each view's own filters). Built-ins must work fully as linked views: any view
type, any filter, and *New* rows created from a filtered view pick up that
view's filter values. Settings gets a **Home page** choice: the built-in Home
(the default) or any page. The Home sidebar item then opens that page.

### 2. Area on any page

- **A page-level link.** Every page gets an `area_id` column (nullable),
  pointing at a row of the Areas database. This is one Area per page, like the
  current single `areaId` on a project. Databases and rows are pages, so this
  covers everything.
- **The Area property type.** The existing `course` property type is replaced
  by an **Area** type. It doesn't store a cell: it reads and writes the row's
  page-level `area_id`. A property of this type can be added to any database.
  Projects, Tasks and Notes have it as a core field.
- **Plain pages** get an Area chip in the page header, next to tags.
- **The Area screen** (the renamed `CourseView`) shows everything whose Area is
  this one, grouped: Projects, Tasks, Notes, Resources (other pages and
  databases).
- **Deleting an Area row** clears `area_id` on the pages that pointed at it. It
  only unlinks, the way it does today.
- **Inherited from the Project.** A Task or Note with no Area of its own counts
  as being in its Project's Area. This is computed, not stored. Setting an Area
  directly overrides it. The Area cell shows the inherited value dimmed. Area
  filters, the Area screen and automations all use the effective Area (own,
  else Project's).

### 3. Archive

- **A page-level flag.** Every page gets `archived_at` (nullable). This
  replaces `courses.archived_at` and `projects.archived_at`.
- **What archiving does.** An archived page leaves the sidebar, pickers,
  mentions, search defaults and database views (each view hides archived rows
  unless a filter asks for them). Nothing is deleted.
- **Effectively archived.** Whether something counts as archived is one
  computed check that every list, query, picker, search and Home, Calendar or
  reminder path uses. A page is effectively archived when any of these is
  true:
  - its own `archived_at` is set;
  - any ancestor page is archived, so archiving a page takes its child pages
    and inline databases with it;
  - its database is archived, so an archived database hides all its rows;
  - it's a Task or Note whose Project is archived. It then drops out of Home,
    Calendar, reminders and the Tasks and Notes views, and appears in Archives
    under that project.
- **What's left untouched.** None of the cascades touch the children's own
  flags. Restoring the parent brings everything back.
- **Archiving an Area doesn't cascade.** Its Projects, Tasks and Notes stay
  active and show "Area: archived". Areas are long-lived, and work is usually
  moved first.
- **Done is not archived.** A Project marked *Done* stays listed, quietly, as
  it does today, until it's archived.
- **Archives section.** A single table over every archived page, with columns
  for Name, Type, Area, Archived on and Location. Quick-filter chips: All ·
  Projects · Areas · Resources (anything that isn't a Project or Area row).
  Normal sort and filter controls are on top. Each row has *Restore* and
  *Move to trash*. Restoring puts the item back where it was.

### 4. Sidebar

```
Home
Tasks            ← opens the Tasks database (replaces Assignments)
Calendar
Files · Flashcards · Galaxy …   (unchanged top items)

▾ Favorites                      any starred page, row or database
▾ Projects   ⊞  +                active projects (Done ones quietly); ⊞ opens the database view
▾ Areas      ⊞  +
▾ Resources     +                + asks: new page or new database
  ▾ Databases                    flat list of every database
      ☰ Tasks   🔒
      ☰ Notes   🔒
      ☰ …the person's databases
  ▾ Pages                        the page tree (old "Pages"), with carets
▾ Archives                       opens the Archives table
▾ Tags
```

- **Not in Resources.** The Projects and Areas databases don't appear under
  Resources. Their sections are their home.
- **Databases inside pages.** A database that lives inside a page appears in
  both Databases and in the page tree.
- **Favorites.** Starring a page never moves it.
- **Hiding.** Every section can still be hidden (the existing
  `prefs.sidebarHidden` mechanism). The `SidebarItem` keys change to match.

### 5. Specialised screens

- **Project screen** (`ProjectView`). The same layout as today: outcome,
  deadline, progress, open tasks, notes. It reads a Projects row, its Tasks
  relation and its Notes relation. *New task* and *New note* create rows linked
  to the project. A link opens the full database view of the project's tasks.
  Custom fields the person added show in a properties block (`RowProperties`).
- **Area screen** (from `CourseView`, with the school parts removed). See §2.
- **Home.** "Due soon" and the counts read the Tasks database (Due, Status).
- **Calendar.** Tasks appear by Due, as assignments do today (through the
  date property's `onCalendar`).
- **Reminders.** These read Tasks by Due. The evening-before and morning
  options carry over.
- **The task row / sheet.** `AssignmentRow` and `AssignmentSheet` become thin
  wrappers over a Tasks row (title, status checkbox, due, project, priority),
  or are replaced by the row page plus `RowProperties`. Left to the builder,
  as long as quick-add and tick-off still feel as fast as now.

### 6. Removing School mode

- **Removed:**
  - `mode.ts` and the School/Work choice, in Welcome and in Settings.
  - `grades.ts`, scores and categories, and course weights.
  - Course-only fields: teacher, email, office hours, room.
  - The `courses`, `assignments`, `attachments` and `projects` tables, and
    their sync entities (`course`, `assignment`, `attachment`).
  - The `planner` store's course, assignment and project parts.
  - The "Study log" and other school-flavoured database templates.
  - School wording in the locale files. Work wording becomes the only wording.
- **Events lose `courseId`.** They keep their own colour.
- **`.ics` import** keeps importing events. Its "import as assignments" path
  becomes "import as Tasks" (rows with Due, plus a hidden source-UID field).
- **Stays:** Flashcards, Galaxy, Meet, Files, Cowork, Calendar, Tags,
  automations. Their references to courses become references to Areas, or are
  dropped where Areas make no sense.
- **The migration.** One new schema version. It drops the old tables, adds
  `pages.area_id`, `pages.archived_at` and `databases.role`, and the app
  creates the built-ins on next launch. No data is carried over. The folder
  pages that old courses and projects pointed at stay, as plain pages under
  Resources → Pages.
- **Sync, retired quietly.**
  - The `course`, `assignment` and `attachment` entities are retired. Dropping
    their tables must **not** produce tombstones, so the migration runs before
    the sync triggers are created and the reconciler skips retired entities.
  - Incoming records of those entities are ignored.
  - A device that hasn't upgraded keeps its old data untouched.
  - `projects` never synced, so there's nothing to retire there.
  - The new `pages.area_id` and `pages.archived_at` columns join the `page`
    record's synced fields, and `databases.role` joins the database part of it.
  - Built-ins are seeded with an old stamp, so a real edit on any device always
    wins over another device's fresh seed.

### 7. Filters with and/or groups (like Notion)

Today a view has a flat list of rules plus one `match: 'all' | 'any'`. That
becomes Notion-style advanced filters.

**The model.** A filter is a group, and a group can hold both rules and other
groups:

```ts
type FilterNode = FilterRule | FilterGroup;
interface FilterGroup { id: string; match: 'and' | 'or'; items: FilterNode[] }
```

- **Nesting.** Groups nest up to **3 levels**, the same limit Notion uses. The
  UI stops offering "Add filter group" at the deepest level.
- **Mixing and and or.** Within a group, every connector is the same: the
  first row's *and/or* sets it, and the rows after it follow, as in Notion. To
  combine and with or, you add a group.
- **The panel.** `FilterPanel` shows rules and groups as nested blocks. Each
  rule and each group has a menu with *Duplicate*, *Delete* and *Turn into
  group*. "+ Add filter rule" and "+ Add filter group" sit at every level.
- **The quick chips.** The one-rule filter chips above a view stay for simple
  filters. A view with groups shows a single "Advanced filter (n rules)" chip
  that opens the panel.
- **The same model everywhere.** It's used wherever filters appear:
  - view filters;
  - automation conditions (`conditions` / `conditionMatch`);
  - "edit pages in" targets (`EditTarget`);
  - variable queries (`AutoVar.query`);
  - the Archives table;
  - linked views on dashboards.
- **Old filters.** A stored flat `filters` + `match` is read as one top-level
  group (`all` becomes `and`, `any` becomes `or`). It's written back in the new
  shape when next saved, so no migration is needed. Sync carries the view or
  automation config as it does now.
- **Matching.** `query.ts` evaluates the tree recursively. An empty group
  matches everything.
- **New rows from a filtered view** pick up values only from rules that are
  certain. Those are top-level rules joined by *and*, and rules inside
  and-groups that are joined to the top by *and*. Values from or-branches are
  not filled in.

### 8. Room for Google Calendar later

- **System properties.** A property may be marked `config.system = true`. The
  app writes these and the UI never shows them: not in tables, property menus,
  filters or formulas.
- **On Tasks now.** The Tasks database gets three system properties, left
  empty: `extId` (the external event ID), `extEtag` and `extSyncedAt`. The
  `.ics` import's source UID uses `extId` too.
- **Later.** The sync will need the same for Calendar events (they already have
  `sourceUid`; an etag and last-synced time would be added). It will also need
  to decide whether events become a database. That's out of scope here.

## Decided by the person

- **School mode:** remove it entirely. The app is work-first.
- **Existing data:** start fresh, no migration.
- **Approach:** A, built-in databases.
- **Sidebar:** Pages becomes Favorites (any page can be starred). Resources
  holds two collapsible sub-groups, Databases and Pages, with carets.
- **Archives:** one filterable table of everything archived, split by Projects
  / Areas / Resources.
- **Google Calendar sync:** later. The design should only leave room for it.
- **Notes Tags and inbox:** Notes has a Tags field that says what kind of note it
  is, with a few default tags. Its Inbox view shows notes that are untagged or
  linked to no Project or Task. This mirrors the current Notion setup.
- **Dashboards:** people can build their own home pages and dashboards from
  filtered views.
- **Archiving a Project** hides its Tasks and Notes everywhere. **Archiving an
  Area** doesn't cascade. **Archiving a page** takes its child pages with it.
- **Areas are inherited:** a Task or Note with no Area of its own takes its
  Project's Area.
- **Filters:** they work like Notion. A filter can hold several rules joined by and/or, plus filter groups (each with its own and/or), nested up to 3 levels deep (§7).

## Calls made in this document (check these)

- One Area per page, not several.
- Fixed IDs for built-ins, so sync doesn't duplicate them.
- Built-in databases can't be trashed or archived. Their core fields can be
  renamed but not deleted.
- Tasks becomes a top sidebar item (in place of Assignments), opening the Tasks
  database.
- An archived database hides its rows without flagging each one.
- Notes is a built-in database. A project's notes are its related Notes rows,
  not child pages of a folder.
- Notes' Tags field is the existing page-level tags, not a separate select, so
  it stays shared with the Tags section. The defaults are Meeting, Idea,
  Reference, Journal and Research.
- Quick Capture's note and to-do create Notes and Tasks rows, and the Inbox
  page goes away.
- A "Home page" setting lets any page stand in for the built-in Home.
- Old course and assignment sync records are retired quietly, not deleted on
  other devices.

## Left to the builder

- Exact property names, colours, icons and default view configs.
- Whether the task row and sheet stay as custom components or become the
  generic row page.
- How the "Area" property type is drawn in cells, filters and automations
  (reuse the `course` type's code paths).
- How `planner.svelte.ts` is split up: what's left after courses, assignments
  and projects are gone (events, ICS) may be renamed.
- Test coverage: update the e2e specs that use courses, assignments or
  projects (`project-progress.spec.ts`, `work-mode.spec.ts` and others), and
  add specs for archive/restore, Area on a page, and built-ins under two-device
  sync.
