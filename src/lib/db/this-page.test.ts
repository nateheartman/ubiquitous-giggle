/**
 * "This page" in relation filters: the token turns into the host page's id
 * before a view runs, and new rows take their relations from the filters
 * (all of them, or only the first when rows need match just one).
 */
import { describe, expect, test } from 'vitest';
import { NO_PAGE, THIS_PAGE, isToken, relationDefaults, resolveThisPage } from './query';
import type { FilterGroup, FilterRule } from '../types';

const group = (match: 'and' | 'or', ...items: FilterGroup['items']): FilterGroup => ({ id: 'g' + items.length + match, match, items });
const rule = (prop: string, value: unknown, op = 'hasAny'): FilterRule => ({ id: prop, prop, op, value }) as FilterRule;

describe('resolveThisPage', () => {
  test('swaps the token for the host and keeps fixed ids', () => {
    const g = resolveThisPage(group('and', rule('project', [THIS_PAGE, 'other'])), () => 'host');
    expect((g.items[0] as FilterRule).value).toEqual(['host', 'other']);
  });

  test('a host the relation cannot point to matches nothing', () => {
    const g = resolveThisPage(group('and', rule('project', [THIS_PAGE])), () => null);
    expect((g.items[0] as FilterRule).value).toEqual([NO_PAGE]);
  });

  test('rules without the token, and views without any, come back untouched', () => {
    const g = group('and', rule('project', ['a']), rule('status', 'x', 'is'));
    expect(resolveThisPage(g, () => 'host')).toBe(g);
  });

  test('asks per rule, so each relation checks its own database', () => {
    const g = resolveThisPage(group('and', rule('project', [THIS_PAGE]), rule('parent', [THIS_PAGE])), (r) => (r.prop === 'project' ? 'host' : null));
    expect(g.items.map((r) => (r as FilterRule).value)).toEqual([['host'], [NO_PAGE]]);
  });

  test('resolves the token inside a nested group', () => {
    const g = resolveThisPage(group('and', rule('status', 'x', 'is'), group('or', rule('project', [THIS_PAGE]))), () => 'host');
    const inner = g.items[1] as FilterGroup;
    expect((inner.items[0] as FilterRule).value).toEqual(['host']);
  });

  test('does not change the stored rules', () => {
    const g = group('and', rule('project', [THIS_PAGE]));
    resolveThisPage(g, () => 'host');
    expect((g.items[0] as FilterRule).value).toEqual([THIS_PAGE]);
  });
});

describe('relationDefaults', () => {
  const rules = [rule('project', ['p1']), rule('parent', ['p1', 'p2'])];

  test('and: every relation rule sets its relation', () => {
    expect([...relationDefaults(group('and', ...rules))]).toEqual([
      ['project', ['p1']],
      ['parent', ['p1', 'p2']],
    ]);
  });

  test('or: rules the row need not match set nothing', () => {
    expect(relationDefaults(group('or', ...rules)).size).toBe(0);
  });

  test('a single-item or-group counts as and', () => {
    expect([...relationDefaults(group('or', rule('project', ['p1'])))]).toEqual([['project', ['p1']]]);
  });

  test('relationDefaults ignores relation rules inside an or-group', () => {
    const g = group('and', rule('project', ['p1']), group('or', rule('parent', ['p2']), rule('other', ['p3'])));
    expect([...relationDefaults(g)]).toEqual([['project', ['p1']]]);
  });

  test('never hands out the tokens', () => {
    expect([...relationDefaults(group('and', rule('project', [THIS_PAGE, NO_PAGE, 'p1'])))]).toEqual([['project', ['p1']]]);
    expect(relationDefaults(group('and', rule('project', [THIS_PAGE]))).size).toBe(0);
    expect(isToken(THIS_PAGE) && isToken(NO_PAGE) && !isToken('p1')).toBe(true);
  });

  test('only "has any" sets a relation', () => {
    expect(relationDefaults(group('and', rule('project', ['p1'], 'hasNone'), rule('parent', ['p1'], 'isNotEmpty'))).size).toBe(0);
  });

  test('the same relation twice joins its rows once', () => {
    expect([...relationDefaults(group('and', rule('project', ['a']), rule('project', ['a', 'b'])))]).toEqual([['project', ['a', 'b']]]);
  });
});
