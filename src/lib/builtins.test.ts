import { describe, expect, it } from 'vitest';
import { archiveRoot, archivedBy, dueOf, effectiveAreaOf, firstInStage, type ArchiveDeps, type PageLike, type Role } from './builtin-rules';

/** A small workspace: pages by id, rows by database, and each row's projects. */
function workspace(pages: Record<string, Partial<PageLike>>, rows: Record<string, string> = {}, projects: Record<string, string[]> = {}): ArchiveDeps {
  const roles: Record<string, Role> = { 'builtin-areas': 'areas', 'builtin-projects': 'projects', 'builtin-tasks': 'tasks', 'builtin-notes': 'notes' };
  const meta = (id: string): PageLike | undefined => (pages[id] ? { parentId: null, archivedAt: null, ...pages[id] } : undefined);
  return {
    meta,
    dbOf: (id) => rows[id] ?? null,
    roleOf: (db) => roles[db] ?? '',
    projectOf: (id) => projects[id] ?? [],
  };
}

const builtins = {
  'builtin-areas': {},
  'builtin-projects': {},
  'builtin-tasks': {},
  'builtin-notes': {},
};

describe('archivedBy', () => {
  it('own flag', () => {
    const ws = workspace({ a: { archivedAt: 5 }, b: {} });
    expect(archivedBy('a', ws)).toBe(true);
    expect(archivedBy('b', ws)).toBe(false);
  });

  it('ancestor archived', () => {
    const ws = workspace({ top: { archivedAt: 5 }, mid: { parentId: 'top' }, leaf: { parentId: 'mid' }, other: {} });
    expect(archivedBy('leaf', ws)).toBe(true);
    expect(archivedBy('other', ws)).toBe(false);
  });

  it('database archived hides row', () => {
    const ws = workspace({ db: { archivedAt: 5 }, row: { parentId: 'db' } }, { row: 'db' });
    expect(archivedBy('row', ws)).toBe(true);
  });

  it('task of archived project', () => {
    const ws = workspace(
      { ...builtins, p1: { parentId: 'builtin-projects', archivedAt: 5 }, p2: { parentId: 'builtin-projects' }, t1: { parentId: 'builtin-tasks' }, t2: { parentId: 'builtin-tasks' }, t3: { parentId: 'builtin-tasks' }, n1: { parentId: 'builtin-notes' } },
      { p1: 'builtin-projects', p2: 'builtin-projects', t1: 'builtin-tasks', t2: 'builtin-tasks', t3: 'builtin-tasks', n1: 'builtin-notes' },
      { t1: ['p1'], t2: ['p1', 'p2'], n1: ['p1'] },
    );
    expect(archivedBy('t1', ws)).toBe(true);
    expect(archivedBy('n1', ws)).toBe(true);
    // Still tied to a live project: it stays.
    expect(archivedBy('t2', ws)).toBe(false);
    // No project at all.
    expect(archivedBy('t3', ws)).toBe(false);
  });

  it('archived area does not cascade to its project', () => {
    const ws = workspace(
      { ...builtins, area: { parentId: 'builtin-areas', archivedAt: 5 }, p: { parentId: 'builtin-projects', areaId: 'area' }, t: { parentId: 'builtin-tasks' } },
      { area: 'builtin-areas', p: 'builtin-projects', t: 'builtin-tasks' },
      { t: ['p'] },
    );
    expect(archivedBy('area', ws)).toBe(true);
    expect(archivedBy('p', ws)).toBe(false);
    expect(archivedBy('t', ws)).toBe(false);
  });

  it('survives a loop of parents', () => {
    const ws = workspace({ a: { parentId: 'b' }, b: { parentId: 'a' } });
    expect(archivedBy('a', ws)).toBe(false);
  });
});

describe('effectiveAreaOf', () => {
  const areas: Record<string, string | null> = { p1: 'sales', p2: null, p3: 'ops' };
  const projectArea = (id: string) => areas[id] ?? null;

  it('own area beats project area', () => {
    expect(effectiveAreaOf({ areaId: 'mine' }, { project: ['p1'] }, projectArea)).toBe('mine');
  });

  it('falls back to the first project that has an area', () => {
    expect(effectiveAreaOf({ areaId: null }, { project: ['p2', 'p3', 'p1'] }, projectArea)).toBe('ops');
  });

  it('no area anywhere → null', () => {
    expect(effectiveAreaOf({ areaId: null }, { project: ['p2'] }, projectArea)).toBeNull();
    expect(effectiveAreaOf({ areaId: null }, {}, projectArea)).toBeNull();
    expect(effectiveAreaOf({ areaId: null }, null, projectArea)).toBeNull();
  });
});

describe('archiveRoot', () => {
  it('is the page itself when it was archived on its own', () => {
    const ws = workspace({ a: { archivedAt: 5 }, b: {} });
    expect(archiveRoot('a', ws)).toBe('a');
    expect(archiveRoot('b', ws), 'not archived').toBeNull();
  });

  it('is the topmost archived page above it', () => {
    const ws = workspace({ top: { archivedAt: 5 }, mid: { parentId: 'top', archivedAt: 9 }, leaf: { parentId: 'mid' } });
    expect(archiveRoot('leaf', ws)).toBe('top');
    expect(archiveRoot('mid', ws)).toBe('top');
  });

  it('is the archived database of a row', () => {
    const ws = workspace({ db: { archivedAt: 5 }, row: { parentId: 'db' } }, { row: 'db' });
    expect(archiveRoot('row', ws)).toBe('db');
  });

  it("is a task's archived project", () => {
    const ws = workspace(
      { ...builtins, p1: { parentId: 'builtin-projects', archivedAt: 5 }, p2: { parentId: 'builtin-projects' }, t1: { parentId: 'builtin-tasks' }, t2: { parentId: 'builtin-tasks' } },
      { p1: 'builtin-projects', p2: 'builtin-projects', t1: 'builtin-tasks', t2: 'builtin-tasks' },
      { t1: ['p1'], t2: ['p1', 'p2'] },
    );
    expect(archiveRoot('t1', ws)).toBe('p1');
    expect(archiveRoot('t2', ws), 'still tied to a live project').toBeNull();
  });

  it('a task archived on its own is its own root, whatever its project', () => {
    const ws = workspace(
      { ...builtins, p: { parentId: 'builtin-projects', archivedAt: 5 }, t: { parentId: 'builtin-tasks', archivedAt: 7 } },
      { p: 'builtin-projects', t: 'builtin-tasks' },
      { t: ['p'] },
    );
    expect(archiveRoot('t', ws)).toBe('t');
  });
});

describe('firstInStage', () => {
  const opts = [
    { id: 'a', name: 'Backlog', color: 'gray', group: 'todo' as const },
    { id: 'b', name: 'Next', color: 'gray', group: 'todo' as const },
    { id: 'c', name: 'Working', color: 'blue', group: 'doing' as const },
    { id: 'd', name: 'Shipped', color: 'green', group: 'done' as const },
    { id: 'e', name: 'Dropped', color: 'red', group: 'done' as const },
  ];

  it("is the first option of the stage, whatever it's called", () => {
    expect(firstInStage(opts, 'done')?.id).toBe('d');
    expect(firstInStage(opts, 'todo')?.id).toBe('a');
  });

  it('an option without a stage counts as to do', () => {
    expect(firstInStage([{ id: 'x', name: 'X', color: 'gray' }], 'todo')?.id).toBe('x');
  });

  it('nothing when no option is in the stage', () => {
    expect(firstInStage(opts.slice(0, 2), 'done')).toBeUndefined();
  });
});

describe('dueOf', () => {
  it('a date, with or without a time', () => {
    expect(dueOf({ start: '2026-12-03' })).toEqual({ date: '2026-12-03', time: null });
    expect(dueOf({ start: '2026-12-03T09:30', end: '2026-12-04' })).toEqual({ date: '2026-12-03', time: '09:30' });
  });

  it('nothing for an empty cell or anything else', () => {
    expect(dueOf(null)).toBeNull();
    expect(dueOf(undefined)).toBeNull();
    expect(dueOf({ start: '' })).toBeNull();
    expect(dueOf('soon')).toBeNull();
  });
});
