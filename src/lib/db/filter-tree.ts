import type { FilterGroup, FilterNode, FilterRule } from '../types';

/** How many groups deep a filter may nest. */
export const MAX_DEPTH = 3;

export function isGroup(n: FilterNode): n is FilterGroup {
  return 'items' in n;
}

/** The filter tree of a view or rule: the stored tree, else the legacy flat rules wrapped in one group, else an empty "and" group. */
export function toTree(filters?: FilterRule[], match?: 'all' | 'any', filter?: FilterGroup): FilterGroup {
  if (filter) return filter;
  if (filters?.length) return { id: 'root', match: match === 'any' ? 'or' : 'and', items: filters };
  return { id: 'root', match: 'and', items: [] };
}

/** How many groups deep the tree goes (a flat group is 1). */
export function depthOf(g: FilterGroup): number {
  let d = 0;
  for (const n of g.items) if (isGroup(n)) d = Math.max(d, depthOf(n));
  return d + 1;
}

/** Every rule in the tree, in order. */
export function rulesOf(g: FilterGroup): FilterRule[] {
  return g.items.flatMap((n) => (isGroup(n) ? rulesOf(n) : [n]));
}

/** Change every rule; returns the same objects where nothing changed. */
export function mapRules(g: FilterGroup, f: (r: FilterRule) => FilterRule): FilterGroup {
  let changed = false;
  const items = g.items.map((n) => {
    const m = isGroup(n) ? mapRules(n, f) : f(n);
    if (m !== n) changed = true;
    return m;
  });
  return changed ? { ...g, items } : g;
}

/** Whether a row passes the tree. Inactive rules are skipped; a group with no active rules passes everything. */
export function testTree(g: FilterGroup, test: (r: FilterRule) => boolean, active: (r: FilterRule) => boolean): boolean {
  const results: boolean[] = [];
  for (const n of g.items) {
    if (isGroup(n)) {
      if (hasActive(n, active)) results.push(testTree(n, test, active));
    } else if (active(n)) results.push(test(n));
  }
  if (!results.length) return true;
  return g.match === 'and' ? results.every(Boolean) : results.some(Boolean);
}

function hasActive(g: FilterGroup, active: (r: FilterRule) => boolean): boolean {
  return g.items.some((n) => (isGroup(n) ? hasActive(n, active) : active(n)));
}

/** The rules every matching row must pass: those reached from the root through "and" groups only (an "or" root with one item counts as "and"). */
export function certainRules(g: FilterGroup): FilterRule[] {
  if (g.match === 'or' && g.items.length !== 1) return [];
  return g.items.flatMap((n) => (isGroup(n) ? certainRules(n) : [n]));
}
