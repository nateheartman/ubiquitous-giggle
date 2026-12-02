/**
 * The built-in databases (Areas, Projects, Tasks and Notes) as the app sees
 * them: which database plays which role, and each page's Area and whether
 * it's archived (the rules are in builtin-rules.ts).
 */

import { untrack } from 'svelte';
import { databases } from './databases.svelte';
import { colorVar } from './colors';
import { option, options } from './db/schema';
import { store } from './store.svelte';
import { CORE, P, ROLE_IDS, archiveRoot, archivedBy, dueOf, effectiveAreaOf, firstInStage, idsIn, type ArchiveDeps, type Role } from './builtin-rules';
import type { PageMeta } from './types';

export { P, ROLE_IDS, archiveRoot, archivedBy, dueOf, effectiveAreaOf, idsIn, type Role } from './builtin-rules';

/** An open task with a due date (see `dueTasks`). */
export interface DueTask {
  id: string;
  title: string;
  date: string;
  time: string | null;
}

class Builtins {
  /**
   * Answers worked out so far, thrown away when pages are archived, moved or
   * put in an Area, or a task's or note's projects change: a big table asks
   * for every row on each redraw.
   */
  #memo = $derived.by(() => {
    void store.placed;
    void databases.rows;
    void databases.schemas;
    void databases.version(ROLE_IDS.tasks);
    void databases.version(ROLE_IDS.notes);
    return { archived: new Map<string, boolean>(), area: new Map<string, string | null>() };
  });

  #deps: ArchiveDeps = {
    meta: (id) => store.untracked.get(id),
    dbOf: (id) => databases.dbOf(id),
    roleOf: (db) => this.roleOf(db),
    projectOf: (id) => this.#projects(id),
  };

  /** The live projects a task or note links to. */
  #projects(rowId: string): string[] {
    return idsIn(databases.rows[rowId]?.cells[P.tasks.project]).filter((id) => {
      const page = store.untracked.get(id);
      return !!page && !page.deletedAt;
    });
  }

  /** The page id of the built-in with `role`. */
  dbId(role: Role): string {
    return ROLE_IDS[role];
  }

  /** The role a database plays ('' for one the user made). */
  roleOf(dbId: string | null | undefined): Role | '' {
    return (dbId && databases.schemas[dbId]?.role) || '';
  }

  /** Whether a property is one of a built-in's own (it can't be deleted or retyped). */
  isCore(dbId: string, propId: string): boolean {
    const role = this.roleOf(dbId);
    return !!role && CORE[role].includes(propId);
  }

  /**
   * Whether a page is effectively archived: itself, a page above it, its
   * database, or (a task or note) every project it links to.
   */
  isArchived(pageId: string): boolean {
    const memo = this.#memo;
    let v = memo.archived.get(pageId);
    if (v === undefined) memo.archived.set(pageId, (v = untrack(() => archivedBy(pageId, this.#deps))));
    return v;
  }

  /**
   * The archived page the Archives table lists a page under (itself, a page
   * above it, its database or its project), or null when it isn't archived.
   */
  archiveRoot(pageId: string): string | null {
    void this.#memo;
    return untrack(() => archiveRoot(pageId, this.#deps));
  }

  /** Whether a page holds a built-in database (or is one), so it can't be archived or trashed. */
  holdsBuiltin(pageId: string): boolean {
    return Object.values(ROLE_IDS).some((id) => id === pageId || store.ancestors(id).some((a) => a.id === pageId));
  }

  /**
   * A page's Area: its own, else (a task or note) that of the first of its
   * projects that's in one and isn't archived. Rows not read yet count as
   * having no projects.
   */
  effectiveArea(pageId: string): string | null {
    const memo = this.#memo;
    let v = memo.area.get(pageId);
    if (v === undefined) memo.area.set(pageId, (v = untrack(() => this.#area(pageId))));
    return v;
  }

  #area(pageId: string): string | null {
    const page = store.untracked.get(pageId);
    if (!page) return null;
    return effectiveAreaOf(page, this.#projectCells(pageId), (id) => this.#projectArea(pageId, id));
  }

  /** A task's or note's cells (where its projects are), else null. */
  #projectCells(pageId: string) {
    const role = this.roleOf(databases.dbOf(pageId));
    return role === 'tasks' || role === 'notes' ? databases.rows[pageId]?.cells : null;
  }

  /** The Area a row takes from one of its projects (null if that project is gone, archived or in none). */
  #projectArea(rowId: string, projectId: string): string | null {
    if (!this.#projects(rowId).includes(projectId) || this.isArchived(projectId)) return null;
    return store.untracked.get(projectId)?.areaId ?? null;
  }

  /**
   * A page's Area as the Archives table shows it: its Area, else (a task or
   * note) that of the first of its projects in one, even an archived project
   * it went with.
   */
  areaIncludingArchived(pageId: string): string | null {
    const own = this.effectiveArea(pageId);
    if (own) return own;
    void this.#memo;
    return untrack(() => this.#projects(pageId).map((id) => store.untracked.get(id)?.areaId ?? null).find(Boolean) ?? null);
  }

  /** The Area a task or note takes from its projects, whatever its own (null for other pages). */
  projectArea(pageId: string): string | null {
    void this.#memo;
    return untrack(() => effectiveAreaOf({ areaId: null }, this.#projectCells(pageId), (id) => this.#projectArea(pageId, id)));
  }

  /**
   * The project a page's Area comes from, when it has none of its own and
   * takes its project's (null otherwise).
   */
  areaSource(pageId: string): string | null {
    const page = store.byId.get(pageId);
    if (!page || page.areaId) return null;
    void this.#memo;
    return untrack(() => idsIn(this.#projectCells(pageId)?.[P.tasks.project]).find((id) => !!this.#projectArea(pageId, id)) ?? null);
  }

  /** Whether a page can be put in an Area: any page or database but the built-ins and the Areas themselves. */
  canHaveArea(pageId: string): boolean {
    const page = store.byId.get(pageId);
    if (!page) return false;
    if (page.kind === 'database') return !this.roleOf(pageId);
    return databases.dbOf(pageId) !== ROLE_IDS.areas;
  }

  /**
   * The Areas a page can be put in: rows of Areas that aren't in the trash or
   * archived, in the database's order (by name until its rows are read).
   */
  liveAreas(): PageMeta[] {
    const rows = databases.rowsOf(ROLE_IDS.areas);
    const pages = rows.length
      ? rows.map((r) => store.placed.get(r.id))
      : [...store.placed.values()].filter((p) => p.parentId === ROLE_IDS.areas).sort((a, b) => a.position - b.position);
    return pages.filter((p): p is PageMeta => !!p && !p.deletedAt && !databases.isTemplate(p.id) && !this.isArchived(p.id));
  }

  /** An Area's colour (its "color" choice) as a CSS value. */
  areaColor(areaId: string): string {
    const p = databases.prop(ROLE_IDS.areas, P.areas.color);
    const row = databases.rows[areaId];
    return colorVar((p && row ? option(p, databases.cell(row, p.id))?.color : null) ?? 'gray');
  }

  /** The stage of a row's status (its database's "status" property), if it has one. */
  statusGroup(dbId: string, rowId: string): 'todo' | 'doing' | 'done' | null {
    const p = databases.prop(dbId, P.tasks.status);
    const row = databases.rows[rowId];
    if (!p || p.type !== 'status' || !row || row.dbId !== dbId) return null;
    return option(p, databases.cell(row, p.id))?.group ?? null;
  }

  /**
   * Open tasks with a due date (not done, in the trash or archived), soonest
   * first. Their "due" is found by id, so renaming it changes nothing. Tasks'
   * rows are read at start-up (they're on the Calendar); until then there
   * are none.
   */
  dueTasks(): DueTask[] {
    const db = ROLE_IDS.tasks;
    const p = databases.prop(db, P.tasks.due);
    if (!p) return [];
    const out: DueTask[] = [];
    for (const row of databases.rowsOf(db)) {
      const due = dueOf(databases.cell(row, p.id));
      const page = due && store.byId.get(row.id);
      if (!due || !page || page.deletedAt || this.isArchived(row.id) || this.statusGroup(db, row.id) === 'done') continue;
      out.push({ id: row.id, title: page.title, ...due });
    }
    // Without a time, a task is due by the end of its day.
    return out.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '24').localeCompare(b.time ?? '24'));
  }

  /**
   * Moves a row's status to the first option of a stage (ticking a task off
   * is "done", unticking "todo"), whatever the options are called.
   */
  setStatusGroup(rowId: string, group: 'todo' | 'doing' | 'done') {
    const row = databases.rows[rowId];
    const p = row ? databases.prop(row.dbId, P.tasks.status) : undefined;
    const first = p?.type === 'status' ? firstInStage(options(p), group) : undefined;
    if (row && p && first) databases.setOne(row, p, first.id);
  }
}

export const builtins = new Builtins();

// Opening an Areas row shows its Area's screen; a template stays a page.
store.opensAsArea = (id) => databases.dbOf(id) === ROLE_IDS.areas && !databases.isTemplate(id);
