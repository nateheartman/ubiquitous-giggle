/**
 * Works out the reminders for the next few days and hands them to the Rust
 * side, which shows them as system notifications on time (even while the
 * window is minimized). Resent whenever tasks (by their due date), events or
 * the settings change, and each morning.
 */

import { api } from './api';
import { clock } from './clock.svelte';
import { addDays, formatTime, minutes, occurrences, parseDate } from './dates';
import { builtins, idsIn, P, ROLE_IDS, type DueTask } from './builtins.svelte';
import { databases } from './databases.svelte';
import { planner } from './planner.svelte';
import { prefs, type RemindAssignments, type RemindEvents } from './prefs.svelte';
import { store } from './store.svelte';
import type { CalEvent, Reminder } from './types';
import { t } from './i18n';

/** How far ahead reminders are scheduled (the list is rebuilt daily). */
const DAYS_AHEAD = 3;

/** Local time of a date and "HH:MM", in ms since the epoch. */
function at(date: string, time: string): number {
  const d = parseDate(date);
  const m = minutes(time);
  d.setHours(Math.floor(m / 60), m % 60, 0, 0);
  return d.getTime();
}

/** An open task with a due date, and the name of its project (if any) for the notification. */
export interface ReminderTask extends DueTask {
  project?: string;
}

/** The reminders still to come for open tasks (by `opts.assignments`) and timed events. */
export function computeReminders(
  tasks: ReminderTask[],
  events: CalEvent[],
  opts: { assignments: RemindAssignments; events: RemindEvents; today: string; now: number },
): Reminder[] {
  const { today, now } = opts;
  const last = addDays(today, DAYS_AHEAD);
  const out: Reminder[] = [];
  const add = (r: Reminder) => {
    if (r.at > now) out.push(r);
  };

  for (const a of tasks) {
    if (a.date < today || a.date > last) continue;
    const title = a.title || t('common.untitled');
    const time = a.time ? formatTime(a.time) : null;
    if (opts.assignments === 'evening') {
      const day = addDays(a.date, -1);
      add({
        key: `a:${a.id}:evening:${a.date}`,
        at: at(day, '18:00'),
        title,
        body: [time ? t('planner.reminders.dueTomorrowAt', { time }) : t('planner.reminders.dueTomorrow'), a.project].filter(Boolean).join(' · '),
      });
    } else if (opts.assignments === 'morning') {
      add({
        key: `a:${a.id}:morning:${a.date}`,
        at: at(a.date, '09:00'),
        title,
        body: [time ? t('planner.reminders.dueTodayAt', { time }) : t('planner.reminders.dueToday'), a.project].filter(Boolean).join(' · '),
      });
    }
    // A due time gets a last call an hour before, whatever the setting.
    if (opts.assignments !== 'off' && a.time) {
      add({
        key: `a:${a.id}:hour:${a.date}T${a.time}`,
        at: at(a.date, a.time) - 60 * 60_000,
        title,
        body: [t('planner.reminders.dueInAnHour', { time: formatTime(a.time) }), a.project].filter(Boolean).join(' · '),
      });
    }
  }

  const lead = opts.events;
  if (lead > 0) {
    for (const e of events) {
      if (e.deletedAt || !e.startTime) continue;
      for (const occ of occurrences(e, today, last)) {
        if (occ.start < today) continue;
        add({
          key: `e:${occ.key}:${e.startTime}:${lead}`,
          at: at(occ.start, e.startTime) - lead * 60_000,
          title: e.title || t('planner.reminders.untitledEvent'),
          body: [t('planner.reminders.startsIn', { count: lead, time: formatTime(e.startTime) }), e.location].filter(Boolean).join(' · '),
        });
      }
    }
  }
  return out.sort((x, y) => x.at - y.at);
}

let timer: ReturnType<typeof setTimeout> | undefined;

/** The open tasks with a due date, each with its first live project's name. */
function reminderTasks(): ReminderTask[] {
  return builtins.dueTasks().map((d) => {
    const row = databases.rows[d.id];
    const project = idsIn(row?.cells[P.tasks.project])
      .map((id) => store.byId.get(id))
      .find((p) => !!p && !p.deletedAt);
    return { ...d, project: project ? project.title || t('common.untitled') : undefined };
  });
}

$effect.root(() => {
  $effect(() => {
    // Tasks, and the Projects they link to (which decide whether a task is archived), are read first.
    if (!planner.loaded || !databases.ready(ROLE_IDS.tasks)) return;
    const list = computeReminders(reminderTasks(), planner.events, {
      assignments: prefs.remindAssignments,
      events: prefs.remindEvents,
      today: clock.today,
      now: Date.now(),
    });
    clearTimeout(timer);
    timer = setTimeout(() => void api.setReminders(list).catch(() => {}), 500);
  });
});
