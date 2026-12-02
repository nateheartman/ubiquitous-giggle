/** Calendar events and their sessions' notes pages, and every action on them. */

import { api } from './api';
import { Autosave } from './autosave';
import { colorVar } from './colors';
import { addDays, diffDays, formatDate } from './dates';
import { store } from './store.svelte';
import { ui } from './ui.svelte';
import type { CalEvent, EventPatch, OccurrencePage } from './types';
import { lineIcon } from './page-icon';
import { parts, t } from './i18n';

class Events {
  all = $state<CalEvent[]>([]);
  /** Notes pages for single sessions of events. */
  sessionPages = $state<OccurrencePage[]>([]);
  loaded = $state(false);

  byId = $derived(new Map(this.all.map((e) => [e.id, e])));
  /** Events that aren't in the Trash. */
  live = $derived(this.all.filter((e) => !e.deletedAt));

  #saver = new Autosave<EventPatch, CalEvent>(
    (id, patch) => api.updateEvent(id, patch),
    (id, saved) => {
      const e = this.byId.get(id);
      if (!e || this.#saver.has(id)) return;
      // The backend normalizes ranges (end never before start), so take its word.
      Object.assign(e, saved);
    },
    (id, e) => this.byId.has(id) && ui.error(e),
  );

  async load() {
    const [all, sessionPages] = await Promise.all([api.listEvents(), api.listOccurrencePages()]);
    this.all = all;
    this.sessionPages = sessionPages;
    this.loaded = true;
  }

  flush() {
    return this.#saver.flush();
  }

  /** An event's own colour (the accent when it has none). */
  eventColor(e: CalEvent): string {
    return e.color ? colorVar(e.color) : 'var(--accent)';
  }

  newEvent(draft: EventPatch = {}) {
    ui.eventSheet = { id: null, draft };
  }

  /** Opens an event; `date` picks one session of a repeating event. */
  openEvent(id: string, date?: string) {
    if (this.byId.get(id)?.deletedAt) return;
    ui.eventSheet = { id, draft: {}, date };
  }

  /**
   * The notes page of one session, if it has one (and it isn't trashed). A
   * one-off event has a single session, whose notes are its notes page.
   */
  sessionPage(eventId: string, date: string): string | null {
    const e = this.byId.get(eventId);
    const id = e && e.repeat === 'none' ? e.pageId : this.sessionPages.find((s) => s.eventId === eventId && s.date === date)?.pageId;
    const page = id ? store.byId.get(id) : undefined;
    return page && !page.deletedAt ? page.id : null;
  }

  /** Opens the notes for one session ("Team sync — Oct 14"), creating the page the first time. */
  async takeNotes(eventId: string, date: string) {
    const e = this.byId.get(eventId);
    if (!e) return;
    let pageId = this.sessionPage(eventId, date);
    if (!pageId) {
      const day = formatDate(date, { month: 'short', day: 'numeric' });
      const meta = await store.create(null, {
        open: false,
        title: e.title ? t('planner.sessionNotes.title', { title: e.title, date: day }) : t('planner.sessionNotes.untitled', { date: day }),
        icon: lineIcon('notebook-pen', e.color),
        index: 0,
      });
      if (!meta) return;
      const when = formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' });
      const doc = {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'mention', attrs: { id: eventId, kind: 'event', date } }, { type: 'text', text: ' ' }] },
          { type: 'paragraph' },
        ],
      };
      store.update(meta.id, { content: JSON.stringify(doc), text: `${e.title} ${when}` }, { immediate: true });
      if (e.repeat === 'none') this.updateEvent(eventId, { pageId: meta.id }, { immediate: true });
      else {
        try {
          await api.setOccurrencePage(eventId, date, meta.id);
          this.sessionPages = [...this.sessionPages.filter((s) => !(s.eventId === eventId && s.date === date)), { eventId, date, pageId: meta.id }];
        } catch (err) {
          ui.error(err);
        }
      }
      pageId = meta.id;
    }
    ui.eventSheet = null;
    store.open(pageId);
  }

  /** Skips one date of a repeating event, with Undo. */
  skipDate(eventId: string, date: string) {
    const e = this.byId.get(eventId);
    if (!e) return;
    const before = [...e.exdates];
    this.updateEvent(eventId, { exdates: [...before, date] }, { immediate: true });
    if (ui.eventSheet?.id === eventId) ui.eventSheet = null;
    const day = formatDate(date);
    ui.toast(e.title ? t('planner.toast.sessionRemoved', { title: e.title, date: day }) : t('planner.toast.untitledSessionRemoved', { date: day }), {
      label: t('common.actions.undo'),
      run: () => this.updateEvent(eventId, { exdates: before }, { immediate: true }),
    });
  }

  /**
   * Splits one session off a repeating event: the series skips that date and
   * a standalone copy (with `patch` applied) takes its place. Returns the copy.
   */
  async detach(eventId: string, date: string, patch: EventPatch): Promise<CalEvent | null> {
    const e = this.byId.get(eventId);
    if (!e) return null;
    const span = diffDays(e.startDate, e.endDate);
    // The session's notes follow it (a one-off event keeps them as its page).
    const notes = this.sessionPage(eventId, date);
    const copy = await this.addEvent({
      title: e.title,
      startDate: date,
      endDate: addDays(date, span),
      startTime: e.startTime,
      endTime: e.endTime,
      color: e.color,
      location: e.location,
      notes: e.notes,
      repeat: 'none',
      pageId: notes,
      ...patch,
    });
    if (!copy) return null;
    this.updateEvent(eventId, { exdates: [...e.exdates, date] }, { immediate: true });
    if (e.tags.length) copy.tags = await api.setItemTags('events', copy.id, e.tags).catch(() => []);
    return copy;
  }

  /** Moves one session of a repeating event (drag and drop), with Undo. */
  async moveSession(eventId: string, date: string, patch: EventPatch) {
    const copy = await this.detach(eventId, date, patch);
    if (!copy) return;
    ui.toast(t('planner.toast.sessionMoved', { title: copy.title || t('common.untitled'), date: formatDate(date) }), {
      label: t('common.actions.undo'),
      run: () => void this.reattach(copy.id, eventId, date),
    });
  }

  /** Undoes `detach`: drops the standalone copy and restores the session. */
  async reattach(copyId: string, eventId: string, date: string) {
    const e = this.byId.get(eventId);
    if (!e) return;
    try {
      await this.#saver.flush();
      await api.deleteItem('events', copyId);
      this.all = this.all.filter((x) => x.id !== copyId);
      if (ui.eventSheet?.id === copyId) ui.eventSheet = null;
      this.updateEvent(eventId, { exdates: e.exdates.filter((d) => d !== date) }, { immediate: true });
    } catch (err) {
      ui.error(err);
    }
  }

  async addEvent(input: EventPatch): Promise<CalEvent | null> {
    try {
      const ev = await api.createEvent(input);
      this.all.push(ev);
      return ev;
    } catch (e) {
      ui.error(e);
      return null;
    }
  }

  updateEvent(id: string, patch: EventPatch, { immediate = false } = {}) {
    const ev = this.byId.get(id);
    if (!ev) return;
    Object.assign(ev, patch);
    this.#saver.queue(id, patch, immediate);
  }

  // ---------------------------------------------------------------- trash

  async trash(id: string) {
    const item = this.byId.get(id);
    if (!item) return;
    try {
      await this.flush();
      item.deletedAt = await api.trashItem('events', id);
      if (ui.eventSheet?.id === id) ui.eventSheet = null;
      ui.toast(t('planner.toast.movedToTrash', { title: item.title || t('common.untitled') }), {
        label: t('common.actions.undo'),
        run: () => void this.restore(id),
      });
    } catch (e) {
      ui.error(e);
    }
  }

  async restore(id: string) {
    try {
      await api.restoreItem('events', id);
      const item = this.byId.get(id);
      if (item) item.deletedAt = null;
    } catch (e) {
      ui.error(e);
    }
  }

  /** Permanently deletes (from the Trash; the caller confirms). */
  async deleteForever(id: string) {
    try {
      await api.deleteItem('events', id);
      this.all = this.all.filter((e) => e.id !== id);
    } catch (e) {
      ui.error(e);
    }
  }

  // ----------------------------------------------------------- notes pages

  /** Creates a page for longer notes, starting with a link back to the event, and links it. Returns the new page id. */
  async createNotesPage(id: string): Promise<string | null> {
    const item = this.byId.get(id);
    if (!item) return null;
    const meta = await store.create(null, { open: false, title: item.title || t('common.untitled'), icon: lineIcon('calendar-days', item.color) });
    if (!meta) return null;
    // "Notes from <mention/>": the link goes where the language puts it.
    const intro = parts('planner.notesPage.fromEvent').flatMap((p): { type: string; attrs?: object; text?: string }[] =>
      p.tag === 'mention' ? [{ type: 'mention', attrs: { id, kind: 'event' } }] : p.text ? [{ type: 'text', text: p.text }] : [],
    );
    const doc = { type: 'doc', content: [{ type: 'paragraph', content: intro }, { type: 'paragraph' }] };
    store.update(meta.id, { content: JSON.stringify(doc), text: t('planner.notesPage.searchText', { title: item.title }) }, { immediate: true });
    this.updateEvent(id, { pageId: meta.id }, { immediate: true });
    return meta.id;
  }
}

export const events = new Events();
