import { describe, expect, test } from 'vitest';
import type { DbRow, FilterGroup, FilterNode, FilterRule, Property } from '../types';
import { filterRows, type Ctx } from './query';
import { certainRules, depthOf, mapRules, rulesOf, testTree, toTree, viewTree, withFilter } from './filter-tree';
import { patchedConfig } from './view-ops';

const r = (prop: string): FilterRule => ({ id: prop, prop, op: 'isEmpty' });
const grp = (match: 'and' | 'or', items: FilterNode[]): FilterGroup => ({ id: 'g', match, items });

test('legacy any reads as one or-group', () => {
  const g = toTree([r('a'), r('b')], 'any');
  expect(g.match).toBe('or');
  expect(g.items.map((i) => (i as FilterRule).prop)).toEqual(['a', 'b']);
});
test('legacy all and nothing at all', () => {
  expect(toTree([r('a')], 'all').match).toBe('and');
  expect(toTree()).toMatchObject({ match: 'and', items: [] });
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
test('rulesOf flattens', () => expect(rulesOf(grp('and', [r('a'), grp('or', [r('b')])])).map((x) => x.prop)).toEqual(['a', 'b']));
test('certainRules skips or-branches', () => {
  const g = grp('and', [r('a'), grp('or', [r('b'), r('c')]), grp('and', [r('d')])]);
  expect(certainRules(g).map((x) => x.prop)).toEqual(['a', 'd']);
});
test('certainRules: single-item or root counts as and', () => expect(certainRules(grp('or', [r('a')])).map((x) => x.prop)).toEqual(['a']));
test('mapRules keeps identity when unchanged', () => { const g = grp('and', [r('a')]); expect(mapRules(g, (x) => x)).toBe(g); });
test('mapRules rebuilds only changed branches', () => {
  const inner = grp('and', [r('b')]);
  const g = grp('and', [r('a'), inner]);
  const out = mapRules(g, (x) => (x.prop === 'a' ? { ...x, op: 'x' } : x));
  expect(out).not.toBe(g);
  expect(out.items[1]).toBe(inner);
});

test('a view reads its stored tree, else its legacy rules', () => {
  const g = grp('or', [r('a')]);
  expect(viewTree({ filter: g, filters: [r('z')] })).toBe(g);
  expect(viewTree({ filters: [r('a')], match: 'any' }).match).toBe('or');
});

test('saving a tree drops the legacy fields', () => {
  const g = grp('and', [r('a')]);
  expect(withFilter({ filters: [r('z')], match: 'any' as const, group: 'x' }, g)).toEqual({ filter: g, group: 'x' });
  expect(patchedConfig({ filters: [r('z')], match: 'any', group: 'x' }, { filter: g })).toEqual({ filter: g, group: 'x' });
  expect(patchedConfig({ filters: [r('z')] }, { group: 'y' })).toEqual({ filters: [r('z')], group: 'y' });
});

describe('filterRows over a tree', () => {
  const prop = (id: string, type: Property['type']): Property => ({ id, name: id, type, config: {}, sortKey: 'a' });
  const props = new Map([
    ['name', prop('name', 'text')],
    ['done', prop('done', 'checkbox')],
  ]);
  const ctx = {
    get: (row: DbRow, p: Property) => (p.type === 'checkbox' ? row.cells[p.id] === true : String(row.cells[p.id] ?? '')),
    text: (row: DbRow, p: Property) => String(row.cells[p.id] ?? ''),
    kind: (p: Property) => (p.type === 'checkbox' ? 'checkbox' : 'text'),
  } as unknown as Ctx;
  const row = (id: string, cells: DbRow['cells']): DbRow => ({ id, dbId: 'd', sortKey: 'a', number: 1, cells });
  const rows = [row('a', { name: 'x' }), row('b', { name: 'y', done: true }), row('c', { name: 'y' })];
  const is = (value: string): FilterRule => ({ id: 'n' + value, prop: 'name', op: 'is', value });
  const checked: FilterRule = { id: 'c', prop: 'done', op: 'checked' };
  const ids = (g: FilterGroup) => filterRows(rows, g, props, ctx).map((x) => x.id);

  test('a legacy match:any view keeps rows passing either rule', () => {
    expect(ids(viewTree({ filters: [is('x'), checked], match: 'any' }))).toEqual(['a', 'b']);
  });
  test('an inactive rule inside a nested group is skipped, not failed', () => {
    // name is x OR (done AND name is "" — inactive): the group reads as just "done".
    const g = grp('or', [is('x'), grp('and', [checked, is('')])]);
    expect(ids(g)).toEqual(['a', 'b']);
    // A group whose only rule is inactive drops out entirely.
    expect(ids(grp('and', [is('y'), grp('or', [is('')])]))).toEqual(['b', 'c']);
  });
});
