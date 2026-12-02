/**
 * Quick Capture: a to-do becomes a row of the built-in Tasks (in no project
 * or Area, so it shows in Tasks › Unsorted), a note a row of Notes (in
 * Notes › Inbox until it's tagged or filed), an event a calendar event.
 */

import { P, ROLE_IDS } from './builtins.svelte';
import { calendar } from './calendar.svelte';
import { databases } from './databases.svelte';
import { todayISO } from './dates';
import { events } from './events.svelte';
import { store } from './store.svelte';
import { ui } from './ui.svelte';
import { t } from './i18n';
import type { CellValue } from './types';

export type CaptureKind = 'todo' | 'note' | 'event';

interface JNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: JNode[];
  text?: string;
}

/** Plain text of a document, one line per block (for search). */
function plainText(node: JNode): string {
  if (node.type === 'text') return node.text ?? '';
  const parts = (node.content ?? []).map(plainText);
  return node.type === 'doc' ? parts.join('\n') : parts.join('');
}

const paragraph = (text: string): JNode => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] });

/** Adds a row to Tasks, due on `date` (and `time`) when given. Returns its id. */
export async function addTask(text: string, date?: string, time?: string): Promise<string | null> {
  await databases.ensure([ROLE_IDS.tasks]);
  const cells: Record<string, CellValue> = date ? { [P.tasks.due]: { start: time ? `${date}T${time}` : date } } : {};
  const row = await databases.addRow(ROLE_IDS.tasks, { title: text.slice(0, 500), cells });
  return row?.id ?? null;
}

/** Adds a note: the first line is its title, the rest its page. */
async function addNote(text: string): Promise<string | null> {
  await databases.ensure([ROLE_IDS.notes]);
  const [first, ...rest] = text.split('\n');
  const row = await databases.addRow(ROLE_IDS.notes, { title: first.trim().slice(0, 120) || t('common.untitled') });
  if (!row) return null;
  const body = rest.join('\n').trim();
  if (body) {
    const doc: JNode = { type: 'doc', content: body.split('\n').map((l) => paragraph(l.trim())) };
    store.update(row.id, { content: JSON.stringify(doc), text: plainText(doc) }, { immediate: true });
  }
  return row.id;
}

/** Saves a capture and says where it went, with a way to open it. */
export async function capture(kind: CaptureKind, text: string, opts: { date?: string; time?: string } = {}): Promise<boolean> {
  const value = text.trim();
  if (!value) return false;
  try {
    if (kind === 'todo') {
      const id = await addTask(value, opts.date || undefined, opts.date ? opts.time || undefined : undefined);
      if (id) ui.toast(t('planner.capture.addedToTasks'), { label: t('common.actions.open'), run: () => store.open(id) });
      return !!id;
    }
    if (kind === 'note') {
      const id = await addNote(value);
      if (id) ui.toast(t('planner.capture.noteSaved'), { label: t('common.actions.open'), run: () => store.open(id) });
      return !!id;
    }
    const date = opts.date || todayISO();
    const ev = await events.addEvent({ title: value, startDate: date, endDate: date, startTime: opts.time || null, endTime: opts.time || null });
    if (ev) {
      ui.toast(t('planner.capture.eventAdded'), {
        label: t('common.actions.show'),
        run: () => {
          calendar.show(ev.startDate);
          events.openEvent(ev.id);
        },
      });
    }
    return !!ev;
  } catch (e) {
    ui.error(e);
    return false;
  }
}
