/**
 * The built-in databases (Areas, Projects, Tasks and Notes): their fixed ids,
 * and the rules for where a page sits (its Area) and whether it's archived.
 *
 * Plain functions over lookups, so they can be tested without the stores;
 * builtins.svelte.ts runs them over the app's pages and rows.
 * src-tauri/src/builtins.rs is the source of truth for the ids.
 */

import type { CellValue, SelectOption } from './types';

export type Role = 'areas' | 'projects' | 'tasks' | 'notes';

/** Each built-in's page id (the same on every computer). */
export const ROLE_IDS = { areas: 'builtin-areas', projects: 'builtin-projects', tasks: 'builtin-tasks', notes: 'builtin-notes' } as const;

/** The built-ins' property ids the app looks fields up by. */
export const P = {
  tasks: { due: 'due', status: 'status', project: 'project', priority: 'priority', notes: 'notes' },
  projects: { status: 'status', deadline: 'deadline', outcome: 'outcome', tasks: 'tasks', notes: 'notes', progress: 'progress' },
  notes: { tags: 'tags', project: 'project', task: 'task' },
  areas: { color: 'color', description: 'description' },
} as const;

/** Each role's core properties: they can't be deleted or retyped. */
export const CORE: Record<Role, readonly string[]> = {
  areas: ['title', 'color', 'description'],
  projects: ['title', 'status', 'deadline', 'outcome', 'area', 'tasks', 'notes', 'progress'],
  tasks: ['title', 'status', 'due', 'priority', 'project', 'notes', 'area', 'extId', 'extEtag', 'extSyncedAt'],
  notes: ['title', 'tags', 'project', 'task', 'area', 'created'],
};

/** The page fields the rules read. */
export interface PageLike {
  parentId: string | null;
  archivedAt: number | null;
  areaId?: string | null;
}

/** What `archivedBy` looks up. */
export interface ArchiveDeps {
  meta(id: string): PageLike | undefined;
  /** The database a page is a row of, if any. */
  dbOf(id: string): string | null;
  roleOf(dbId: string): Role | '';
  /** The projects a task or note links to (live ones). */
  projectOf(rowId: string): string[];
}

/** Whether the page, a page above it, or its database is archived. */
function placeArchived(id: string, deps: ArchiveDeps): boolean {
  const seen = new Set<string>();
  let cur: string | null = id;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const page = deps.meta(cur);
    if (!page) return false;
    if (page.archivedAt) return true;
    const db = deps.dbOf(cur);
    if (db && deps.meta(db)?.archivedAt) return true;
    cur = page.parentId;
  }
  return false;
}

/**
 * Whether a page is effectively archived: it's archived itself, or a page
 * above it is, or its database is, or it's a task or note whose projects are.
 * With several projects, a task or note goes only when every one of them is
 * archived: one still tied to a live project stays in sight. One with no
 * project at all stays too. Archiving an Area doesn't hide what's in it.
 */
export function archivedBy(pageId: string, deps: ArchiveDeps): boolean {
  if (placeArchived(pageId, deps)) return true;
  const db = deps.dbOf(pageId);
  const role = db ? deps.roleOf(db) : '';
  if (role !== 'tasks' && role !== 'notes') return false;
  const projects = deps.projectOf(pageId);
  return projects.length > 0 && projects.every((p) => placeArchived(p, deps));
}

/** The topmost page that is archived itself among the page, the pages above it and its database (null if none). */
function placeRoot(id: string, deps: ArchiveDeps): string | null {
  const seen = new Set<string>();
  let found: string | null = null;
  let cur: string | null = id;
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const page = deps.meta(cur);
    if (!page) break;
    if (page.archivedAt) found = cur;
    const db = deps.dbOf(cur);
    if (db && db !== page.parentId && deps.meta(db)?.archivedAt) found = db;
    cur = page.parentId;
  }
  return found;
}

/**
 * The archived page the Archives table lists a page under: the page itself
 * when it was archived on its own (and nothing above it was), else the
 * topmost archived page above it or its database, else (a task or note) the
 * one its first archived project comes under. Null when it isn't archived.
 */
export function archiveRoot(pageId: string, deps: ArchiveDeps): string | null {
  const own = placeRoot(pageId, deps);
  if (own || !archivedBy(pageId, deps)) return own;
  for (const p of deps.projectOf(pageId)) {
    const root = placeRoot(p, deps);
    if (root) return root;
  }
  return null;
}

/** The row ids a relation cell holds. */
export function idsIn(v: CellValue | undefined): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

/**
 * A page's Area: its own, else (for a task or note, whose cells are given)
 * the Area of the first of its projects that has one. `projectArea` gives a
 * project's Area, or null when it has none or is archived.
 */
export function effectiveAreaOf(
  page: { areaId?: string | null },
  rowCells: Record<string, CellValue> | null | undefined,
  projectArea: (projectId: string) => string | null,
): string | null {
  if (page.areaId) return page.areaId;
  for (const id of idsIn(rowCells?.[P.tasks.project])) {
    const area = projectArea(id);
    if (area) return area;
  }
  return null;
}

/** The first status option in a stage (an option without one is "to do"). */
export function firstInStage(opts: SelectOption[], stage: 'todo' | 'doing' | 'done'): SelectOption | undefined {
  return opts.find((o) => (o.group ?? 'todo') === stage);
}

/** A date cell's day ("2026-12-03") and time ("09:30", or null), or null when it holds none. */
export function dueOf(v: CellValue | undefined): { date: string; time: string | null } | null {
  if (!v || typeof v !== 'object' || Array.isArray(v) || typeof v.start !== 'string' || !v.start) return null;
  const [date, time] = v.start.split('T');
  return { date, time: time ? time.slice(0, 5) : null };
}
