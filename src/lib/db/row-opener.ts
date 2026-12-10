/**
 * How a database view opens its rows. A plain click follows the view's
 * "Open pages in" setting (the side peek unless it says Full page); Shift
 * or Cmd/Ctrl opens a background tab and Alt opens split view, as in the
 * sidebar. DatabaseView provides one per view; outside one, a row just
 * opens as the page.
 */
import { getContext, setContext } from 'svelte';
import { peek } from '../peek.svelte';
import { rowAction, rowOrder } from '../peek-rules';
import { split } from '../split.svelte';
import { store } from '../store.svelte';
import { tabs } from '../tabs.svelte';
import type { DbRow, DbView } from '../types';
import type { Group } from './query';

export interface RowOpener {
  /**
   * Opens row `id` the way this view and the event's modifiers say. `alone`:
   * it isn't one of this view's rows (a relation), so the peek has nothing to step to.
   */
  open(id: string, e?: MouseEvent | KeyboardEvent, opts?: { alone?: boolean }): void;
  /** Where a plain click opens a row in this view. */
  openIn(): 'peek' | 'page';
}

const KEY = Symbol('row-opener');

const FALLBACK: RowOpener = {
  open: (id) => store.open(id),
  openIn: () => 'page',
};


export function provideRowOpener(get: { view: () => DbView | undefined; result: () => { rows: DbRow[]; groups: Group[] | null } }): RowOpener {
  const opener: RowOpener = {
    openIn: () => (get.view()?.config.openIn === 'page' ? 'page' : 'peek'),
    open(id, e, opts) {
      const view = get.view();
      const mods = { shift: !!e?.shiftKey, mod: !!(e?.metaKey || e?.ctrlKey), alt: !!e?.altKey };
      const action = rowAction(mods, view?.config.openIn);
      // Elsewhere: a peek left open would cover split view or outlive its row.
      if (action === 'tab' || action === 'split') peek.close();
      if (action === 'tab') tabs.openPage(id, { focus: false });
      else if (action === 'split') split.show(id);
      // An Area opens its own screen, which a peek can't show.
      else if (action === 'page' || store.opensAsArea(id)) store.open(id);
      else peek.show(id, opts?.alone ? () => [id] : () => rowOrder(get.result(), get.view()?.config.collapsed));
    },
  };
  setContext(KEY, opener);
  return opener;
}

export function useRowOpener(): RowOpener {
  return getContext<RowOpener | undefined>(KEY) ?? FALLBACK;
}
