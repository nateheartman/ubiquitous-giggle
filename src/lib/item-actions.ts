/** Context menus for events, shared by every view that shows them. */

import { calendar } from './calendar.svelte';
import { events } from './events.svelte';
import { store } from './store.svelte';
import { ui, type MenuItem } from './ui.svelte';
import { t } from './i18n';

/** Opens an event's notes page, creating it first if needed. */
export async function openNotesPage(id: string) {
  const item = events.byId.get(id);
  if (!item) return;
  const linked = item.pageId ? store.byId.get(item.pageId) : undefined;
  const pageId = linked && !linked.deletedAt ? linked.id : await events.createNotesPage(id);
  if (!pageId) return;
  ui.eventSheet = null;
  store.open(pageId);
}

export function eventMenuItems(id: string, date?: string): MenuItem[] {
  const e = events.byId.get(id);
  if (!e) return [];
  const repeats = e.repeat !== 'none';
  const items: MenuItem[] = [{ label: t('common.actions.open'), icon: 'calendar', action: () => events.openEvent(id, date) }];
  if (date || !repeats) {
    // Notes for this session (a one-off event has just the one).
    const session = date ?? e.startDate;
    const has = !!events.sessionPage(id, session);
    items.push({ label: has ? t('pages.event.openNotes') : t('pages.event.takeNotes'), icon: 'note', action: () => void events.takeNotes(id, session) });
  } else {
    const hasPage = !!(e.pageId && store.byId.get(e.pageId) && !store.byId.get(e.pageId)!.deletedAt);
    items.push({ label: hasPage ? t('pages.item.openNotesPage') : t('pages.item.createNotesPage'), icon: 'note', action: () => void openNotesPage(id) });
  }
  items.push({
    label: t('pages.item.showInCalendar'),
    icon: 'calendar',
    disabled: store.view === 'calendar',
    action: () => calendar.show(date ?? e.startDate),
  });
  items.push({ separator: true });
  if (repeats && date) {
    items.push({ label: t('pages.event.skipDate'), icon: 'x', action: () => events.skipDate(id, date) });
  }
  items.push({
    label: repeats ? t('pages.event.deleteSeries') : t('common.actions.moveToTrash'),
    icon: 'trash',
    danger: true,
    action: () => void events.trash(id),
  });
  return items;
}
