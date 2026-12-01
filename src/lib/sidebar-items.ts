/** The sidebar items that can be turned off, and hiding them. */

import { t, type MessageKey } from './i18n';
import { CLOUD_FEATURES } from './features';
import { prefs } from './prefs.svelte';
import { ui } from './ui.svelte';

/** An item's id, as prefs.sidebarHidden keeps it. */
export type SidebarItem = 'home' | 'tasks' | 'calendar' | 'files' | 'cards' | 'friends' | 'galaxy' | 'favorites' | 'projects' | 'areas' | 'resources' | 'archives' | 'tags';

/** Friends is one of Thought Desk's online features (features.ts). */
export const SIDEBAR_ITEMS: { key: SidebarItem; label: string }[] = [
  { key: 'home', label: t('common.views.home') },
  { key: 'tasks', label: t('shell.sidebar.tasks') },
  { key: 'calendar', label: t('common.views.calendar') },
  { key: 'files', label: t('common.views.files') },
  { key: 'cards', label: t('common.views.flashcards') },
  { key: 'friends', label: t('common.views.friends') },
  { key: 'galaxy', label: t('common.views.galaxy') },
  { key: 'favorites', label: t('shell.sidebar.sections.favorites') },
  { key: 'projects', label: t('shell.sidebar.sections.projects') },
  { key: 'areas', label: t('shell.sidebar.sections.areas') },
  { key: 'resources', label: t('shell.sidebar.sections.resources') },
  { key: 'archives', label: t('common.views.archives') },
  { key: 'tags', label: t('common.tags') },
].filter((item) => CLOUD_FEATURES || item.key !== 'friends') as { key: SidebarItem; label: string }[];

/** What the toast says once an item is hidden: a sentence for each, since another language may word it around the name. */
const HIDDEN = {
  home: 'shell.sidebar.hidden.home',
  tasks: 'shell.sidebar.hidden.tasks',
  calendar: 'shell.sidebar.hidden.calendar',
  files: 'shell.sidebar.hidden.files',
  cards: 'shell.sidebar.hidden.flashcards',
  friends: 'shell.sidebar.hidden.friends',
  galaxy: 'shell.sidebar.hidden.galaxy',
  favorites: 'shell.sidebar.hidden.favorites',
  projects: 'shell.sidebar.hidden.projects',
  areas: 'shell.sidebar.hidden.areas',
  resources: 'shell.sidebar.hidden.resources',
  archives: 'shell.sidebar.hidden.archives',
  tags: 'shell.sidebar.hidden.tags',
} as const satisfies Record<SidebarItem, MessageKey>;

export function shownInSidebar(key: string): boolean {
  return !prefs.sidebarHidden[key];
}

export function setShownInSidebar(key: string, shown: boolean) {
  prefs.sidebarHidden[key] = !shown;
}

/** Hides an item, saying so with a way to undo it. */
export function hideFromSidebar(key: SidebarItem) {
  setShownInSidebar(key, false);
  ui.toast(t(HIDDEN[key]), { label: t('common.actions.undo'), run: () => setShownInSidebar(key, true) });
}

/** Right-click on a sidebar item: hide it, or open the list of them all. */
export function sidebarItemMenu(e: MouseEvent, key: SidebarItem) {
  e.preventDefault();
  e.stopPropagation();
  ui.openMenu({
    x: e.clientX,
    y: e.clientY,
    items: [
      {
        label: t('shell.sidebar.hideItem'),
        icon: 'eye-off',
        action: () => hideFromSidebar(key),
      },
      {
        label: t('shell.sidebar.customize'),
        icon: 'sliders',
        action: () => {
          ui.settingsSection = 'sidebar';
          ui.settingsOpen = true;
        },
      },
    ],
  });
}
