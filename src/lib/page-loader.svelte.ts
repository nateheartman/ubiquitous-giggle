/**
 * Loads a page with its body for a pane beside the main one (split view,
 * the side peek): again whenever the page shown changes, or its shared room
 * does. A database, a canvas (it loads its own) or nothing loads nothing. Call it while a component is
 * being set up; callers reset their own scroll.
 */

import { api } from './api';
import { store } from './store.svelte';
import { ui } from './ui.svelte';
import type { Page } from './types';

export function createPageLoader(getId: () => string | undefined, getKind: () => string | undefined, getRoom: () => string | null): { readonly page: Page | null } {
  let page = $state<Page | null>(null);

  $effect(() => {
    const id = getId();
    void getRoom();
    if (!id || getKind() === 'database' || getKind() === 'canvas') {
      page = null;
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        await store.flush();
        const full = await api.getPage(id);
        if (cancelled) return;
        page = full;
      } catch (e) {
        if (!cancelled) ui.error(e);
      }
    })();
    return () => {
      cancelled = true;
    };
  });

  return {
    get page() {
      return page;
    },
  };
}
