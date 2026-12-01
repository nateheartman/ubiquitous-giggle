/**
 * The parts of database automations that don't need the app around them:
 * whether a change or a clock time starts a rule, reading mentions and
 * formulas out of action text, and building what goes out (a mailto: link,
 * a webhook's JSON). The engine that runs rules is ../automate.svelte.ts.
 */

import { toTree } from './filter-tree';
import { filterRows, type Ctx } from './query';
import type { AutoTrigger, AutoVar, Automation, CellValue, DateValue, DbRow, EditTarget, FilterGroup, Property, PropertyType } from '../types';

// ------------------------------------------------------------------ triggers

/** Types whose value is a list (choices, links, tags, files). */
export const LIST_TYPES = new Set<PropertyType>(['multiSelect', 'relation', 'tags', 'files']);

/** A rule's triggers, older rules (one "added" or "changed", with `prop`/`to`) included. */
export function triggersOf(a: Automation, propOf: (id: string | undefined) => Property | undefined): AutoTrigger[] {
  if (a.config.triggers?.length) return a.config.triggers;
  if (a.type === 'added') return [{ kind: 'added' }];
  if (a.type === 'schedule') return [];
  const p = propOf(a.config.prop);
  const to = a.config.to;
  if (to === undefined || to === null) return [{ kind: 'changed', prop: a.config.prop ?? null, op: 'edited' }];
  if (p?.type === 'multiSelect') return [{ kind: 'changed', prop: a.config.prop ?? null, op: 'added', value: to }];
  return [{ kind: 'changed', prop: a.config.prop ?? null, op: 'is', value: to }];
}

/** The rule's condition as a tree: the stored one, else its older flat conditions. */
export function conditionTree(a: Automation): FilterGroup {
  return toTree(a.config.conditions, a.config.conditionMatch, a.config.condition);
}

/** The pages an "edit pages in" action finds, as a tree: the stored one, else its older flat rules. */
export function targetTree(t: Extract<EditTarget, { mode: 'filter' }>): FilterGroup {
  return toTree(t.filters, t.match, t.filter);
}

/** A variable's query as a tree: the stored one, else its older flat rules. */
export function queryTree(q: NonNullable<AutoVar['query']>): FilterGroup {
  return toTree(q.filters, q.match, q.filter);
}

/** Whether the trigger page passes the rule's condition (a rule without one always does). */
export function conditionsHold(a: Automation, row: DbRow, props: Map<string, Property>, ctx: Ctx): boolean {
  return filterRows([row], conditionTree(a), props, ctx).length === 1;
}

const isEmptyCell = (v: CellValue | undefined) => v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && !v.length);

/** A cell as a list (a list type's value, or nothing). */
export function listOf(v: CellValue | undefined): string[] {
  return Array.isArray(v) ? v.map(String) : [];
}

/** A single value, as text, for comparing with what a trigger asks for. */
function single(v: CellValue | undefined): string {
  if (isEmptyCell(v)) return '';
  if (typeof v === 'object' && v && !Array.isArray(v) && 'start' in v) return (v as DateValue).start.slice(0, 10);
  return String(v);
}

/**
 * Whether a property's change (from `before` to `after`) starts a
 * "property edited" trigger. Nothing that didn't really change counts.
 */
export function changeFires(t: Extract<AutoTrigger, { kind: 'changed' }>, p: Property, before: CellValue | undefined, after: CellValue | undefined): boolean {
  if (t.prop !== null && t.prop !== p.id) return false;
  const norm = (v: CellValue | undefined) => (isEmptyCell(v) ? null : v);
  if (JSON.stringify(norm(before)) === JSON.stringify(norm(after))) return false;
  const want = t.value;
  const any = want === undefined || want === null || want === '';
  const isList = LIST_TYPES.has(p.type);
  const was = listOf(before);
  const now = listOf(after);
  switch (t.op) {
    case 'edited':
      return true;
    case 'is':
      if (any) return isEmptyCell(after);
      if (p.type === 'checkbox') return (after === true) === (want === true || want === 'true');
      if (isList) return now.includes(String(want)) && !was.includes(String(want));
      if (p.type === 'number') return typeof after === 'number' && after === Number(want);
      if (p.type === 'select' || p.type === 'status' || p.type === 'course') return after === want;
      return single(after).trim().toLowerCase() === String(want).trim().toLowerCase();
    case 'contains':
      if (any) return true;
      if (isList) return now.includes(String(want));
      return single(after).toLowerCase().includes(String(want).toLowerCase());
    case 'added': {
      const added = now.filter((x) => !was.includes(x));
      return any ? added.length > 0 : added.includes(String(want));
    }
    case 'removed': {
      const gone = was.filter((x) => !now.includes(x));
      return any ? gone.length > 0 : gone.includes(String(want));
    }
  }
}

/** Which edit kinds a property's trigger can use. */
export function changeOps(p: Property): ('edited' | 'is' | 'contains' | 'added' | 'removed')[] {
  if (LIST_TYPES.has(p.type)) return ['edited', 'is', 'added', 'removed'];
  if (p.type === 'checkbox' || p.type === 'select' || p.type === 'status' || p.type === 'course' || p.type === 'number' || p.type === 'date') return ['edited', 'is'];
  return ['edited', 'is', 'contains'];
}

// ------------------------------------------------------------------ schedules

type Schedule = Extract<AutoTrigger, { kind: 'schedule' }>;

/** A moment as a wall clock somewhere: its date, time and weekday (0 = Sunday). */
export function wallClock(at: number, tz: string): { date: string; time: string; weekday: number; day: number; lastDay: number } {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });
  const parts: Record<string, string> = {};
  for (const p of f.formatToParts(at)) parts[p.type] = p.value;
  const y = Number(parts.year);
  const m = Number(parts.month);
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}`,
    weekday,
    day: Number(parts.day),
    lastDay: new Date(Date.UTC(y, m, 0)).getUTCDate(),
  };
}

/** Whether a time zone name is one this computer knows. */
export function validZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Whether a schedule is due in the minute that holds `at`. */
export function dueAt(s: Schedule, at: number): boolean {
  if (!validZone(s.tz)) return false;
  const w = wallClock(at, s.tz);
  if (w.time !== s.time) return false;
  if (s.start && w.date < s.start) return false;
  if (s.end && w.date > s.end) return false;
  switch (s.every) {
    case 'day':
      return true;
    case 'weekday':
      return w.weekday >= 1 && w.weekday <= 5;
    case 'week':
      return (s.days?.length ? s.days : [1]).includes(w.weekday);
    case 'month':
      return w.day === Math.min(s.monthDay ?? 1, w.lastDay);
  }
}

const MINUTE = 60_000;
/** How far back a late tick looks (after the computer slept, say): missed runs aren't made up. */
export const CATCH_UP = 5 * MINUTE;

/** Whether a schedule came due after `from` and up to `to` (by the minute). */
export function dueBetween(s: Schedule, from: number, to: number): boolean {
  const start = Math.max(from, to - CATCH_UP);
  for (let m = Math.floor(start / MINUTE) * MINUTE + MINUTE; m <= to; m += MINUTE) if (dueAt(s, m)) return true;
  return false;
}

// ------------------------------------------------------------------ templates

/** A piece of action text: plain text, or a mention, formula or variable in braces. */
export type Piece =
  | { kind: 'text'; text: string }
  /** {Status}: a property of the trigger page. */
  | { kind: 'prop'; name: string }
  /** {@today}, {@now}. */
  | { kind: 'today' }
  | { kind: 'now' }
  /** {@page:ID}: a page (a person's row, say), as its title. */
  | { kind: 'page'; id: string }
  /** {=…}: a formula over the trigger page and variables. */
  | { kind: 'formula'; src: string }
  /** {$Name}: a variable. */
  | { kind: 'var'; name: string };

/** The end of a brace that starts at `i`, skipping braces inside quotes; -1 when it's never closed. */
function closing(text: string, i: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (quote) {
      if (c === '\\') j++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return j;
  }
  return -1;
}

/** Action text as pieces: "Review {Name} by {=dateAdd(now(), 2, "days")}". */
export function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let plain = '';
  const flush = () => {
    if (plain) out.push({ kind: 'text', text: plain });
    plain = '';
  };
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '{') {
      plain += text[i];
      continue;
    }
    const end = closing(text, i);
    const inner = end > i ? text.slice(i + 1, end) : '';
    if (end < 0 || !inner.trim()) {
      plain += text[i];
      continue;
    }
    flush();
    const s = inner.trim();
    if (s.startsWith('=')) out.push({ kind: 'formula', src: s.slice(1) });
    else if (s.startsWith('$')) out.push({ kind: 'var', name: s.slice(1).trim() });
    else if (s === '@today') out.push({ kind: 'today' });
    else if (s === '@now') out.push({ kind: 'now' });
    else if (s.startsWith('@page:')) out.push({ kind: 'page', id: s.slice(6).trim() });
    else out.push({ kind: 'prop', name: s });
    i = end;
  }
  flush();
  return out;
}

/** A variable's name, as later formulas and {$…} use it: letters, digits and _ only, not starting with a digit. */
export const VAR_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

// ------------------------------------------------------------------ outgoing

/** A draft email for the mail app (RFC 6068); the app sends nothing itself. */
export function mailtoUrl(m: { to: string[]; cc?: string[]; bcc?: string[]; subject: string; body: string; replyTo?: string }): string {
  const enc = (s: string) => encodeURIComponent(s);
  const q: string[] = [];
  if (m.cc?.length) q.push(`cc=${m.cc.map(enc).join(',')}`);
  if (m.bcc?.length) q.push(`bcc=${m.bcc.map(enc).join(',')}`);
  if (m.subject) q.push(`subject=${enc(m.subject)}`);
  // Line breaks as CRLF, as mail expects.
  if (m.body) q.push(`body=${enc(m.body.replace(/\r?\n/g, '\r\n'))}`);
  if (m.replyTo) q.push(`reply-to=${enc(m.replyTo)}`);
  return `mailto:${m.to.map(enc).join(',')}${q.length ? `?${q.join('&')}` : ''}`;
}

/** What a webhook sends: the rule, what started it, and the trigger page with its properties (as text). */
export function webhookPayload(x: {
  rule: { id: string; name: string };
  trigger: string;
  database: { id: string; title: string };
  page: { id: string; title: string; properties: Record<string, string> } | null;
  at: number;
}) {
  return {
    automation: x.rule.name,
    automationId: x.rule.id,
    trigger: x.trigger,
    database: x.database,
    page: x.page,
    sentAt: new Date(x.at).toISOString(),
  };
}

/** Whether a webhook address can be used: http or https, with a host. */
export function validWebUrl(url: string): boolean {
  try {
    const u = new URL(url.trim());
    return (u.protocol === 'http:' || u.protocol === 'https:') && !!u.hostname;
  } catch {
    return false;
  }
}

/** Whether a reply's status is a success. */
export const okStatus = (status: number) => status >= 200 && status < 300;
