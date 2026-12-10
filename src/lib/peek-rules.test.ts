import { describe, expect, it } from 'vitest';
import { clampPeekWidth, rowAction, rowOrder, stepIn } from './peek-rules';

const none = { shift: false, mod: false, alt: false };

describe('rowAction', () => {
  it('shift opens a tab', () => expect(rowAction({ ...none, shift: true }, 'peek')).toBe('tab'));
  it('mod opens a tab', () => expect(rowAction({ ...none, mod: true }, 'peek')).toBe('tab'));
  it('alt opens split', () => expect(rowAction({ ...none, alt: true }, 'peek')).toBe('split'));
  it('a tab wins over split', () => expect(rowAction({ ...none, shift: true, alt: true }, 'peek')).toBe('tab'));
  it('unset means peek', () => expect(rowAction(none, undefined)).toBe('peek'));
  it('peek setting peeks', () => expect(rowAction(none, 'peek')).toBe('peek'));
  it('page setting opens the page', () => expect(rowAction(none, 'page')).toBe('page'));
  it('modifiers win over the setting', () => expect(rowAction({ ...none, alt: true }, 'page')).toBe('split'));
});

describe('rowOrder', () => {
  const [a, b, c] = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  it('ungrouped rows in order', () => expect(rowOrder({ rows: [a, b, c], groups: null }, undefined)).toEqual(['a', 'b', 'c']));
  const groups = [
    { key: 'x', rows: [a] },
    { key: 'y', rows: [b, c] },
  ];
  it('skips collapsed groups', () => expect(rowOrder({ rows: [a, b, c], groups }, ['y'])).toEqual(['a']));
  it('flattens groups in order', () => expect(rowOrder({ rows: [c, b, a], groups }, undefined)).toEqual(['a', 'b', 'c']));
});

describe('stepIn', () => {
  const order = ['a', 'b', 'c'];
  it('next', () => expect(stepIn(order, 'b', 1)).toBe('c'));
  it('no previous at the start', () => expect(stepIn(order, 'a', -1)).toBeNull());
  it('no next at the end', () => expect(stepIn(order, 'c', 1)).toBeNull());
  it('missing id: next is the first row, no previous', () => {
    expect(stepIn(order, 'z', 1)).toBe('a');
    expect(stepIn(order, 'z', -1)).toBeNull();
  });
  it('empty order', () => expect(stepIn([], 'a', 1)).toBeNull());
});

describe('clampPeekWidth', () => {
  it('not below 380', () => expect(clampPeekWidth(200, 1200)).toBe(380));
  it('not above 70% of the area', () => expect(clampPeekWidth(1000, 1200)).toBe(840));
  it('in range stays', () => expect(clampPeekWidth(600, 1200)).toBe(600));
  it('a narrow area still gets 380', () => expect(clampPeekWidth(500, 400)).toBe(380));
});
