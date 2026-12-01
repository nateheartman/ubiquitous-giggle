import { expect, test } from 'vitest';
import type { FilterGroup, FilterNode, FilterRule } from '../types';
import { certainRules, depthOf, mapRules, rulesOf, testTree, toTree } from './filter-tree';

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
