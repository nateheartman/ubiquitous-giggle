/**
 * Importing an .ics file: pick it, preview it, then add or update items.
 * Entries come in as calendar events or as rows of the built-in Tasks (due
 * on their date, with the entry's UID kept in the hidden "extId" property).
 *
 * Importing a file again matches entries by that UID and updates what came
 * from the file (an event's details; a task's title and due date) without
 * making copies. What you changed on a task yourself (its status, project,
 * priority, notes) stays as it is.
 */

import { databases } from './databases.svelte';
import { P, ROLE_IDS } from './builtins.svelte';
import { firstInStage } from './builtin-rules';
import { options } from './db/schema';
import { t } from './i18n';
import { parseIcs, type IcsItem } from './ics';
import { pickFiles } from './library.svelte';
import { planner } from './planner.svelte';
import { store } from './store.svelte';
import { ui } from './ui.svelte';
import type { CellValue, DbRow } from './types';

/** The hidden Tasks property holding where a task came from (an .ics UID). */
const EXT_ID = 'extId';

export interface ImportRow extends IcsItem {
  include: boolean;
}

/** Opens the file picker, then the import preview. */
export async function importCalendar() {
  const [file] = await pickFiles({ multiple: false, accept: '.ics,text/calendar' });
  if (!file) return;
  let items: IcsItem[];
  try {
    // Some feeds repeat an entry; the first one wins.
    const seen = new Set<string>();
    items = parseIcs(await file.text()).filter((i) => !seen.has(i.uid) && !!seen.add(i.uid));
  } catch {
    ui.error(t('sheets.import.unreadable', { name: file.name }));
    return;
  }
  if (items.length === 0) {
    ui.error(t('sheets.import.noEvents', { name: file.name }));
    return;
  }
  // Tasks imported before are found by their UID: their rows are read first.
  await databases.ensure([ROLE_IDS.tasks]);
  ui.settingsOpen = false;
  ui.importSheet = { name: file.name, items };
}

/** The live task imported from `uid` before, if any. */
function previousTask(uid: string): DbRow | undefined {
  return databases.rowsOf(ROLE_IDS.tasks).find((r) => r.cells[EXT_ID] === uid && !store.byId.get(r.id)?.deletedAt);
}

/** The live item an entry was imported as before (as what it's set to import as now), if any. */
export function previous(row: IcsItem) {
  if (row.kind === 'task') return previousTask(row.uid);
  return planner.liveEvents.find((e) => e.sourceUid === row.uid);
}

/** A task's due date from an entry: its day, and its time if it has one. */
const dueOf = (r: IcsItem): CellValue => ({ start: r.startTime ? `${r.startDate}T${r.startTime}` : r.startDate });

/** Adds (or updates, when imported before) the chosen rows. */
export async function runImport(rows: ImportRow[]): Promise<{ added: number; updated: number }> {
  const chosen = rows.filter((r) => r.include);
  let added = 0;
  let updated = 0;
  const newTasks: { title: string; cells: Record<string, CellValue> }[] = [];
  // New tasks start "to do", as one added by hand does.
  const status = databases.prop(ROLE_IDS.tasks, P.tasks.status);
  const todo = status?.type === 'status' ? firstInStage(options(status), 'todo') : undefined;
  for (const r of chosen) {
    if (r.kind === 'task') {
      const old = previousTask(r.uid);
      if (old) {
        const title = databases.props(ROLE_IDS.tasks).find((p) => p.type === 'title');
        const due = databases.prop(ROLE_IDS.tasks, P.tasks.due);
        databases.set(
          [
            ...(title ? [{ row: old, prop: title, value: r.title }] : []),
            ...(due ? [{ row: old, prop: due, value: dueOf(r) }] : []),
          ],
          { undo: false },
        );
        updated++;
      } else newTasks.push({ title: r.title, cells: { [P.tasks.due]: dueOf(r), [EXT_ID]: r.uid, ...(todo ? { [P.tasks.status]: todo.id } : {}) } });
      continue;
    }
    const patch = {
      title: r.title,
      startDate: r.startDate,
      startTime: r.startTime,
      endDate: r.endDate,
      endTime: r.endTime,
      location: r.location,
      notes: r.notes,
      repeat: r.repeat,
      repeatUntil: r.repeatUntil,
      exdates: r.exdates,
    };
    const old = planner.liveEvents.find((e) => e.sourceUid === r.uid);
    if (old) {
      planner.updateEvent(old.id, patch, { immediate: true });
      updated++;
    } else if (await planner.addEvent({ ...patch, sourceUid: r.uid })) added++;
  }
  if (newTasks.length) added += (await databases.addRows(ROLE_IDS.tasks, newTasks)).length;
  await databases.flush();
  return { added, updated };
}
