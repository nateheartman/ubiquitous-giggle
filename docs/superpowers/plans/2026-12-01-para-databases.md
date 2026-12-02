# PARA on Databases Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Projects, Areas, Tasks and Notes built-in databases with Area-on-any-page, archiving, Notion-style filter groups and a PARA sidebar, and remove School mode.

**Architecture:**
- **Built-in databases.** Four ordinary databases (pages with `kind='database'`), marked by `databases.role` and seeded with fixed page and property IDs, so sync merges them across devices.
- **Area and archive on every page.** Both become page columns (`pages.area_id`, `pages.archived_at`) that sync with the page record.
- **The specialised screens** (Project, Area, Home, Calendar, reminders, capture) read the built-ins by role and property ID, never by name.
- **The old tables are dropped.** `courses`, `assignments`, `attachments` and `projects` go, along with the `planner` store's parts for them.

**Tech Stack:**
- **App:** Svelte 5 (runes) + TypeScript (vitest, Playwright e2e against `src/dev-mock.ts`); Tauri 2 + Rust + rusqlite (`cargo test`).
- **Sync:** the record-based HLC sync in `src-tauri/src/sync/`.

**Spec:** `docs/superpowers/specs/2026-12-01-para-databases-design.md`

**Milestones:**
- **M1 (Tasks 1–3):** filter groups. These ship on their own and leave the whole app green.
- **The gap between M2 and M4:** from M2 on, the old planner commands are gone. Until Task 15, only the Rust tests and that milestone's own specs are expected to pass, and the whole app runs end-to-end again after M4. A reviewer can still merge M1 alone.
- **M2 (Tasks 4–7):** the backend schema, sync and built-ins.
- **M3 (Tasks 8–10):** the front-end model, the Area type and archiving.
- **M4 (Tasks 11–15):** screens, the sidebar and removing school.

Before Task 1: `git switch -c feature/para-databases` (from `feature/automations`).

## Global Constraints

- **School mode is removed entirely.** The work wording becomes the only wording, and nothing reads `mode.ts` after Task 15.
- **Start fresh.** No data from `courses`, `assignments`, `attachments` or `projects` is migrated. The folder pages they pointed at stay as plain pages.
- **Fixed built-in page IDs:** `builtin-areas`, `builtin-projects`, `builtin-tasks`, `builtin-notes`. The roles are `'areas' | 'projects' | 'tasks' | 'notes'`, with at most one database per role.
- **Fixed property IDs:**
  - Areas: `title` `color` `description`
  - Projects: `title` `status` `deadline` `outcome` `area` `tasks` `notes` `progress`
  - Tasks: `title` `status` `due` `priority` `project` `notes` `area` `extId` `extEtag` `extSyncedAt`
  - Notes: `title` `tags` `project` `task` `area` `created`
- **Option values:**
  - Projects Status: Active / Done.
  - Tasks Status: To do / Doing / Done.
  - Priority: Low / Medium / High.
  - Default note tags: Meeting, Idea, Reference, Journal, Research.
- **Core properties** (the fixed IDs above) can be renamed, recoloured or hidden, but never deleted or retyped. Built-in databases can't be trashed or archived.
- **System properties** (`config.system: true`, which are `extId` `extEtag` `extSyncedAt`) never appear in any UI: tables, property menus, filters, formulas or forms.
- **One Area per page.** The effective Area is the page's own `area_id`, otherwise its Project's `area_id` (Tasks and Notes only).
- **Effectively archived** means any of these is true:
  - the page's own `archived_at` is set;
  - an ancestor page is archived;
  - its database is archived;
  - it's a Tasks or Notes row whose Project is archived.

  Archiving an Area row does **not** cascade.
- **Filters:**
  - **Groups:** groups of `and`/`or` nest at most **3 levels** deep. Within a group, every connector is the same.
  - **Old filters:** stored flat `filters` + `match` are read as one top-level group (`all` becomes `and`, `any` becomes `or`).
- **Sync:**
  - **Retired entities:** `course`, `assignment` and `attachment` are retired quietly. No tombstones are sent, and incoming records of those entities are ignored.
  - **Seeding:** built-ins are seeded with the stamp `0000000000000-0000-seed`, so any real edit wins.
- **Copy:** all user-facing text goes through i18n (`src/locales/en/*`). `npm run i18n` must pass.

## Review Focus

Each risk below has a test pinned to the task that owns it.

1. **Two devices seed the built-ins before they first sync.** Expect one set of four databases, and a real rename on either device survives. *(Task 6)*
2. **Views and automations saved before this change, with flat `filters` + `match: 'any'`.** Expect them to filter exactly as before, and to round-trip through the panel without losing rules. *(Task 1)*
3. **Archiving a Project with due tasks.** Those tasks vanish from Home "Due soon", Calendar and reminders; restoring brings them back. *(Task 10)*
4. **Renaming core fields** (Tasks "Due" to "Deadline", Projects "Status" to "Stage"). Home, Calendar, ProjectView and reminders keep working, because they look fields up by ID. *(Task 13)*
5. **Deleting an Area row that Projects point at.** The pages are unlinked, tasks lose their inherited Area, and the Area screen for a deleted ID shows an empty state instead of crashing. *(Task 9)*

---

## M1: Filter groups

### Task 1: Filter tree model and evaluation

**Files:**
- Modify: `src/lib/types.ts` (FilterRule area, `ViewConfig`, `Automation.config`, `EditTarget`, `AutoVar`)
- Create: `src/lib/db/filter-tree.ts`
- Test: `src/lib/db/filter-tree.test.ts`

**Interfaces:**
- Produces, in `types.ts`:
  - `export interface FilterGroup { id: string; match: 'and' | 'or'; items: FilterNode[] }`
  - `export type FilterNode = FilterRule | FilterGroup`
  - `ViewConfig.filter?: FilterGroup`. The legacy `filters`/`match` stay optional and are read only.
  - `Automation.config.condition?: FilterGroup`.
  - `EditTarget` filter mode: `{ mode: 'filter'; filter: FilterGroup }`.
  - `AutoVar.query: { db: string; filter: FilterGroup } | null`.
- Produces, in `filter-tree.ts`:
  - `MAX_DEPTH = 3`
  - `isGroup(n: FilterNode): n is FilterGroup`
  - `toTree(filters?: FilterRule[], match?: 'all' | 'any', filter?: FilterGroup): FilterGroup`. It prefers `filter`, otherwise wraps the legacy pair, otherwise returns an empty `and` group.
  - `depthOf(g: FilterGroup): number`
  - `rulesOf(g: FilterGroup): FilterRule[]` (flattened)
  - `mapRules(g: FilterGroup, f: (r: FilterRule) => FilterRule): FilterGroup`, which returns the same object when nothing changed.
  - `testTree(g: FilterGroup, test: (r: FilterRule) => boolean, active: (r: FilterRule) => boolean): boolean`. Inactive rules are skipped, an empty or all-inactive group returns `true`, and an `or` group with no active rules returns `true`.
  - `certainRules(g: FilterGroup): FilterRule[]`. These are the rules reachable from the root through `and` groups only. The root is `and`, or `or` with exactly one item.

- [ ] **Step 1: Write the failing tests** in `filter-tree.test.ts`:

```ts
test('legacy any reads as one or-group', () => {
  const g = toTree([r('a'), r('b')], 'any');
  expect(g.match).toBe('or');
  expect(g.items.map((i) => (i as FilterRule).prop)).toEqual(['a', 'b']);
});
test('stored tree wins over legacy fields', () => expect(toTree([r('a')], 'all', grp('or', [r('z')])).items[0]).toMatchObject({ prop: 'z' }));
test('Notes inbox: tags empty OR (project empty AND task empty)', () => {
  const g = grp('or', [r('tags'), grp('and', [r('project'), r('task')])]);
  const t = (row: Record<string, boolean>) => testTree(g, (x) => row[x.prop], () => true);
  expect(t({ tags: false, project: true, task: true })).toBe(true);
  expect(t({ tags: false, project: true, task: false })).toBe(false);
  expect(t({ tags: true, project: false, task: false })).toBe(true);
});
test('empty and inactive groups match everything', () => {
  expect(testTree(grp('or', []), () => false, () => true)).toBe(true);
  expect(testTree(grp('or', [r('a')]), () => false, () => false)).toBe(true);
});
test('depth counts nested groups', () => expect(depthOf(grp('and', [grp('or', [grp('and', [])])]))).toBe(3));
test('certainRules skips or-branches', () => {
  const g = grp('and', [r('a'), grp('or', [r('b'), r('c')]), grp('and', [r('d')])]);
  expect(certainRules(g).map((x) => x.prop)).toEqual(['a', 'd']);
});
test('mapRules keeps identity when unchanged', () => { const g = grp('and', [r('a')]); expect(mapRules(g, (x) => x)).toBe(g); });
```

  The helpers are `r(prop)` (an `isEmpty` rule) and `grp(match, items)`.

- [ ] **Step 2: Run the tests.** `npx vitest run src/lib/db/filter-tree.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement the types and `filter-tree.ts`** to the signatures above.
- [ ] **Step 4: Run the tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat(db): filter groups model with legacy read`

### Task 2: Wire the filter tree through queries, views and automations

**Files:**
- Modify: `src/lib/db/query.ts:354-406` (`resolveThisPage`, `relationDefaults`, `filterRows`)
- Modify: `src/lib/databases.svelte.ts` (~808, 886, 1181-1194: view resolve, row filtering, new-row defaults)
- Modify: `src/lib/automate.svelte.ts`, `src/lib/db/automation.ts` (conditions, edit targets, variable queries)
- Test: `src/lib/db/this-page.test.ts`, `src/lib/db/automation.test.ts`, `src/lib/db/filter-tree.test.ts`

**Interfaces:**
- Consumes: Task 1.
- Produces (changed signatures):
  - `resolveThisPage(g: FilterGroup, host: (r: FilterRule) => string | null): FilterGroup`
  - `relationDefaults(g: FilterGroup): Map<string, string[]>`, which reads only `certainRules(g)`
  - `filterRows(rows: DbRow[], g: FilterGroup, props: Map<string, Property>, ctx: Ctx, weekStartsSunday?: boolean): DbRow[]`
- **Writers:** every writer saves `filter` and deletes the legacy `filters`/`match` from the config it writes.

- [ ] **Step 1: Update the existing tests to the new signatures and add these tests:**
  - `this-page.test.ts`: "resolves the token inside a nested group".
  - `this-page.test.ts`: "relationDefaults ignores relation rules inside an or-group".
  - `automation.test.ts`: "a legacy rule with conditionMatch any still fires on either condition".
  - `automation.test.ts`: "nested condition group gates the run".
- [ ] **Step 2: Run them.** `npx vitest run src/lib/db`. Expected: FAIL.
- [ ] **Step 3: Implement.** Thread `toTree(...)` through every place that read `filters`/`match`, `conditions`/`conditionMatch` or `query.filters`. To find them: `grep -rnE "\.filters|conditionMatch|\.match\b" src/lib`. Also make `src/dev-mock.ts` evaluate the tree wherever it filters.
- [ ] **Step 4: Run** `npx vitest run && npm run check`. Expected: PASS, 0 errors.
- [ ] **Step 5: Commit.** `feat(db): views and automations evaluate filter groups`

### Task 3: Nested filter panel UI

**Files:**
- Modify: `src/lib/db/FilterPanel.svelte`
- Create: `src/lib/db/FilterGroupBlock.svelte` (recursive: one group, its rules and its child groups)
- Modify: the view header chips (where `FilterPanel` is opened from `DatabaseView.svelte`), `src/lib/db/AutomationsPanel.svelte`, `src/lib/db/ActionsEditor.svelte` (edit target)
- Modify: `src/locales/en/database.json` (new keys `database.filter.addRule`, `addGroup`, `turnIntoGroup`, `and`, `or`, `advanced` (`"Advanced filter ({count} rules)"`), `where`)
- Test: `tests/e2e/database-filter-groups.spec.ts`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces: `FilterGroupBlock` with props `{ group: FilterGroup; depth: number; dbId: string; onchange: (g: FilterGroup) => void }`.

**Behaviour:**
- **Connectors.** The first row shows "Where". The second row shows an and/or dropdown that sets the group's `match`, and later rows show that word read only.
- **Menus.** Each rule and group has a menu: Duplicate, Delete, Turn into group.
- **Add buttons.** "+ Add filter rule" and "+ Add filter group" sit at every level. "Add filter group" is hidden when `depth === MAX_DEPTH`.
- **The chip.** A view whose tree is a single `and` group of rules keeps today's one-chip-per-rule bar. Otherwise the bar shows one "Advanced filter (n rules)" chip.

- [ ] **Step 1: Write the e2e spec:**
  - Build "Status is Done OR (Priority is High AND Due is empty)" on a table. Expect the matching row count.
  - Reload and expect the same count and the "Advanced filter (3 rules)" chip.
  - At depth 3, "Add filter group" is absent.
- [ ] **Step 2: Run it.** `npx playwright test tests/e2e/database-filter-groups.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the components and keys.
- [ ] **Step 4: Run** `npx playwright test tests/e2e/database-filter-groups.spec.ts tests/e2e/database-views.spec.ts tests/e2e/database-automations.spec.ts && npm run i18n`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(db): Notion-style nested filter panel`

---

## M2: Backend schema, sync, built-ins

### Task 4: Schema v16 (drop school tables, add area, archive and role)

**Files:**
- Modify: `src-tauri/src/db.rs`
  - add `SCHEMA_V16` and the `migrate()` step to `user_version = 16`;
  - `meta_from_row`, `list_pages` and `PageMeta` gain `area_id: Option<String>` and `archived_at: Option<i64>`.
- Modify: `src-tauri/src/databases.rs` (`Database` gains `role: String`; `list_databases` reads it)
- Delete: `src-tauri/src/projects.rs`. Strip `courses`, `assignments`, `attachments` and their commands from `src-tauri/src/planner.rs` (events and occurrences stay), along with their registrations in `commands.rs` and `main.rs`.
- Modify: `src/lib/types.ts`: `PageMeta.areaId: string | null`, `PageMeta.archivedAt: number | null`, `DatabaseSchema.role: '' | 'areas' | 'projects' | 'tasks' | 'notes'`. Remove `Course*`, `Project*`, `Assignment*`, and `CalEvent.courseId`.
- Test: the `db.rs` tests module

**SCHEMA_V16:**
- `DROP TABLE attachments; DROP TABLE projects; DROP TABLE assignments; DROP TABLE courses;`
- `ALTER TABLE events DROP COLUMN course_id;`
- `ALTER TABLE pages ADD COLUMN area_id TEXT;`
- `ALTER TABLE pages ADD COLUMN archived_at INTEGER;`
- `CREATE INDEX pages_area ON pages(area_id);`
- `ALTER TABLE databases ADD COLUMN role TEXT NOT NULL DEFAULT '';`
- `CREATE UNIQUE INDEX databases_role ON databases(role) WHERE role <> '';`

The migration must run before `sync::records::create_triggers`. It already does, because triggers are TEMP and created on open. Keep it that way.

- [ ] **Step 1: Write the failing tests:**
  - `v16_drops_school_tables_and_adds_page_columns`. Open a v15 fixture that has a course, an assignment and a project. Then assert:
    - the four tables are gone;
    - `PRAGMA table_info(pages)` has `area_id` and `archived_at`;
    - the course's folder page still exists.
  - `role_is_unique`: inserting a second `tasks` role fails.
- [ ] **Step 2: Run them.** `cargo test --manifest-path src-tauri/Cargo.toml v16_ role_is_unique`. Expected: FAIL.
- [ ] **Step 3: Implement** the migration and model fields. Remove the dead Rust code until `cargo build` is clean.
- [ ] **Step 4: Run** `cargo test --manifest-path src-tauri/Cargo.toml`. Expected: PASS, except the sync tests for retired entities, which Task 5 fixes. If they fail now, mark them `#[ignore = "Task 5"]` and say so in the commit.
- [ ] **Step 5: Commit.** `feat(db): schema v16 — area, archive, role; drop school tables`

### Task 5: Sync for the new columns and retired entities

**Files:**
- Modify: `src-tauri/src/sync/records.rs`
  - the `page` spec fields gain `area_id` and `archived_at`, with refs `("area_id", "pages")`;
  - remove the `course`, `assignment` and `attachment` specs;
  - add `const RETIRED: &[&str] = &["course", "assignment", "attachment"]`, and drop incoming records whose entity is in it before validation;
  - `PAGE_PARTS` gains `"db.role"`;
  - `write_database_part` writes `role`;
  - `siblings` loses the course arm.
- Modify: `docs/sync.md` (the entity table, and a "Retired entities" note)
- Test: `src-tauri/src/sync/convergence.rs`

- [ ] **Step 1: Write the failing tests:**
  - `retired_entities_are_ignored_not_tombstoned`: a raw `course` record pushed to a v16 replica applies nothing and errors nothing, and the replica's outbox holds no `course` tombstone.
  - `area_and_archive_converge`: device A sets `area_id`, device B sets `archived_at` on the same page, and both end up with both values.
  - `role_syncs_with_database`.
- [ ] **Step 2: Run them.** `cargo test --manifest-path src-tauri/Cargo.toml retired_ area_and_archive role_syncs`. Expected: FAIL.
- [ ] **Step 3: Implement**, and un-ignore anything Task 4 ignored.
- [ ] **Step 4: Run** `cargo test --manifest-path src-tauri/Cargo.toml`. Expected: all PASS.
- [ ] **Step 5: Commit.** `feat(sync): area/archive/role fields; retire school entities quietly`

### Task 6: Seeding and protecting the built-in databases

**Files:**
- Create: `src-tauri/src/builtins.rs` (the definitions as data: roles, page IDs, titles, icons, properties with fixed IDs and configs, default views)
- Modify: `src-tauri/src/databases.rs`
  - `delete_property` refuses core IDs of a built-in;
  - `save_property` refuses a type change of a core ID;
  - the trash and archive paths refuse built-in pages.
- Modify: `src-tauri/src/main.rs` (call `ensure_builtins` after `Db::open`), `src-tauri/src/sync/records.rs` (seed stamp)
- Modify: `src/lib/locales`: titles are stored in English at seed time ("Areas", "Projects", "Tasks", "Notes"), as page titles are user data.
- Test: the `builtins.rs` tests and `convergence.rs`

**Interfaces:**
- Produces:
  - `pub fn ensure_builtins(db: &Db) -> Result<()>`, which is idempotent: it creates only the roles that are missing.
  - `pub const CORE: &[(&str, &[&str])]`, listing each role's core property IDs.
  - `pub fn is_core(role: &str, prop: &str) -> bool`.
- Configs to seed:
  - **Relation pairs:** Projects.tasks ↔ Tasks.project, Projects.notes ↔ Notes.project, Tasks.notes ↔ Notes.task.
  - **Projects.progress:** a rollup `{ relation: 'tasks', target: 'status', fn: 'percentDone' }`.
  - **Tasks.due:** `{ onCalendar: true }`.
  - **System properties:** `extId` (text), `extEtag` (text), `extSyncedAt` (number), each `{ system: true }`.
  - **Notes.tags:** type `tags`. The default tags are created in `tags` if absent.
  - **Area properties:** type `area`.
- Default views:
  - **Notes:** `inbox` (table, the filter from the spec's Notes section, as a `FilterGroup`), `all`, `byTag` (board grouped by `tags`).
  - **Tasks:** `unsorted` (project empty AND area empty), `byDue` (status not Done, sort due asc), `board` (group status), `calendar` (dateProp due).
  - **Projects and Areas:** `table`.
- **Seed stamp:** written as each field's stamp in `sync_record` (for example via a `seed_stamp(tx, entity, id)` helper in records.rs), so remote edits always win.

- [ ] **Step 1: Write the failing tests:**
  - `ensure_builtins_is_idempotent`: calling it twice leaves exactly 4 role databases.
  - `core_property_cannot_be_deleted_or_retyped`.
  - `builtin_cannot_be_trashed`.
  - `two_devices_seed_then_sync_to_one_set` (Review Focus 1): A and B each run `ensure_builtins`; A renames `builtin-tasks` to "Work items"; records are exchanged both ways. Then:
    - both have 4 role databases;
    - the title is "Work items" on both;
    - no duplicate property IDs.
- [ ] **Step 2: Run them.** `cargo test --manifest-path src-tauri/Cargo.toml builtins two_devices_seed`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `cargo test --manifest-path src-tauri/Cargo.toml`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat(db): seed and protect built-in PARA databases`

### Task 7: Page Area and Archive commands, API, dev-mock

**Files:**
- Modify: `src-tauri/src/db.rs`:
  - `set_page_area(&self, id: &str, area_id: Option<&str>) -> Result<i64>`;
  - `set_page_archived(&self, id: &str, archived: bool) -> Result<i64>`, which refuses built-ins;
  - `trash_page`/`delete_page` of an Areas row: `UPDATE pages SET area_id = NULL WHERE area_id = ?` (only when deleted for good; trash keeps the links so restoring works).
- Modify: `src-tauri/src/commands.rs`, `src-tauri/src/main.rs` (commands `set_page_area` and `set_page_archived`)
- Modify: `src/lib/api.ts`: `setPageArea(id: string, areaId: string | null): Promise<number>` and `setPageArchived(id: string, archived: boolean): Promise<number>`
- Modify: `src/dev-mock.ts`:
  - mirror v16 (no courses, assignments or projects);
  - the built-ins with the same IDs and configs;
  - the two commands;
  - `?fresh` seeds only the built-ins.
- Test: `db.rs` tests

- [ ] **Step 1: Write the failing tests:**
  - `set_page_area_round_trips`.
  - `deleting_area_row_unlinks_pages` (Review Focus 5, backend half).
  - `archive_refuses_builtin`.
- [ ] **Step 2: Run them.** `cargo test --manifest-path src-tauri/Cargo.toml set_page_area deleting_area archive_refuses`. Expected: FAIL.
- [ ] **Step 3: Implement**, including the dev-mock.
- [ ] **Step 4: Run** `cargo test --manifest-path src-tauri/Cargo.toml && npm run check`. Expected: PASS. (Front-end type errors from the removed `Course`/`Assignment` types are expected until M4. If `npm run check` fails only on those, record the count and go on; Task 15 drives it to 0.)
- [ ] **Step 5: Commit.** `feat: page area/archive commands and dev-mock v16`

---

## M3: Front-end model

### Task 8: Built-ins store (role lookup, effective area and archive, system props)

**Files:**
- Create: `src/lib/builtins.svelte.ts`
- Modify: `src/lib/store.svelte.ts` (`setArea`, `setArchived` call the API and patch `byId`)
- Modify: `src/lib/databases.svelte.ts` (a `visibleProps(dbId)` that excludes `config.system`; use it in every UI property list)
- Modify: `src/lib/types.ts` (`PropertyConfig.system?: boolean`; `PropertyType` swaps `'course'` for `'area'`)
- Test: `src/lib/builtins.test.ts`

**Interfaces:**
- Produces:
  - `export const ROLE_IDS = { areas: 'builtin-areas', projects: 'builtin-projects', tasks: 'builtin-tasks', notes: 'builtin-notes' } as const`
  - `export const P = { tasks: { due: 'due', status: 'status', project: 'project', priority: 'priority', notes: 'notes' }, projects: { status: 'status', deadline: 'deadline', outcome: 'outcome', tasks: 'tasks', notes: 'notes', progress: 'progress' }, notes: { tags: 'tags', project: 'project', task: 'task' }, areas: { color: 'color', description: 'description' } } as const`
  - `builtins.dbId(role): string`
  - `builtins.roleOf(dbId): Role | ''`
  - `builtins.isCore(dbId, propId): boolean`
  - `builtins.effectiveArea(pageId): string | null`
  - `builtins.isArchived(pageId): boolean` (all four rules from Global Constraints; memoised per `store`/`databases` version)
  - `builtins.statusGroup(dbId, rowId): 'todo' | 'doing' | 'done' | null`
  - Pure helpers, exported for tests:
    - `effectiveAreaOf(page, rowCells, projectArea)`
    - `archivedBy(pageId, deps: { meta(id), dbOf(id), roleOf(dbId), projectOf(rowId) }): boolean`

- [ ] **Step 1: Write the failing tests** for `archivedBy` and `effectiveAreaOf`:
  - "own flag";
  - "ancestor archived";
  - "database archived hides row";
  - "task of archived project";
  - "archived area does not cascade to its project";
  - "own area beats project area";
  - "no area anywhere → null".
- [ ] **Step 2: Run them.** `npx vitest run src/lib/builtins.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat: built-ins store with effective area and archive`

### Task 9: The Area property type and the Area chip on pages

**Files:**
- Modify: `src/lib/db/schema.ts` (the type list entry, `EDITABLE`, `kindOf` → `'option'`-like single-pick), `src/lib/db/CellEditor.svelte`, `src/lib/db/Value.svelte`, `src/lib/db/query.ts` (an `area` rule reads `effectiveArea`), `src/lib/db/automation.ts` and `src/lib/db/auto/*` (replace `'course'` with `'area'`), `src/lib/db/templates.ts` (drop school templates; map `course` columns to `area`)
- Modify: `src/lib/databases.svelte.ts`: an `area` cell is never stored; reading it calls `builtins.effectiveArea(row.id)`, and writing it calls `store.setArea`.
- Modify: `src/lib/components/PageView.svelte`: an Area chip next to tags. Picking an Area or "No area" calls `store.setArea`.
- Create: `src/lib/views/AreaView.svelte` (replaces `CourseView.svelte`, which is deleted in Task 15). It shows sections Projects, Tasks, Notes and Resources, built from `builtins.effectiveArea(id) === areaId` and not archived.
- Test: `tests/e2e/area.spec.ts`

**Behaviour:** an inherited Area shows dimmed, with the tooltip "From project {name}".

- [ ] **Step 1: Write the e2e tests:**
  - Set an Area on a plain page; it appears under that Area's Resources.
  - A task in a project with Area X shows X dimmed and appears on X's screen.
  - Setting the task's own Area to Y moves it to Y.
  - (Review Focus 5) Delete Area X for good: the project's Area cell is empty, the task no longer shows X, and navigating to X's old route shows the empty state.
- [ ] **Step 2: Run it.** `npx playwright test tests/e2e/area.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx playwright test tests/e2e/area.spec.ts tests/e2e/database-editing.spec.ts && npm run i18n`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat: Area property type and Area on any page`

### Task 10: Archiving everywhere, and the Archives table

**Files:**
- Modify:
  - `src/lib/databases.svelte.ts`: views drop `builtins.isArchived(row.id)` rows unless the view's filter tree has a rule on the synthetic property `archived`.
  - `src/lib/components/Sidebar.svelte`, `SearchPalette.svelte`, `src/lib/editor/mention.ts`, `src/lib/db/RelationPicker.svelte`: skip archived items.
  - `src/lib/page-actions.ts`: an "Archive" / "Restore" item on page, row and database menus. It's hidden for built-ins.
- Create: `src/lib/views/ArchivesView.svelte`
  - **The table:** a read-only table over `store` pages where `isArchived` is true and that are themselves archived roots. Children whose ancestor is archived are listed under it, collapsed. Columns are Name, Type (Project, Area, Task, Note, Database, Page), Area, Archived on, Location.
  - **Chips:** All · Projects · Areas · Resources.
  - **Row actions:** Restore (`store.setArchived(id, false)`) and Move to trash.
- Modify: `src/lib/tabs.svelte.ts` (an `archives` route)
- Test: `tests/e2e/archive.spec.ts`

- [ ] **Step 1: Write the e2e tests:**
  - (Review Focus 3) A project with a task due today:
    - archive the project;
    - the task is gone from Home "Due soon", the Calendar today cell and the Tasks views;
    - the Archives "Projects" chip lists the project;
    - Restore brings the task back.
  - Archiving a page hides its child page from the sidebar and search.
  - The Archive menu item is absent on the Tasks database.
- [ ] **Step 2: Run it.** `npx playwright test tests/e2e/archive.spec.ts`. Expected: FAIL. (The Home and Calendar assertions pass only after Task 13. Write them now and mark them `test.fixme` until Task 13 removes the fixme.)
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx playwright test tests/e2e/archive.spec.ts`. Expected: PASS, apart from the fixme'd tests.
- [ ] **Step 5: Commit.** `feat: archive anything; Archives view`

---

## M4: Screens, sidebar, removing school

### Task 11: The PARA sidebar

**Files:**
- Modify: `src/lib/sidebar-items.ts`: `SidebarItem = 'home' | 'tasks' | 'calendar' | 'files' | 'cards' | 'friends' | 'galaxy' | 'favorites' | 'projects' | 'areas' | 'resources' | 'archives' | 'tags'`, with labels and `HIDDEN` keys to match.
- Modify: `src/lib/components/Sidebar.svelte`
  - **Order:** the top items, then Favorites, Projects (⊞ opens `builtin-projects`), Areas (⊞), Resources (with the sub-groups Databases and Pages), Archives, Tags.
  - **Projects section:** active and Done (quiet) rows of the Projects database, not archived.
  - **Databases sub-group:** every database except the Projects and Areas built-ins, with Tasks and Notes first, marked by a lock icon.
  - **Pages sub-group:** the page tree, excluding database rows and pages whose root is a built-in database.
  - **The Resources `+`:** a menu with New page / New database.
  - **Tasks top item:** opens `builtin-tasks`.
- Modify: `src/lib/prefs.svelte.ts` (`sections` keys `resources.databases` and `resources.pages`)
- Modify: `src/locales/en/shell.json`
- Test: `tests/e2e/sidebar-para.spec.ts`, and update `tests/e2e/customize.spec.ts`

- [ ] **Step 1: Write the e2e tests:**
  - The section headings, in order.
  - A database nested in a page shows in both Databases and Pages.
  - Starring a page adds it to Favorites without removing it from Pages.
  - The ⊞ on Projects opens the Projects table.
  - Hiding Resources via right-click, then undoing, works.
- [ ] **Step 2: Run it.** `npx playwright test tests/e2e/sidebar-para.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx playwright test tests/e2e/sidebar-para.spec.ts tests/e2e/customize.spec.ts tests/e2e/tree.spec.ts && npm run i18n`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat: PARA sidebar`

### Task 12: The Project screen over the databases

**Files:**
- Modify: `src/lib/views/ProjectView.svelte`
  - The `id` is now a Projects row ID.
  - Outcome, deadline, status and progress come from cells by `P.projects`.
  - Tasks are rows of `builtin-tasks` whose `project` includes `id`; notes are rows of `builtin-notes` whose `project` includes `id`.
  - "New task" and "New note" create rows with the relation set.
  - "Open as table" opens `builtin-tasks` with a filter `project hasAny [id]`.
  - `RowProperties` shows the non-core, non-system properties.
- Modify: `src/lib/ui/AssignmentRow.svelte`, renamed to `src/lib/ui/TaskRow.svelte`. Its props are `{ rowId: string }`. It has a status checkbox (setting `done`/`todo` by option group), the title, due, priority and project. Quick tick-off is one click.
- Test: rewrite `tests/e2e/project-progress.spec.ts`

- [ ] **Step 1: Rewrite the spec:**
  - Create a project from the sidebar and add 3 tasks on its screen.
  - Tick 1: the progress bar reads 33%.
  - Add a custom "Budget" number property in the Projects table: it shows on the project screen.
  - A note added on the screen appears in Notes with Project set.
- [ ] **Step 2: Run it.** `npx playwright test tests/e2e/project-progress.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat: project screen reads built-in databases`

### Task 13: Home, Calendar, reminders, `.ics`, capture and the Home page setting

**Files:**
- Modify:
  - `src/lib/views/HomeView.svelte`: "Due soon" and the counts come from `builtin-tasks` rows by `P.tasks.due`/`status`, not archived.
  - `src/lib/calendar.svelte.ts`: tasks by `due`. Events no longer use `courseId`; they use their own colour.
  - `src/lib/reminders.svelte.ts`: tasks by `due`.
  - `src/lib/ics-import.svelte.ts` and `src/lib/sheets/ImportSheet.svelte`: "Import as Tasks" makes rows with `due` and `extId = UID`. It de-duplicates on `extId`.
  - `src/lib/capture.ts`: `CaptureKind = 'todo' | 'note' | 'event'`. *todo* makes a Tasks row and *note* makes a Notes row. Delete the Inbox page logic.
  - `src/lib/prefs.svelte.ts`: `homePage: string | null`.
  - `src/lib/components/SettingsModal.svelte`: a Home page picker, "Built-in Home" or any page.
  - The Home top item opens `prefs.homePage` when it's set and alive.
- Test: `tests/e2e/home-tasks.spec.ts`. Also remove the `test.fixme` in `archive.spec.ts`.

- [ ] **Step 1: Write the e2e tests:**
  - A task due tomorrow shows in Home "Due soon" and on the Calendar.
  - (Review Focus 4) Rename Tasks "Due" to "Deadline" and Projects "Status" to "Stage". Home, the Calendar and the project screen still show the task and the progress.
  - Capture a to-do: it lands in Tasks › Unsorted. Capture a note: it lands in Notes › Inbox.
  - Set a page as Home: the Home item opens it.
  - Importing the same `.ics` twice makes no duplicates.
- [ ] **Step 2: Run** `npx playwright test tests/e2e/home-tasks.spec.ts tests/e2e/archive.spec.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them.** Expected: PASS.
- [ ] **Step 5: Commit.** `feat: Home, Calendar, reminders and capture read Tasks and Notes`

### Task 14: Built-ins as linked views on dashboards

**Files:**
- Modify: `src/lib/db/DatabaseBlock.svelte` and `src/lib/databases.svelte.ts` (~1169-1200, new-row defaults): new rows from a filtered linked view take values from `certainRules` for these property types:
  - relation (`hasAny`);
  - select, status (`is`);
  - tags (`hasAny`);
  - area (`is`).
- Test: `tests/e2e/dashboard.spec.ts`

- [ ] **Step 1: Write the e2e tests:**
  - On a plain page, insert a linked view of Tasks filtered "Project is Alpha AND Priority is High".
  - New from it makes a task with Project Alpha and Priority High.
  - With the filter "Status is Done OR Priority is High", New sets neither.
- [ ] **Step 2: Run it.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npx playwright test tests/e2e/dashboard.spec.ts tests/e2e/embedded-table-rail.spec.ts tests/e2e/database-this-page.spec.ts`. Expected: PASS.
- [ ] **Step 5: Commit.** `feat: filtered linked views fill new rows from certain rules`

### Task 15: Remove School mode

**Files:**
- Delete: `src/lib/mode.ts`, `src/lib/grades.ts`, `src/lib/views/CourseView.svelte`, `src/lib/views/AssignmentsView.svelte`, `src/lib/sheets/AssignmentSheet.svelte`, `tests/e2e/work-mode.spec.ts`
- Modify:
  - `src/lib/planner.svelte.ts`: keep events and occurrences only, and rename it to `src/lib/events.svelte.ts`. Update imports in every consumer listed by `grep -rlE "planner\." src`.
  - Welcome: drop the mode step.
  - SettingsModal: drop the mode switch.
  - `src/lib/i18n/index.ts`: drop the school/work message switch, keeping the work wording as the only wording.
  - `src/lib/srs.ts`, `src/lib/galaxy/sky.ts`, `src/lib/library.svelte.ts`, `src/lib/tags.svelte.ts`, `src/lib/trash.svelte.ts`, `src/lib/editor/mention.ts`, `src/lib/sheets/EventSheet.svelte`, `src/lib/ui/SetupCard.svelte`, `src/lib/components/TitleBar.svelte`: references to courses become Areas, or are removed.
  - `src/locales/*`: delete the school-only keys. Copy the work-mode values into the base keys.
  - `docs/FEATURES.md`: rewrite the Work and School paragraphs as PARA.
- Test: the full suites

- [ ] **Step 1: Run** `grep -rnE "mode\.(work|current)|courseGrade|planner\.(courses|live|assignments|projects)|Assignment|Course\b" src`. Expected: a list of every place left to change.
- [ ] **Step 2: Remove and rewrite** until that grep returns nothing and `npm run check` reports 0 errors.
- [ ] **Step 3: Run** `npm test && npm run i18n && cargo test --manifest-path src-tauri/Cargo.toml && npx playwright test`. Expected: all PASS. Specs still asserting on courses or assignments are rewritten to the Tasks/Areas equivalents or deleted, with a note listing which ones in the commit.
- [ ] **Step 4: Run the app.** `npm run app`, opening a fresh data folder (`THOUGHTDESK_DATA_DIR=$(mktemp -d)`). Check:
  - the welcome flow has no mode step;
  - the sidebar shows Favorites · Projects · Areas · Resources · Archives;
  - the four built-ins exist.
- [ ] **Step 5: Commit.** `refactor: remove School mode`
