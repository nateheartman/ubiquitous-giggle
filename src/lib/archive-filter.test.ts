/** The Archives table's filter: its columns as properties, and its items tested against a tree of rules. */
import { describe, expect, test } from 'vitest';
import { archiveProps, filterArchived, type ArchiveFacts } from './archive-filter';
import type { FilterGroup, FilterNode } from './types';

const labels = { name: 'Name', type: 'Type', area: 'Area', archivedOn: 'Archived on', location: 'Location' };
const opt = (id: string, name: string) => ({ id, name, color: 'gray' });
const props = archiveProps(labels, [opt('task', 'Task'), opt('page', 'Page')], [opt('a1', 'Health'), opt('a2', 'Work')]);

const items: (ArchiveFacts & { id: string })[] = [
  { id: '1', name: 'Write brief', type: 'task', area: 'a2', archivedOn: '2026-11-20', location: 'Tasks' },
  { id: '2', name: 'Biology', type: 'page', area: null, archivedOn: '2026-12-01', location: '' },
  { id: '3', name: 'Run 5k', type: 'task', area: 'a1', archivedOn: '2026-12-01', location: 'Tasks' },
];
const and = (...items: FilterNode[]): FilterGroup => ({ id: 'root', match: 'and', items });
const or = (...items: FilterNode[]): FilterGroup => ({ id: 'g', match: 'or', items });
const run = (tree: FilterGroup) => filterArchived(items, tree, props, (i) => i, '2026-12-02').map((i) => i.id);

describe('the Archives filter', () => {
  test('offers its five columns, Type and Area as choices', () => {
    expect(props.map((p) => [p.name, p.type])).toEqual([
      ['Name', 'text'],
      ['Type', 'select'],
      ['Area', 'select'],
      ['Archived on', 'date'],
      ['Location', 'text'],
    ]);
  });

  test('an empty tree or an incomplete rule keeps everything', () => {
    expect(run(and())).toEqual(['1', '2', '3']);
    expect(run(and({ id: 'r', prop: 'name', op: 'contains', value: '' }))).toEqual(['1', '2', '3']);
  });

  test('filters by type, area, name and location', () => {
    expect(run(and({ id: 'r', prop: 'type', op: 'is', value: ['task'] }))).toEqual(['1', '3']);
    expect(run(and({ id: 'r', prop: 'area', op: 'is', value: ['a1'] }))).toEqual(['3']);
    expect(run(and({ id: 'r', prop: 'area', op: 'isEmpty' }))).toEqual(['2']);
    expect(run(and({ id: 'r', prop: 'name', op: 'contains', value: 'bio' }))).toEqual(['2']);
    expect(run(and({ id: 'r', prop: 'location', op: 'is', value: 'tasks' }))).toEqual(['1', '3']);
  });

  test('filters by the day it was archived', () => {
    expect(run(and({ id: 'r', prop: 'archivedOn', op: 'is', value: '2026-12-01' }))).toEqual(['2', '3']);
    expect(run(and({ id: 'r', prop: 'archivedOn', op: 'before', value: '2026-12-01' }))).toEqual(['1']);
    expect(run(and({ id: 'r', prop: 'archivedOn', op: 'pastDays', value: 3 }))).toEqual(['2', '3']);
  });

  test('groups combine rules with and/or', () => {
    const tree = and({ id: 'r1', prop: 'type', op: 'is', value: ['task'] }, or({ id: 'r2', prop: 'area', op: 'is', value: ['a1'] }, { id: 'r3', prop: 'name', op: 'contains', value: 'brief' }));
    expect(run(tree)).toEqual(['1', '3']);
    expect(run(and({ id: 'r1', prop: 'type', op: 'is', value: ['task'] }, { id: 'r2', prop: 'archivedOn', op: 'is', value: '2026-12-01' }))).toEqual(['3']);
  });
});
