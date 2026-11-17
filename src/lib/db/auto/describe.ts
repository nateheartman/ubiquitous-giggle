/** Automations in words, for the list of rules: "When Status becomes Done, set Finished to today, then notify Alice". */

import { databases } from '../../databases.svelte';
import { store } from '../../store.svelte';
import { planner } from '../../planner.svelte';
import { option } from '../schema';
import { triggersOf } from '../automation';
import { t } from '../../i18n';
import { fmt } from '../../i18n/format';
import type { ActionValue, AutoTrigger, Automation, DbAction, Property, Recipient } from '../../types';

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

/** A weekday's name (0 = Sunday), in the app's language. */
export function weekdayName(d: number, width: 'long' | 'short' = 'long'): string {
  // 2026-11-15 was a Sunday.
  return fmt.date(new Date(2026, 10, 15 + d), { weekday: width });
}
export { WEEKDAYS };

/** A value a trigger asks for, in words. */
function valueText(p: Property | undefined, v: unknown): string {
  if (!p) return String(v ?? '');
  if (p.type === 'select' || p.type === 'status' || p.type === 'multiSelect') return option(p, v)?.name ?? t('dbAuto.missingOption');
  if (p.type === 'course') return planner.courseById.get(String(v))?.name ?? t('dbAuto.missingOption');
  if (p.type === 'relation') return databases.title(String(v)) || t('common.untitled');
  return String(v ?? '');
}

/** One trigger in words, as the start of a sentence ("When Status becomes Done"). */
export function describeTrigger(dbId: string, x: AutoTrigger): string {
  if (x.kind === 'added') return t('dbAuto.automations.whenAdded');
  if (x.kind === 'schedule') {
    const at = x.time;
    switch (x.every) {
      case 'day':
        return t('automate.when.daily', { time: at });
      case 'weekday':
        return t('automate.when.weekdays', { time: at });
      case 'week':
        return t('automate.when.weekly', { days: fmt.list((x.days?.length ? x.days : [1]).map((d) => weekdayName(d)), 'conjunction', 'narrow'), time: at });
      case 'month':
        return t('automate.when.monthly', { day: x.monthDay ?? 1, time: at });
    }
  }
  const p = databases.prop(dbId, x.prop);
  if (x.prop !== null && !p) return t('automate.when.missingProperty');
  const property = p?.name ?? '';
  const any = x.value === undefined || x.value === null || x.value === '';
  switch (x.op) {
    case 'edited':
      return p ? t('dbAuto.automations.whenChanges', { property }) : t('automate.when.anyEdited');
    case 'is':
      if (p?.type === 'checkbox') return x.value === true || x.value === 'true' ? t('dbAuto.automations.whenChecked', { property }) : t('dbAuto.automations.whenUnchecked', { property });
      if (any) return t('automate.when.emptied', { property });
      if (p && (p.type === 'select' || p.type === 'status' || p.type === 'multiSelect' || p.type === 'course')) return t('dbAuto.automations.whenBecomes', { property, option: valueText(p, x.value) });
      return t('automate.when.isSetTo', { property, value: valueText(p, x.value) });
    case 'contains':
      return t('automate.when.contains', { property, value: valueText(p, x.value) });
    case 'added':
      return any ? t('automate.when.anyAdded', { property }) : t('automate.when.added', { property, value: valueText(p, x.value) });
    case 'removed':
      return any ? t('automate.when.anyRemoved', { property }) : t('automate.when.removed', { property, value: valueText(p, x.value) });
  }
}

function recipients(to: Recipient[]): string {
  const names = to.map((r) => (r.kind === 'row' ? databases.title(r.id) || t('common.untitled') : r.kind === 'email' ? r.email : t('automate.describe.peopleIn')));
  return names.length ? fmt.list(names, 'conjunction', 'narrow') : t('automate.describe.nobody');
}

/** A "set" in words ("set Status to Done", "add Alice to Owner"). */
export function describeSet(p: Property, v: ActionValue): string {
  const property = p.name;
  switch (v.mode) {
    case 'clear':
      return p.type === 'checkbox' ? t('dbAuto.actions.describe.setUnchecked', { property }) : t('dbAuto.actions.describe.setEmpty', { property });
    case 'today':
      if (!v.days) return t('dbAuto.actions.describe.setToday', { property });
      if (v.days === 1) return t('dbAuto.actions.describe.setTomorrow', { property });
      return t('dbAuto.actions.describe.setDaysFromToday', { property, count: v.days });
    case 'now':
      return t('dbAuto.actions.describe.setNow', { property });
    case 'toggle':
      return t('dbAuto.actions.describe.setOpposite', { property });
    case 'add': {
      const amount = fmt.number(Math.abs(v.by), { maximumFractionDigits: 20 });
      return v.by < 0 ? t('dbAuto.actions.describe.setMinus', { property, amount }) : t('dbAuto.actions.describe.setPlus', { property, amount });
    }
    case 'include':
    case 'exclude': {
      const items = fmt.list(
        v.ids.map((id) => (id === '@trigger' ? t('automate.ui.triggerPage') : id.startsWith('$') ? id.slice(1) : p.type === 'tags' ? `#${id}` : p.type === 'multiSelect' ? (option(p, id)?.name ?? t('dbAuto.missingOption')) : databases.title(id) || t('common.untitled'))),
        'conjunction',
        'narrow',
      );
      return v.mode === 'include' ? t('automate.describe.include', { items, property }) : t('automate.describe.exclude', { items, property });
    }
    case 'text':
      return t('dbAuto.actions.describe.setText', { property, text: v.text });
    case 'value': {
      const x = v.value;
      if (p.type === 'checkbox') return x ? t('dbAuto.actions.describe.setChecked', { property }) : t('dbAuto.actions.describe.setUnchecked', { property });
      const missing = t('dbAuto.missingOption');
      if (p.type === 'select' || p.type === 'status') return t('dbAuto.actions.describe.setTo', { property, value: option(p, x)?.name ?? missing });
      if (p.type === 'multiSelect') return t('dbAuto.actions.describe.setTo', { property, value: fmt.list((Array.isArray(x) ? x : []).map((id) => option(p, id)?.name ?? missing), 'conjunction', 'narrow') });
      if (p.type === 'course') return t('dbAuto.actions.describe.setTo', { property, value: planner.courseById.get(String(x))?.name ?? missing });
      return t('dbAuto.actions.describe.setText', { property, text: String(x ?? '') });
    }
  }
}

/** The automation-only actions in words (buttons' own are described by ActionsEditor). */
export function describeAutoAction(dbId: string, a: DbAction): string {
  const dbName = (id: string) => store.byId.get(id)?.title || t('common.untitled');
  switch (a.type) {
    case 'set': {
      const p = databases.prop(dbId, a.prop);
      return p ? describeSet(p, a.value) : t('dbAuto.actions.describe.setProperty');
    }
    case 'add':
      return a.db === dbId ? t('dbAuto.actions.describe.addRowHere') : t('dbAuto.actions.describe.addRowTo', { database: dbName(a.db) });
    case 'edit':
      return a.target.mode === 'var' ? t('automate.describe.editVar', { name: a.target.name, database: dbName(a.db) }) : t('automate.describe.edit', { database: dbName(a.db) });
    case 'notify':
      return t('automate.describe.notify', { names: recipients(a.to) });
    case 'mail':
      return t('automate.describe.mail', { names: recipients(a.to) });
    case 'webhook':
      return t('automate.describe.webhook');
    case 'slack':
      return t('automate.describe.slack');
    case 'vars':
      return t('automate.describe.vars', { names: fmt.list(a.vars.map((v) => v.name), 'conjunction', 'narrow') });
    case 'open':
      return t('dbAuto.actions.describe.openPage');
    case 'url':
      return a.url ? t('dbAuto.actions.describe.openUrl', { url: a.url }) : t('dbAuto.actions.describe.openLink');
  }
}

/** A rule as one sentence. */
export function sentence(dbId: string, a: Automation): string {
  const trigs = triggersOf(a, (id) => databases.prop(dbId, id));
  const parts = trigs.map((x) => describeTrigger(dbId, x));
  const when = !parts.length ? t('dbAuto.automations.whenAnyProperty') : parts.reduce((before, next) => (a.config.match === 'all' ? t('automate.when.and', { before, next }) : t('automate.when.or', { before, next })));
  const acts = (a.config.actions ?? []).map((x) => describeAutoAction(dbId, x));
  const actions = acts.length ? acts.reduce((before, next) => t('dbAuto.automations.thenJoin', { before, next })) : t('dbAuto.automations.doNothing');
  return t('dbAuto.automations.sentence', { when, actions });
}
