/** Home: the built-in screen, or a page chosen in Settings to open instead. */

import { builtins } from './builtins.svelte';
import { prefs } from './prefs.svelte';
import { store } from './store.svelte';

/** The page set as Home while it's there to open (not in the trash or archived), else null. */
export function homePage(): string | null {
  const id = prefs.homePage;
  const page = id ? store.byId.get(id) : undefined;
  return page && !page.deletedAt && !builtins.isArchived(page.id) ? page.id : null;
}

/** Opens Home: the page set as Home, or the built-in one when there's none. */
export function goHome() {
  const id = homePage();
  if (id) store.open(id);
  else store.go('home');
}
