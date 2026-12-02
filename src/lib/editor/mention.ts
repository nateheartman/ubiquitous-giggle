import { Extension, type Editor, type Range } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion from '@tiptap/suggestion';
import { clock } from '../clock.svelte';
import { formatDate } from '../dates';
import { t, type MessageKey } from '../i18n';
import { KINDS, fileKind, library } from '../library.svelte';
import { events } from '../events.svelte';
import { store } from '../store.svelte';
import { builtins } from '../builtins.svelte';
import { addTask } from '../capture';
import type { MentionKind } from './page-link';
import { rankGroups, suggestionRenderer, type MenuEntry } from './suggestion.svelte';

/** The "@" menu's sections and what each is called. */
const GROUP_LABELS = {
  pages: 'blocks.mention.groups.pages',
  events: 'blocks.mention.groups.events',
  files: 'blocks.mention.groups.files',
  create: 'blocks.mention.groups.create',
} satisfies Record<string, MessageKey>;

function insertMention(editor: Editor, range: Range | null, id: string, kind: MentionKind) {
  const content = [{ type: 'mention', attrs: { id, kind } }, { type: 'text', text: ' ' }];
  const chain = editor.chain().focus();
  if (range) chain.insertContentAt(range, content).run();
  else chain.insertContent(content).run();
}

/**
 * "@" links to anything in the workspace: pages (tasks and notes among
 * them), events and files. With no query it offers recent pages and what's
 * coming up.
 */
export const MentionSuggest = Extension.create({
  name: 'mentionSuggest',
  addProseMirrorPlugins() {
    return [
      Suggestion<MenuEntry, MenuEntry>({
        editor: this.editor,
        pluginKey: new PluginKey('mentionSuggest'),
        char: '@',
        allowSpaces: true,
        allow: ({ state, range }) => !state.doc.resolve(range.from).parent.type.spec.code,
        items: ({ query }) => {
          const q = query.trim();
          const pages: MenuEntry[] = store.all
            .filter((p) => !p.deletedAt && p.id !== store.currentId && !builtins.isArchived(p.id))
            .sort((a, b) => b.updatedAt - a.updatedAt)
            .map((p) => {
              const path = store.ancestors(p.id).map((a) => a.title || t('common.untitled'));
              return {
                id: p.id,
                title: p.title || t('common.untitled'),
                description: path.length ? path.join(' / ') : undefined,
                emoji: p.icon || undefined,
                icon: p.icon ? undefined : 'page',
                group: 'pages',
                groupLabel: t(GROUP_LABELS.pages),
                run: (editor, range) => insertMention(editor, range, p.id, 'page'),
              };
            });
          const upcoming: MenuEntry[] = events.live
            .filter((e) => (q ? true : e.endDate >= clock.today))
            .sort((a, b) => a.startDate.localeCompare(b.startDate))
            .map((e) => ({
              id: `e:${e.id}`,
              title: e.title || t('common.untitled'),
              description: e.repeat !== 'none' ? t('blocks.mention.eventRepeats', { date: formatDate(e.startDate) }) : formatDate(e.startDate),
              icon: 'calendar',
              group: 'events',
              groupLabel: t(GROUP_LABELS.events),
              run: (editor, range) => insertMention(editor, range, e.id, 'event'),
            }));
          const files: MenuEntry[] = library.live.map((f) => ({
            id: `f:${f.id}`,
            title: f.name,
            description: KINDS[fileKind(f)].label,
            icon: KINDS[fileKind(f)].icon,
            group: 'files',
            groupLabel: t(GROUP_LABELS.files),
            run: (editor, range) => insertMention(editor, range, f.id, 'file'),
          }));

          const results: MenuEntry[] = q
            ? rankGroups([[pages, 5], [upcoming, 3], [files, 3]], q)
            : [...pages.slice(0, 5), ...upcoming.slice(0, 2), ...files.slice(0, 2)];
          if (q) {
            results.push(
              {
                id: '__page__',
                title: t('blocks.mention.newPage', { query: q }),
                description: t('blocks.mention.newPageHint'),
                icon: 'page-plus',
                group: 'create',
                groupLabel: t(GROUP_LABELS.create),
                run: (editor, range) => {
                  editor.chain().focus().deleteRange(range).run();
                  void store.create(store.currentId, { open: false, title: q }).then((meta) => {
                    if (meta && !editor.isDestroyed) insertMention(editor, null, meta.id, 'page');
                  });
                },
              },
              {
                id: '__task__',
                title: t('blocks.mention.newTask', { query: q }),
                description: t('blocks.mention.newTaskHint'),
                icon: 'check-square',
                group: 'create',
                groupLabel: t(GROUP_LABELS.create),
                run: (editor, range) => {
                  editor.chain().focus().deleteRange(range).run();
                  void addTask(q).then((id) => {
                    if (id && !editor.isDestroyed) insertMention(editor, null, id, 'page');
                  });
                },
              },
            );
          }
          return results;
        },
        command: ({ editor, range, props }) => props.run(editor, range),
        render: suggestionRenderer(t('blocks.mention.nothingFound')),
      }),
    ];
  },
});
