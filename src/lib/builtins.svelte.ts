/**
 * The built-in databases (Areas, Projects, Tasks and Notes) as the app sees
 * them: which database plays which role, and each page's Area and whether
 * it's archived (the rules are in builtin-rules.ts).
 */

import { untrack } from 'svelte';
import { databases } from './databases.svelte';
import { option } from './db/schema';
import { store } from './store.svelte';
import { CORE, P, ROLE_IDS, archivedBy, effectiveAreaOf, idsIn, type ArchiveDeps, type Role } from './builtin-rules';

export { P, ROLE_IDS, archivedBy, effectiveAreaOf, type Role } from './builtin-rules';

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
    const role = this.roleOf(databases.dbOf(pageId));
    const cells = role === 'tasks' || role === 'notes' ? databases.rows[pageId]?.cells : null;
    const live = new Set(cells ? this.#projects(pageId) : []);
    return effectiveAreaOf(page, cells, (id) => (live.has(id) && !this.isArchived(id) ? (store.untracked.get(id)?.areaId ?? null) : null));
  }

  /** The stage of a row's status (its database's "status" property), if it has one. */
  statusGroup(dbId: string, rowId: string): 'todo' | 'doing' | 'done' | null {
    const p = databases.prop(dbId, P.tasks.status);
    const row = databases.rows[rowId];
    if (!p || p.type !== 'status' || !row || row.dbId !== dbId) return null;
    return option(p, databases.cell(row, p.id))?.group ?? null;
  }
}

export const builtins = new Builtins();
