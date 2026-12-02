import { describe, expect, it } from 'vitest';
import { changeFires, conditionsHold, dueAt, dueBetween, mailtoUrl, pieces, triggersOf, validWebUrl, wallClock, webhookPayload } from './automation';
import type { Ctx } from './query';
import type { AutoTrigger, Automation, DbRow, FilterGroup, FilterRule, Property } from '../types';

const prop = (id: string, type: Property['type']): Property => ({ id, name: id, type, config: {}, sortKey: 'a' });
const status = prop('status', 'status');
const tags = prop('tags', 'multiSelect');
const owner = prop('owner', 'relation');
const name = prop('name', 'text');
const done = prop('done', 'checkbox');
const changed = (p: string | null, op: Extract<AutoTrigger, { kind: 'changed' }>['op'], value?: string | number | boolean | null) => ({ kind: 'changed' as const, prop: p, op, value });

describe('property edited triggers', () => {
  it('any edit fires only on a real change', () => {
    expect(changeFires(changed(null, 'edited'), status, 'a', 'b')).toBe(true);
    expect(changeFires(changed(null, 'edited'), status, 'a', 'a')).toBe(false);
    expect(changeFires(changed(null, 'edited'), name, '', null)).toBe(false);
    expect(changeFires(changed('other', 'edited'), status, 'a', 'b')).toBe(false);
  });
  it('is set to a value', () => {
    expect(changeFires(changed('status', 'is', 'done'), status, 'todo', 'done')).toBe(true);
    expect(changeFires(changed('status', 'is', 'done'), status, 'todo', 'doing')).toBe(false);
    expect(changeFires(changed('done', 'is', true), done, false, true)).toBe(true);
    expect(changeFires(changed('done', 'is', false), done, true, false)).toBe(true);
    expect(changeFires(changed('name', 'is', 'Task'), name, 'x', 'task')).toBe(true);
  });
  it('contains text or a choice', () => {
    expect(changeFires(changed('name', 'contains', 'urgent'), name, 'Task', 'Task (URGENT)')).toBe(true);
    expect(changeFires(changed('tags', 'contains', 'b'), tags, ['a'], ['a', 'b'])).toBe(true);
    expect(changeFires(changed('tags', 'contains', 'c'), tags, ['a'], ['a', 'b'])).toBe(false);
  });
  it('values added to and removed from lists', () => {
    expect(changeFires(changed('owner', 'added'), owner, [], ['alice'])).toBe(true);
    expect(changeFires(changed('owner', 'added', 'bob'), owner, [], ['alice'])).toBe(false);
    expect(changeFires(changed('owner', 'removed', 'alice'), owner, ['alice', 'bob'], ['bob'])).toBe(true);
    expect(changeFires(changed('owner', 'removed'), owner, ['alice'], ['alice', 'bob'])).toBe(false);
  });
  it('reads older rules as triggers', () => {
    const rule = (type: Automation['type'], config: Partial<Automation['config']>): Automation => ({ id: 'r', name: '', type, config: { actions: [], ...config }, sortKey: 'a' });
    const props = (id?: string) => [status, tags].find((p) => p.id === id);
    expect(triggersOf(rule('added', {}), props)).toEqual([{ kind: 'added' }]);
    expect(triggersOf(rule('changed', { prop: 'status', to: 'done' }), props)).toEqual([changed('status', 'is', 'done')]);
    expect(triggersOf(rule('changed', { prop: 'tags', to: 'x' }), props)).toEqual([changed('tags', 'added', 'x')]);
    expect(triggersOf(rule('changed', { prop: 'status' }), props)).toEqual([{ kind: 'changed', prop: 'status', op: 'edited' }]);
  });
});

describe('schedules', () => {
  // Monday 2026-11-16 09:00 in New York is 14:00 UTC.
  const mon9 = Date.UTC(2026, 10, 16, 14, 0, 30);
  const sat9 = Date.UTC(2026, 10, 21, 14, 0, 0);
  const base = { kind: 'schedule' as const, time: '09:00', tz: 'America/New_York' };
  it('reads the clock in its own time zone', () => {
    expect(wallClock(mon9, 'America/New_York')).toMatchObject({ date: '2026-11-16', time: '09:00', weekday: 1 });
    expect(wallClock(mon9, 'Asia/Tokyo')).toMatchObject({ date: '2026-11-16', time: '23:00' });
  });
  it('every weekday skips weekends', () => {
    expect(dueAt({ ...base, every: 'weekday' }, mon9)).toBe(true);
    expect(dueAt({ ...base, every: 'weekday' }, sat9)).toBe(false);
    expect(dueAt({ ...base, every: 'day' }, sat9)).toBe(true);
    expect(dueAt({ ...base, every: 'day' }, mon9 + 60_000)).toBe(false);
  });
  it('weekly on chosen days, monthly on a day (the last, in short months)', () => {
    expect(dueAt({ ...base, every: 'week', days: [6] }, sat9)).toBe(true);
    expect(dueAt({ ...base, every: 'week', days: [6] }, mon9)).toBe(false);
    expect(dueAt({ ...base, every: 'month', monthDay: 16 }, mon9)).toBe(true);
    const feb28 = Date.UTC(2027, 1, 28, 14, 0, 0);
    expect(dueAt({ ...base, every: 'month', monthDay: 31 }, feb28)).toBe(true);
  });
  it('start and end dates bound it', () => {
    expect(dueAt({ ...base, every: 'day', start: '2026-11-17' }, mon9)).toBe(false);
    expect(dueAt({ ...base, every: 'day', end: '2026-11-15' }, mon9)).toBe(false);
    expect(dueAt({ ...base, every: 'day', start: '2026-11-16', end: '2026-11-16' }, mon9)).toBe(true);
  });
  it('a tick finds a time it passed, but not one long gone', () => {
    const s = { ...base, every: 'day' as const };
    expect(dueBetween(s, mon9 - 40_000, mon9)).toBe(true);
    expect(dueBetween(s, mon9, mon9 + 20_000)).toBe(false);
    expect(dueBetween(s, mon9 - 3_600_000, mon9 + 3_000_000)).toBe(false);
  });
});

describe('action text', () => {
  it('splits mentions, formulas and variables from text', () => {
    expect(pieces('Review {Name} by {@today}')).toEqual([{ kind: 'text', text: 'Review ' }, { kind: 'prop', name: 'Name' }, { kind: 'text', text: ' by ' }, { kind: 'today' }]);
    expect(pieces('{=prop("Due").dateBetween(now(), "days") + "}"} days, {$Variable1} {@page:abc}')).toEqual([
      { kind: 'formula', src: 'prop("Due").dateBetween(now(), "days") + "}"' },
      { kind: 'text', text: ' days, ' },
      { kind: 'var', name: 'Variable1' },
      { kind: 'text', text: ' ' },
      { kind: 'page', id: 'abc' },
    ]);
  });
  it('leaves stray braces as text', () => {
    expect(pieces('a { b')).toEqual([{ kind: 'text', text: 'a { b' }]);
    expect(pieces('{}x')).toEqual([{ kind: 'text', text: '{}x' }]);
  });
});

describe('outgoing', () => {
  it('builds a mail draft link', () => {
    expect(mailtoUrl({ to: ['alice@example.com'], cc: ['b@example.com'], subject: 'Task done', body: 'Line 1\nLine 2', replyTo: 'r@example.com' })).toBe(
      'mailto:alice%40example.com?cc=b%40example.com&subject=Task%20done&body=Line%201%0D%0ALine%202&reply-to=r%40example.com',
    );
  });
  it('builds a webhook payload', () => {
    const p = webhookPayload({ rule: { id: 'r', name: 'New project' }, trigger: 'added', database: { id: 'd', title: 'Projects' }, page: { id: 'p', title: 'Project', properties: { Status: 'Active' } }, at: 0 });
    expect(p).toEqual({ automation: 'New project', automationId: 'r', trigger: 'added', database: { id: 'd', title: 'Projects' }, page: { id: 'p', title: 'Project', properties: { Status: 'Active' } }, sentAt: '1970-01-01T00:00:00.000Z' });
  });
  it('accepts web addresses, localhost included', () => {
    expect(validWebUrl('http://localhost:8080/hook')).toBe(true);
    expect(validWebUrl('https://hooks.slack.com/services/x')).toBe(true);
    expect(validWebUrl('file:///etc/passwd')).toBe(false);
    expect(validWebUrl('nope')).toBe(false);
  });
});

describe('conditions', () => {
  const props = new Map([
    ['name', name],
    ['done', done],
  ]);
  const ctx = {
    get: (row: DbRow, p: Property) => (p.type === 'checkbox' ? row.cells[p.id] === true : String(row.cells[p.id] ?? '')),
    text: (row: DbRow, p: Property) => String(row.cells[p.id] ?? ''),
    kind: (p: Property) => (p.type === 'checkbox' ? 'checkbox' : 'text'),
  } as unknown as Ctx;
  const row = (cells: DbRow['cells']): DbRow => ({ id: 'r', dbId: 'd', sortKey: 'a', number: 1, cells });
  const is = (prop: string, value: string): FilterRule => ({ id: prop + value, prop, op: 'is', value });
  const checked: FilterRule = { id: 'c', prop: 'done', op: 'checked' };
  const rule = (config: Partial<Automation['config']>) => ({ id: 'a', name: '', type: 'changed', config: { actions: [], ...config }, sortKey: 'a' }) as Automation;

  it('a legacy rule with conditionMatch any still fires on either condition', () => {
    const a = rule({ conditions: [is('name', 'x'), checked], conditionMatch: 'any' });
    expect(conditionsHold(a, row({ name: 'x' }), props, ctx)).toBe(true);
    expect(conditionsHold(a, row({ name: 'y', done: true }), props, ctx)).toBe(true);
    expect(conditionsHold(a, row({ name: 'y' }), props, ctx)).toBe(false);
  });
  it('a rule without conditions always fires', () => {
    expect(conditionsHold(rule({}), row({}), props, ctx)).toBe(true);
  });
  it('nested condition group gates the run', () => {
    const condition: FilterGroup = { id: 'g', match: 'and', items: [checked, { id: 'h', match: 'or', items: [is('name', 'a'), is('name', 'b')] }] };
    const a = rule({ condition });
    expect(conditionsHold(a, row({ name: 'b', done: true }), props, ctx)).toBe(true);
    expect(conditionsHold(a, row({ name: 'c', done: true }), props, ctx)).toBe(false);
    expect(conditionsHold(a, row({ name: 'a' }), props, ctx)).toBe(false);
  });
});
