/**
 * Database automations: when a page is added, a property is edited, or a
 * clock time comes, run a rule's actions in order: edit the trigger page,
 * add or edit pages elsewhere, notify, draft an email, call a webhook or
 * Slack, define variables for later actions.
 *
 * Edits reach rules through the one place they all pass, `databases.set`
 * and `addRow`/`addRows` (see `handle`). What a rule changes is written with
 * `automate: false`, so automations never start other automations: that's
 * the guard against rules setting each other off forever.
 *
 * A rule that fails while running is paused, with the reason, until it's
 * resumed by hand. Every run (and what it sent) is kept in its history.
 * Scheduled rules tick only while the app is open; missed times aren't made up.
 */

import { openUrl } from '@tauri-apps/plugin-opener';
import { api } from './api';
import { databases, stamp, type CellSet } from './databases.svelte';
import { store } from './store.svelte';
import { ui } from './ui.svelte';
import { t } from './i18n';
import { FRow, FormulaError, parse as parseFormula, run, toText, type FValue, type Scope, type Vars } from './db/formula';
import { filterRows } from './db/query';
import { rulesOf, toTree } from './db/filter-tree';
import { formatDay, formatTimestamp, isoDate } from './db/schema';
import { LIST_TYPES, VAR_NAME, changeFires, conditionTree, conditionsHold, dueBetween, listOf, mailtoUrl, okStatus, pieces, triggersOf, validWebUrl, validZone, webhookPayload } from './db/automation';
import type {
  ActionValue,
  AutoTrigger,
  AutoVar,
  Automation,
  AutomationRun,
  CellAction,
  CellValue,
  DbAction,
  DbRow,
  FilterRule,
  InboxItem,
  Property,
  PropertyType,
  Recipient,
  RunStep,
} from './types';

/** Types an automation can set (a button's set, plus relations and tags, item by item). */
// Spelled out (not built from ACTION_TYPES): databases.svelte.ts imports this module, so nothing of it can be read while this one loads.
export const AUTO_SET_TYPES = new Set<PropertyType>(['title', 'text', 'number', 'select', 'multiSelect', 'status', 'date', 'checkbox', 'url', 'email', 'phone', 'course', 'relation', 'tags']);

/** How long "all of these" triggers wait for one another. */
export const ALL_WINDOW = 3000;
/**
 * A page just added is usually still being named: a rule's actions after its
 * first edits wait for the title (or this long), so a webhook or a new page
 * built from {Name} doesn't get "Untitled".
 */
export const ADDED_SETTLE = 3000;
/** How often scheduled rules are checked. */
const TICK = 15_000;
const SETTINGS_KEY = 'thoughtnotes.automations.v1';

/** A change that can start rules. */
export interface AutoEvent {
  kind: 'added' | 'changed';
  row: DbRow;
  prop?: Property;
  before?: CellValue;
  after?: CellValue;
}

type Cause = AutomationRun['trigger'];

/** A run's failure, in words for the person (and the reason a rule pauses). */
class RunError extends Error {}

/** One run's shared state: the trigger page and the variables actions have defined. */
interface RunCtx {
  dbId: string;
  rule: Automation;
  row: DbRow | null;
  cause: Cause;
  vars: Vars | undefined;
  now: number;
}

interface Settings {
  /** Slack's incoming webhook address: kept on this computer, sent nowhere but Slack. */
  slackUrl: string;
}

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { slackUrl: '', ...JSON.parse(raw) };
  } catch {
    /* private window or blocked storage: defaults */
  }
  return { slackUrl: '' };
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

class Automate {
  settings = $state<Settings>(loadSettings());
  inbox = $state<InboxItem[]>([]);
  unread = $derived(this.inbox.filter((x) => !x.readAt).length);
  /** Goes up after every run, so open histories reload. */
  runs = $state(0);

  /** "All of these" rules waiting for the rest of their triggers: rule|row → triggers seen so far. */
  #pending = new Map<string, { hits: Set<number>; timer: ReturnType<typeof setTimeout> }>();
  /** Runs of "page added" rules waiting for the new page's title: row → runs to start. */
  #settling = new Map<string, { timer: ReturnType<typeof setTimeout>; runs: (() => void)[] }>();
  #timer: ReturnType<typeof setInterval> | null = null;
  #lastTick = Date.now();

  saveSettings(patch: Partial<Settings>) {
    Object.assign(this.settings, patch);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify($state.snapshot(this.settings)));
    } catch {
      /* not kept: still used for this session */
    }
  }

  /** Starts the clock for scheduled rules and loads the inbox (once). */
  start() {
    if (this.#timer) return;
    this.#lastTick = Date.now();
    this.#timer = setInterval(() => this.tick(), TICK);
    void this.loadInbox();
  }

  // ------------------------------------------------------------ triggers

  /**
   * Edits made by a person (typing, a button, a command) as they're written.
   * Rules they start run after; what a rule sets on the trigger page before
   * any other action comes back to join the person's undo step (what they
   * set by hand wins over what a rule would set).
   */
  handle(events: AutoEvent[]): CellSet[] {
    const lead: CellSet[] = [];
    const touched = new Set(events.filter((e) => e.prop).map((e) => `${e.row.id}|${e.prop!.id}`));
    // A new page's title arrived: its "page added" runs go now.
    for (const ev of events) if (ev.kind === 'changed' && ev.prop?.type === 'title') this.#settle(ev.row.id);
    for (const ev of events) {
      if (ev.row.template) continue;
      for (const a of databases.automations(ev.row.dbId)) {
        if (a.config.off || a.config.paused) continue;
        const trigs = triggersOf(a, (id) => databases.prop(ev.row.dbId, id));
        if (!trigs.length || trigs.some((x) => x.kind === 'schedule')) continue;
        const hits = trigs.flatMap((x, i) => (this.#hits(x, ev) ? [i] : []));
        if (!hits.length) continue;
        if (a.config.match === 'all' && trigs.length > 1) {
          this.#gather(ev.row.dbId, a, ev.row, hits, trigs.length, ev.kind);
          continue;
        }
        if (!this.#conditionsHold(a, ev.row)) continue;
        lead.push(...this.#start(ev.row.dbId, a, ev.row, ev.kind, touched));
      }
    }
    return lead;
  }

  #hits(x: AutoTrigger, ev: AutoEvent): boolean {
    if (x.kind === 'added') return ev.kind === 'added';
    if (x.kind === 'changed') return ev.kind === 'changed' && !!ev.prop && changeFires(x, ev.prop, ev.before, ev.after);
    return false;
  }

  /** An "all of these" rule: fires once every trigger has happened to the row within a few seconds. */
  #gather(dbId: string, a: Automation, row: DbRow, hits: number[], total: number, cause: Cause) {
    const key = `${a.id}|${row.id}`;
    const cur = this.#pending.get(key) ?? { hits: new Set<number>(), timer: setTimeout(() => this.#pending.delete(key), ALL_WINDOW) };
    for (const h of hits) cur.hits.add(h);
    this.#pending.set(key, cur);
    if (cur.hits.size < total) return;
    clearTimeout(cur.timer);
    this.#pending.delete(key);
    queueMicrotask(() => {
      if (this.#conditionsHold(a, row)) void this.#launch(dbId, a, row, cause, 0, []);
    });
  }

  #conditionsHold(a: Automation, row: DbRow): boolean {
    return conditionsHold(a, row, databases.propMap(row.dbId), databases.ctx(row.dbId));
  }

  /**
   * Starts a run: the leading "edit property" actions are worked out now
   * (to join the edit that started them), the rest run after.
   */
  #start(dbId: string, a: Automation, row: DbRow, cause: Cause, touched: Set<string>): CellSet[] {
    const sets: CellSet[] = [];
    const steps: RunStep[] = [];
    const actions = a.config.actions ?? [];
    let k = 0;
    if (!this.problems(dbId, a).length) {
      const ctx = this.#ctx(dbId, a, row, cause);
      for (; k < actions.length; k++) {
        const act = actions[k];
        if (act.type !== 'set') break;
        const p = databases.prop(dbId, act.prop);
        if (!p) break;
        let value: CellValue;
        try {
          value = this.#value(ctx, row, p, act.value);
        } catch {
          break; // the run itself will meet (and report) the same problem
        }
        const key = `${row.id}|${p.id}`;
        if (!touched.has(key)) {
          touched.add(key);
          sets.push({ row, prop: p, value });
        }
        steps.push({ type: 'set', ok: true, text: t('automate.step.set', { property: p.name }) });
      }
    }
    const go = () => void this.#launch(dbId, a, row, cause, k, steps);
    if (cause === 'added' && k < actions.length && !(store.byId.get(row.id)?.title ?? '').trim()) this.#wait(row.id, go);
    else go();
    return sets;
  }

  /** Holds a run until the new page `rowId` is named (or ADDED_SETTLE passes). */
  #wait(rowId: string, run: () => void) {
    const cur = this.#settling.get(rowId) ?? { timer: setTimeout(() => this.#settle(rowId), ADDED_SETTLE), runs: [] };
    cur.runs.push(run);
    this.#settling.set(rowId, cur);
  }

  #settle(rowId: string) {
    const cur = this.#settling.get(rowId);
    if (!cur) return;
    clearTimeout(cur.timer);
    this.#settling.delete(rowId);
    // After the edit that named it is written.
    queueMicrotask(() => {
      for (const run of cur.runs) run();
    });
  }

  /** Checks scheduled rules: those due since the last tick run now. */
  tick(now = Date.now()) {
    const from = this.#lastTick;
    this.#lastTick = now;
    for (const db of databases.list) {
      for (const a of databases.automations(db.id)) {
        if (a.config.off || a.config.paused) continue;
        const s = (a.config.triggers ?? []).find((x) => x.kind === 'schedule');
        if (s && s.kind === 'schedule' && dueBetween(s, from, now)) void this.#launch(db.id, a, null, 'schedule', 0, []);
      }
    }
  }

  /** "Run now": the rule's actions, once, for a page (or none, for a scheduled rule). */
  async runNow(dbId: string, ruleId: string, rowId: string | null): Promise<AutomationRun | null> {
    const a = databases.automations(dbId).find((x) => x.id === ruleId);
    if (!a) return null;
    const row = rowId ? (databases.rows[rowId] ?? null) : null;
    return this.#launch(dbId, a, row, 'manual', 0, []);
  }

  /** Takes a paused rule off pause (after its problem is fixed). */
  resume(dbId: string, ruleId: string) {
    const a = databases.automations(dbId).find((x) => x.id === ruleId);
    if (a) databases.updateAutomation(dbId, ruleId, { config: { ...a.config, paused: null } });
  }

  // ------------------------------------------------------------ running

  #ctx(dbId: string, rule: Automation, row: DbRow | null, cause: Cause): RunCtx {
    return { dbId, rule, row, cause, vars: undefined, now: Date.now() };
  }

  async #launch(dbId: string, a: Automation, row: DbRow | null, cause: Cause, from: number, done: RunStep[]): Promise<AutomationRun> {
    const ctx = this.#ctx(dbId, a, row, cause);
    const record: AutomationRun = {
      id: crypto.randomUUID(),
      dbId,
      ruleId: a.id,
      ruleName: this.name(a),
      trigger: cause,
      pageId: row?.id ?? null,
      startedAt: ctx.now,
      finishedAt: null,
      status: 'ok',
      error: null,
      steps: [...done],
    };
    try {
      const problems = this.problems(dbId, a);
      if (problems.length) throw new RunError(problems[0]);
      const actions = a.config.actions ?? [];
      for (let i = from; i < actions.length; i++) {
        const step = await this.#do(ctx, actions[i], record.steps);
        record.steps.push(step);
      }
    } catch (e) {
      record.status = 'failed';
      record.error = message(e);
      record.steps.push({ type: (a.config.actions ?? [])[record.steps.length]?.type ?? 'set', ok: false, text: t('automate.step.failed'), error: record.error });
      this.#pause(dbId, a, record.error);
    }
    record.finishedAt = Date.now();
    await api.logAutomationRun(record).catch((e) => console.error(e));
    this.runs++;
    return record;
  }

  /** Pauses a rule after a failed run, and says so (here and in the inbox). */
  #pause(dbId: string, a: Automation, reason: string) {
    const live = databases.automations(dbId).find((x) => x.id === a.id);
    if (!live) return;
    databases.updateAutomation(dbId, a.id, { config: { ...live.config, paused: { at: Date.now(), reason } } });
    const title = t('automate.paused.title', { name: this.name(a) });
    void this.#deliver(title, reason, dbId);
  }

  /** A notification: the system's, and one kept in the inbox. */
  async #deliver(title: string, body: string, pageId: string | null) {
    await api.notify(title, body).catch(() => {});
    const item = await api.addInbox(title, body, pageId).catch(() => null);
    if (item) this.inbox = [item, ...this.inbox];
  }

  async #do(ctx: RunCtx, a: DbAction, steps: RunStep[]): Promise<RunStep> {
    const label = { undone: t('automate.history.undone', { name: this.name(ctx.rule) }), redone: t('automate.history.redone', { name: this.name(ctx.rule) }) };
    switch (a.type) {
      case 'set': {
        const row = this.#needRow(ctx);
        const p = this.#needProp(ctx.dbId, a.prop);
        databases.set([{ row, prop: p, value: this.#value(ctx, row, p, a.value) }], { automate: false, label });
        return { type: 'set', ok: true, text: t('automate.step.set', { property: p.name }) };
      }
      case 'add': {
        const db = a.db || ctx.dbId;
        if (!databases.schemas[db]) throw new RunError(t('automate.error.noDatabase'));
        await databases.ensure([db]);
        const cells: Record<string, CellValue> = {};
        let tagList: string[] | undefined;
        const link = a.link ? databases.prop(db, a.link) : undefined;
        if (link?.type === 'relation' && ctx.row && link.config.database === ctx.dbId) cells[link.id] = [ctx.row.id];
        let title = this.fill(ctx, a.title ?? '');
        for (const c of a.cells ?? []) {
          const p = this.#needProp(db, c.prop);
          const v = this.#value(ctx, null, p, c.value);
          if (p.type === 'title') title = typeof v === 'string' ? v : title;
          else if (p.type === 'tags') tagList = listOf(v);
          else cells[p.id] = p.type === 'relation' && link?.id === p.id ? [...new Set([...listOf(cells[p.id]), ...listOf(v)])] : v;
        }
        const made = await databases.addRow(db, { title, cells, tags: tagList, automate: false });
        if (!made) throw new RunError(t('automate.error.addFailed'));
        if (a.open) {
          store.open(made.id);
          ui.focusTitle = made.id;
        }
        return { type: 'add', ok: true, text: t('automate.step.added', { title: title || t('common.untitled'), database: this.dbName(db) }) };
      }
      case 'edit': {
        if (!databases.schemas[a.db]) throw new RunError(t('automate.error.noDatabase'));
        await databases.ensure([a.db]);
        const targets = this.#targets(ctx, a);
        const changes: CellSet[] = [];
        for (const row of targets) {
          for (const c of a.sets) {
            const p = this.#needProp(a.db, c.prop);
            changes.push({ row, prop: p, value: this.#value(ctx, row, p, c.value) });
          }
        }
        if (changes.length) databases.set(changes, { automate: false, label });
        return { type: 'edit', ok: true, text: t('automate.step.edited', { count: targets.length, database: this.dbName(a.db) }) };
      }
      case 'notify': {
        const names = this.#people(ctx, a.to).map((x) => x.name);
        const body = this.fill(ctx, a.message);
        if (!names.length) throw new RunError(t('automate.error.noRecipients'));
        const title = t('automate.notify.title', { names: names.join(', ') });
        await this.#deliver(title, body, ctx.row?.id ?? ctx.dbId);
        return { type: 'notify', ok: true, text: t('automate.step.notified', { names: names.join(', ') }), sent: { title, body } };
      }
      case 'mail': {
        const to = this.#emails(ctx, a.to);
        if (!to.length) throw new RunError(t('automate.error.noAddress'));
        const url = mailtoUrl({ to, cc: this.#emails(ctx, a.cc ?? []), bcc: this.#emails(ctx, a.bcc ?? []), subject: this.fill(ctx, a.subject), body: this.fill(ctx, a.message), replyTo: a.replyTo?.trim() || undefined });
        await openUrl(url).catch((e) => {
          throw new RunError(t('automate.error.mailApp', { message: message(e) }));
        });
        return { type: 'mail', ok: true, text: t('automate.step.mailed', { to: to.join(', ') }), sent: { url } };
      }
      case 'webhook': {
        if (!validWebUrl(a.url)) throw new RunError(t('automate.error.badUrl'));
        const payload = webhookPayload({
          rule: { id: ctx.rule.id, name: this.name(ctx.rule) },
          trigger: ctx.cause,
          database: { id: ctx.dbId, title: this.dbName(ctx.dbId) },
          page: ctx.row ? { id: ctx.row.id, title: databases.title(ctx.row), properties: Object.fromEntries(databases.fields(ctx.row)) } : null,
          at: Date.now(),
        });
        return this.#post('webhook', a.url.trim(), payload);
      }
      case 'slack': {
        const url = this.settings.slackUrl.trim();
        if (!validWebUrl(url)) throw new RunError(t('automate.error.noSlack'));
        return this.#post('slack', url, { text: this.fill(ctx, a.message, false) });
      }
      case 'vars': {
        for (const v of a.vars) ctx.vars = { name: v.name.toLowerCase(), value: await this.#varValue(ctx, v), up: ctx.vars };
        return { type: 'vars', ok: true, text: t('automate.step.vars', { names: a.vars.map((v) => v.name).join(', ') }) };
      }
      case 'open': {
        const row = this.#needRow(ctx);
        store.open(row.id);
        return { type: 'open', ok: true, text: t('automate.step.opened') };
      }
      case 'url': {
        const url = this.fill(ctx, a.url.trim());
        await openUrl(/^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`);
        return { type: 'url', ok: true, text: url };
      }
    }
    void steps;
  }

  /** POSTs JSON; a reply other than 2xx fails the run (and pauses the rule). */
  async #post(type: 'webhook' | 'slack', url: string, payload: unknown): Promise<RunStep> {
    let reply: { status: number; body: string };
    try {
      reply = await api.automationPost(url, JSON.stringify(payload));
    } catch (e) {
      throw new RunError(message(e));
    }
    if (!okStatus(reply.status)) throw new RunError(t('automate.error.rejected', { status: reply.status, reply: reply.body.slice(0, 200) }));
    return { type, ok: true, text: `POST ${url} → ${reply.status}`, sent: payload, status: reply.status, reply: reply.body };
  }

  #needRow(ctx: RunCtx): DbRow {
    if (!ctx.row) throw new RunError(t('automate.error.noTriggerPage'));
    return ctx.row;
  }

  #needProp(dbId: string, id: string): Property {
    const p = databases.prop(dbId, id);
    if (!p) throw new RunError(t('automate.error.noProperty'));
    return p;
  }

  /** The rows an "edit pages in" action changes. */
  #targets(ctx: RunCtx, a: Extract<DbAction, { type: 'edit' }>): DbRow[] {
    if (a.target.mode === 'var') return this.#rowsOf(this.#var(ctx, a.target.name)).filter((r) => r.dbId === a.db);
    return filterRows(databases.rowsOf(a.db), toTree(a.target.filters, a.target.match, a.target.filter), databases.propMap(a.db), databases.ctx(a.db));
  }

  /** Rows a value holds (a variable's, a relation's). */
  #rowsOf(v: FValue): DbRow[] {
    const list = Array.isArray(v) ? v : [v];
    return list.flatMap((x) => (x instanceof FRow && databases.rows[x.id] ? [databases.rows[x.id]] : []));
  }

  #var(ctx: RunCtx, name: string): FValue {
    const key = name.trim().toLowerCase();
    for (let v = ctx.vars; v; v = v.up) if (v.name === key) return v.value;
    throw new RunError(t('automate.error.noVariable', { name }));
  }

  async #varValue(ctx: RunCtx, v: AutoVar): Promise<FValue> {
    if (v.query) {
      if (!databases.schemas[v.query.db]) throw new RunError(t('automate.error.noDatabase'));
      await databases.ensure([v.query.db]);
      const rows = filterRows(databases.rowsOf(v.query.db), toTree(v.query.filters, v.query.match, v.query.filter), databases.propMap(v.query.db), databases.ctx(v.query.db));
      return rows.map((r) => new FRow(r.id, databases.title(r)));
    }
    return this.#formula(ctx, v.formula);
  }

  /** What formulas in a run see: the trigger page's properties (if any) and the variables so far. */
  #scope(ctx: RunCtx): Scope {
    const base: Scope = ctx.row
      ? databases.scope(ctx.row, ctx.now)
      : {
          now: ctx.now,
          prop: () => undefined,
          row: (r) => (databases.rows[r.id] ? databases.scope(databases.rows[r.id], ctx.now, true) : undefined),
        };
    return { ...base, vars: ctx.vars };
  }

  #formula(ctx: RunCtx, src: string): FValue {
    const v = run(src, this.#scope(ctx));
    if (v instanceof FormulaError) throw new RunError(t('automate.error.formula', { message: v.message }));
    return v;
  }

  /** Action text with its mentions, formulas and variables filled in. */
  fill(ctx: RunCtx, text: string, formulas = true): string {
    return pieces(text)
      .map((x) => {
        switch (x.kind) {
          case 'text':
            return x.text;
          case 'today':
            return formatDay(isoDate(new Date(ctx.now)));
          case 'now':
            return formatTimestamp(ctx.now);
          case 'page':
            return databases.rows[x.id] ? databases.title(x.id) : (store.byId.get(x.id)?.title ?? '');
          case 'var':
            return toText(this.#var(ctx, x.name));
          case 'formula':
            return formulas ? toText(this.#formula(ctx, x.src)) : `{=${x.src}}`;
          case 'prop': {
            const row = this.#needRow(ctx);
            const n = x.name.trim().toLowerCase();
            const p = databases.props(row.dbId).find((q) => q.name.trim().toLowerCase() === n);
            if (!p) throw new RunError(t('automate.error.noPropertyNamed', { name: x.name }));
            return p.type === 'title' ? databases.title(row) : databases.text(row, p);
          }
        }
      })
      .join('');
  }

  /** The value an action puts in a property of `row` (null for a page being made). */
  #value(ctx: RunCtx, row: DbRow | null, p: Property, v: ActionValue): CellValue {
    const cur = row ? databases.raw(row, p) : null;
    switch (v.mode) {
      case 'clear':
        return p.type === 'checkbox' ? false : LIST_TYPES.has(p.type) ? [] : null;
      case 'today': {
        const d = new Date();
        d.setDate(d.getDate() + (v.days ?? 0));
        return { start: isoDate(d) };
      }
      case 'now':
        return { start: stamp(Date.now()) };
      case 'toggle':
        return cur !== true;
      case 'add':
        return (typeof cur === 'number' ? cur : 0) + (Number(v.by) || 0);
      case 'value':
        return structuredClone($state.snapshot(v.value)) as CellValue;
      case 'include':
      case 'exclude': {
        const ids = v.ids.flatMap((id) => this.#ids(ctx, id));
        const now = listOf(cur);
        if (v.mode === 'exclude') return now.filter((x) => !ids.includes(x));
        const next = [...new Set([...now, ...ids])];
        // A row has one parent.
        return p.config.parent ? next.slice(-1) : next;
      }
      case 'text':
        return databases.parse(this.fill(ctx, v.text), p);
    }
  }

  /** What an item of an include/exclude list stands for: the trigger page, a variable's rows, or itself. */
  #ids(ctx: RunCtx, id: string): string[] {
    if (id === '@trigger') return [this.#needRow(ctx).id];
    if (id.startsWith('$')) return this.#rowsOf(this.#var(ctx, id.slice(1))).map((r) => r.id);
    return [id];
  }

  /** People (rows) a notification names: chosen ones, and those in a property of the trigger page. */
  #people(ctx: RunCtx, to: Recipient[]): { id: string; name: string; email?: string }[] {
    const out: { id: string; name: string; email?: string }[] = [];
    for (const r of to) {
      if (r.kind === 'row') {
        if (databases.rows[r.id] || store.byId.get(r.id)) out.push({ id: r.id, name: databases.title(r.id) || t('common.untitled'), email: this.#emailOf(r.id) });
      } else if (r.kind === 'prop') {
        const row = this.#needRow(ctx);
        const p = this.#needProp(ctx.dbId, r.prop);
        if (p.type === 'relation') for (const id of listOf(databases.raw(row, p))) out.push({ id, name: databases.title(id) || t('common.untitled'), email: this.#emailOf(id) });
        else {
          const text = databases.text(row, p).trim();
          if (text) out.push({ id: text, name: text, email: p.type === 'email' ? text : undefined });
        }
      } else if (r.email.trim()) out.push({ id: r.email, name: r.email.trim(), email: r.email.trim() });
    }
    return out.filter((x, i) => out.findIndex((y) => y.id === x.id) === i);
  }

  #emails(ctx: RunCtx, to: Recipient[]): string[] {
    return [...new Set(this.#people(ctx, to).flatMap((x) => (x.email ? [x.email] : [])))];
  }

  /** A row's email address: its first email property with one. */
  #emailOf(rowId: string): string | undefined {
    const row = databases.rows[rowId];
    if (!row) return undefined;
    for (const p of databases.props(row.dbId)) if (p.type === 'email') {
      const v = databases.text(row, p).trim();
      if (v) return v;
    }
    return undefined;
  }

  // ------------------------------------------------------------ checks

  name(a: Automation): string {
    return a.name.trim() || t('automate.untitled');
  }

  dbName(dbId: string): string {
    return store.byId.get(dbId)?.title || t('common.untitled');
  }

  /**
   * What's wrong with a rule, in words: a missing database or property, a
   * formula that doesn't read, a schedule mixed with other triggers… The
   * builder won't save one, and a rule that develops one fails (and pauses)
   * when it next runs.
   */
  problems(dbId: string, a: Automation): string[] {
    const out: string[] = [];
    const trigs = triggersOf(a, (id) => databases.prop(dbId, id));
    const scheduled = trigs.some((x) => x.kind === 'schedule');
    if (!trigs.length) out.push(t('automate.problem.noTrigger'));
    if (scheduled && trigs.length > 1) out.push(t('automate.problem.scheduleAlone'));
    for (const x of trigs) {
      if (x.kind === 'changed' && x.prop !== null && !databases.prop(dbId, x.prop)) out.push(t('automate.problem.triggerProperty'));
      if (x.kind === 'schedule') {
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(x.time)) out.push(t('automate.problem.time'));
        if (!validZone(x.tz)) out.push(t('automate.problem.zone'));
        if (x.start && x.end && x.end < x.start) out.push(t('automate.problem.dates'));
      }
    }
    for (const c of rulesOf(conditionTree(a))) if (!databases.prop(dbId, c.prop)) out.push(t('automate.problem.conditionProperty'));
    const actions = a.config.actions ?? [];
    if (!actions.length) out.push(t('automate.problem.noActions'));
    const vars = new Set<string>();
    const text = (s: string, formulas = true) => this.#textProblems(dbId, s, scheduled, vars, formulas, out);
    const cells = (db: string, list: CellAction[]) => {
      for (const c of list) {
        const p = databases.prop(db, c.prop);
        if (!p) out.push(t('automate.problem.actionProperty'));
        else if (!AUTO_SET_TYPES.has(p.type)) out.push(t('automate.problem.cantSet', { property: p.name }));
        if (c.value.mode === 'text') text(c.value.text);
        if (c.value.mode === 'include' || c.value.mode === 'exclude')
          for (const id of c.value.ids) {
            if (id === '@trigger' && scheduled) out.push(t('automate.problem.needsTriggerPage'));
            if (id.startsWith('$') && !vars.has(id.slice(1).toLowerCase())) out.push(t('automate.problem.unknownVariable', { name: id.slice(1) }));
          }
      }
    };
    for (const act of actions) {
      switch (act.type) {
        case 'set':
          if (scheduled) out.push(t('automate.problem.scheduleEdit'));
          cells(dbId, [{ prop: act.prop, value: act.value }]);
          break;
        case 'add':
          if (!databases.schemas[act.db || dbId]) out.push(t('automate.problem.database'));
          else cells(act.db || dbId, act.cells ?? []);
          text(act.title ?? '');
          break;
        case 'edit':
          if (!databases.schemas[act.db]) {
            out.push(t('automate.problem.database'));
            break;
          }
          if (act.target.mode === 'var' && !vars.has(act.target.name.toLowerCase())) out.push(t('automate.problem.unknownVariable', { name: act.target.name }));
          if (act.target.mode === 'filter') for (const f of rulesOf(toTree(act.target.filters, act.target.match, act.target.filter))) if (!databases.prop(act.db, f.prop)) out.push(t('automate.problem.filterProperty'));
          if (!act.sets.length) out.push(t('automate.problem.nothingToEdit'));
          cells(act.db, act.sets);
          break;
        case 'notify':
          if (!act.to.length) out.push(t('automate.problem.noRecipients'));
          this.#recipientProblems(dbId, act.to, scheduled, out);
          if (!act.message.trim()) out.push(t('automate.problem.noMessage'));
          text(act.message);
          break;
        case 'mail':
          if (!act.to.length) out.push(t('automate.problem.noRecipients'));
          for (const list of [act.to, act.cc ?? [], act.bcc ?? []]) this.#recipientProblems(dbId, list, scheduled, out);
          text(act.subject);
          text(act.message);
          break;
        case 'webhook':
          if (!validWebUrl(act.url)) out.push(t('automate.problem.webhookUrl'));
          break;
        case 'slack':
          if (!validWebUrl(this.settings.slackUrl)) out.push(t('automate.problem.slackUrl'));
          if (!act.message.trim()) out.push(t('automate.problem.noMessage'));
          text(act.message, false);
          break;
        case 'vars':
          for (const v of act.vars) {
            if (!VAR_NAME.test(v.name)) out.push(t('automate.problem.variableName', { name: v.name }));
            else if (vars.has(v.name.toLowerCase())) out.push(t('automate.problem.variableTwice', { name: v.name }));
            if (v.query) {
              if (!databases.schemas[v.query.db]) out.push(t('automate.problem.database'));
              else for (const f of rulesOf(toTree(v.query.filters, v.query.match, v.query.filter))) if (!databases.prop(v.query.db, f.prop)) out.push(t('automate.problem.filterProperty'));
            } else this.#formulaProblem(dbId, v.formula, scheduled, out);
            vars.add(v.name.toLowerCase());
          }
          break;
        case 'open':
          if (scheduled) out.push(t('automate.problem.needsTriggerPage'));
          break;
        case 'url':
          text(act.url);
          break;
      }
    }
    return [...new Set(out)];
  }

  #textProblems(dbId: string, s: string, scheduled: boolean, vars: Set<string>, formulas: boolean, out: string[]) {
    for (const x of pieces(s)) {
      if (x.kind === 'prop') {
        if (scheduled) out.push(t('automate.problem.needsTriggerPage'));
        else if (!databases.props(dbId).some((q) => q.name.trim().toLowerCase() === x.name.trim().toLowerCase())) out.push(t('automate.problem.mentionProperty', { name: x.name }));
      } else if (x.kind === 'var' && !vars.has(x.name.toLowerCase())) out.push(t('automate.problem.unknownVariable', { name: x.name }));
      else if (x.kind === 'formula') {
        if (!formulas) out.push(t('automate.problem.slackFormula'));
        else this.#formulaProblem(dbId, x.src, scheduled, out);
      }
    }
  }

  #formulaProblem(dbId: string, src: string, scheduled: boolean, out: string[]) {
    if (!src.trim()) {
      out.push(t('automate.problem.emptyFormula'));
      return;
    }
    try {
      parseFormula(src);
    } catch (e) {
      out.push(t('automate.problem.formula', { message: e instanceof FormulaError ? e.message : message(e) }));
      return;
    }
    if (scheduled && /\bprop\s*\(/.test(src)) out.push(t('automate.problem.needsTriggerPage'));
    void dbId;
  }

  #recipientProblems(dbId: string, to: Recipient[], scheduled: boolean, out: string[]) {
    for (const r of to) {
      if (r.kind === 'prop') {
        if (scheduled) out.push(t('automate.problem.needsTriggerPage'));
        else if (!databases.prop(dbId, r.prop)) out.push(t('automate.problem.actionProperty'));
      } else if (r.kind === 'row' && !store.byId.get(r.id)) out.push(t('automate.problem.missingPerson'));
      else if (r.kind === 'email' && !/^[^\s@]+@[^\s@]+$/.test(r.email.trim())) out.push(t('automate.problem.email', { email: r.email }));
    }
  }

  // ------------------------------------------------------------ inbox

  async loadInbox() {
    this.inbox = await api.listInbox(100).catch(() => []);
  }

  async readAll() {
    await api.readInbox([]).catch(() => {});
    const now = Date.now();
    this.inbox = this.inbox.map((x) => (x.readAt ? x : { ...x, readAt: now }));
  }

  async clearInbox() {
    await api.clearInbox().catch(() => {});
    this.inbox = [];
  }

  history(dbId: string, ruleId: string | null, limit = 30): Promise<AutomationRun[]> {
    return api.listAutomationRuns(dbId, ruleId, limit).catch(() => []);
  }
}

export const automate = new Automate();

/** A list filter's rows in another database, for pickers. */
export type { FilterRule };
