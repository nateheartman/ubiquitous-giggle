/**
 * The side peek: a database row's page in a panel over the right of the
 * page area, so the database stays put underneath. It's only for now: it
 * closes when the main side goes somewhere else, another tab is shown, or
 * the page goes away, and nothing but its width is remembered.
 */

import { clampPeekWidth, stepIn } from './peek-rules';
import { prefs } from './prefs.svelte';
import { split } from './split.svelte';
import { store, type Entry } from './store.svelte';
import { tabs } from './tabs.svelte';

const samePlace = (a: Entry, b: Entry) => a.view === b.view && a.id === b.id;

class Peek {
  #id = $state<string | null>(null);
  /** The rows in the order the view that opened the peek shows them. */
  order = $state<string[]>([]);
  /**
   * Close without sliding out: the main side is taking over (the page itself,
   * or somewhere new), and while a panel slides out its contents stay as
   * they were, which would leave the page open in two editors for a moment.
   */
  quiet = $state(false);
  /** What had the keyboard before the peek opened, to give it back. */
  returnFocus: HTMLElement | null = null;
  /** Where the main side and the tabs were when the peek opened. */
  #from: { place: Entry; tab: string } | null = null;

  /** The page peeked at, if it still exists. */
  get pageId(): string | null {
    const id = this.#id;
    const page = id ? store.byId.get(id) : undefined;
    return page && !page.deletedAt ? page.id : null;
  }

  /** Whether the page is already open on the main side or in split view (no second editor). */
  get duplicate() {
    const id = this.pageId;
    if (!id) return false;
    return (store.view === 'page' && store.currentId === id) || (split.open && split.pageId === id);
  }

  get hasPrev() {
    return !!this.pageId && stepIn(this.order, this.pageId, -1) !== null;
  }
  get hasNext() {
    return !!this.pageId && stepIn(this.order, this.pageId, 1) !== null;
  }

  width(areaWidth: number) {
    return clampPeekWidth(prefs.peekWidth, areaWidth);
  }

  show(id: string, order: string[]) {
    if (!this.#id) {
      const active = document.activeElement;
      this.returnFocus = active instanceof HTMLElement ? active : null;
      this.#from = { place: store.place, tab: tabs.activeId };
    }
    this.quiet = false;
    this.order = order;
    this.#id = id;
  }

  close() {
    if (!this.#id) return;
    this.#id = null;
    this.#from = null;
    const back = this.returnFocus;
    this.returnFocus = null;
    if (back?.isConnected) back.focus();
  }

  prev() {
    this.#step(-1);
  }
  next() {
    this.#step(1);
  }

  #step(dir: -1 | 1) {
    const id = this.pageId;
    const to = id ? stepIn(this.order, id, dir) : null;
    if (to) this.#id = to;
  }

  /** Opens the peeked page as the main page. */
  expand() {
    const id = this.pageId;
    this.returnFocus = null;
    this.quiet = true;
    this.close();
    if (id) store.open(id);
  }

  /** Closes the peek when where it opened from is gone (see the effect below). */
  check() {
    if (!this.#id) return;
    const from = this.#from;
    if (!this.pageId || (from && (!samePlace(from.place, store.place) || from.tab !== tabs.activeId))) {
      this.returnFocus = null;
      this.quiet = true;
      this.close();
    }
  }
}

export const peek = new Peek();

$effect.root(() => {
  $effect(() => {
    void store.place;
    void tabs.activeId;
    void peek.pageId;
    peek.check();
  });
});
