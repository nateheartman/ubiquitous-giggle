<script lang="ts">
  /**
   * Archives: one table of everything archived. Each item that was archived
   * on its own is a row; what went with it (the pages under it, a database's
   * rows, a project's tasks and notes) is listed under it, folded away until
   * opened. Restoring an item brings all of that back where it was.
   */
  import PageIcon from '../components/PageIcon.svelte';
  import Icon from '../components/Icon.svelte';
  import EmptyState from '../ui/EmptyState.svelte';
  import SearchField from '../ui/SearchField.svelte';
  import FilterPanel from '../db/FilterPanel.svelte';
  import Popover from '../db/Popover.svelte';
  import { archiveProps, filterArchived, type ArchiveFacts } from '../archive-filter';
  import { builtins, ROLE_IDS } from '../builtins.svelte';
  import { clock } from '../clock.svelte';
  import { toISODate } from '../dates';
  import { databases } from '../databases.svelte';
  import { rulesOf } from '../db/filter-tree';
  import { store } from '../store.svelte';
  import { t } from '../i18n';
  import { fmt } from '../i18n/format';
  import type { DbView, FilterGroup, PageMeta } from '../types';

  // A task or note is archived with its project: their rows (and the projects) must be read first.
  $effect(() => {
    void databases.ensure([ROLE_IDS.areas, ROLE_IDS.projects, ROLE_IDS.tasks, ROLE_IDS.notes]);
  });

  type Kind = 'project' | 'area' | 'task' | 'note' | 'database' | 'page';
  type Chip = 'all' | 'projects' | 'areas' | 'resources';
  const CHIPS: { value: Chip; label: string }[] = [
    { value: 'all', label: t('pages.archives.all') },
    { value: 'projects', label: t('pages.archives.projects') },
    { value: 'areas', label: t('pages.archives.areas') },
    { value: 'resources', label: t('pages.archives.resources') },
  ];
  const TYPES: Record<Kind, string> = {
    project: t('pages.archives.types.project'),
    area: t('pages.archives.types.area'),
    task: t('pages.archives.types.task'),
    note: t('pages.archives.types.note'),
    database: t('pages.archives.types.database'),
    page: t('pages.archives.types.page'),
  };
  /** How many of what went with an item are listed when it's opened. */
  const SHOWN = 200;

  let chip = $state<Chip>('all');
  let query = $state('');
  /** The filter on the columns, with the chips and the search (kept while the app is open, not saved). */
  let filter = $state<FilterGroup>({ id: 'root', match: 'and', items: [] });
  let filterAnchor = $state<Element | null>(null);
  let open = $state<Record<string, boolean>>({});
  /** The column the items are sorted by (what went with each stays under it). */
  type SortBy = 'name' | 'type' | 'area' | 'archivedOn';
  let sort = $state<{ by: SortBy; desc: boolean }>({ by: 'archivedOn', desc: true });
  const collator = fmt.collator({ numeric: true, sensitivity: 'base' });

  function kindOf(p: PageMeta): Kind {
    if (p.kind === 'database') return 'database';
    const role = builtins.roleOf(databases.dbOf(p.id));
    return role === 'projects' ? 'project' : role === 'areas' ? 'area' : role === 'tasks' ? 'task' : role === 'notes' ? 'note' : 'page';
  }

  function fits(k: Kind, c: Chip): boolean {
    return c === 'all' || (c === 'projects' ? k === 'project' : c === 'areas' ? k === 'area' : k !== 'project' && k !== 'area');
  }

  /** Everything archived, by the item it was archived with (itself, for those archived on their own). */
  const archived = $derived.by(() => {
    const roots: PageMeta[] = [];
    const under = new Map<string, PageMeta[]>();
    for (const p of store.all) {
      if (p.deletedAt || databases.isTemplate(p.id) || !builtins.isArchived(p.id)) continue;
      const root = builtins.archiveRoot(p.id);
      if (!root) continue;
      if (root === p.id) roots.push(p);
      else {
        let list = under.get(root);
        if (!list) under.set(root, (list = []));
        list.push(p);
      }
    }
    roots.sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0));
    for (const list of under.values()) list.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    return { roots, under };
  });

  /** The columns as properties the filter panel offers: every Area (archived ones too) is a choice. */
  const filterProps = $derived.by(() => {
    const areas = [...store.placed.values()]
      .filter((p) => p.parentId === ROLE_IDS.areas && !p.deletedAt && !databases.isTemplate(p.id))
      .map((p) => ({ id: p.id, name: p.title || t('common.untitled'), color: 'gray' }));
    const types = (Object.keys(TYPES) as Kind[]).map((k) => ({ id: k, name: TYPES[k], color: 'gray' }));
    return archiveProps(
      {
        name: t('pages.archives.columns.name'),
        type: t('pages.archives.columns.type'),
        area: t('pages.archives.columns.area'),
        archivedOn: t('pages.archives.columns.archivedOn'),
        location: t('pages.archives.columns.location'),
      },
      types,
      areas,
    );
  });
  /** The filter as a view's settings, for the panel that edits it. */
  const filterView = $derived<DbView>({ id: 'archives', name: '', type: 'table', config: { filter }, sortKey: 'a' });

  function factsOf(p: PageMeta): ArchiveFacts {
    return {
      name: p.title || '',
      type: kindOf(p),
      area: builtins.areaIncludingArchived(p.id),
      archivedOn: p.archivedAt ? toISODate(new Date(p.archivedAt)) : null,
      location: locationOf(p),
    };
  }

  const rows = $derived.by(() => {
    const q = query.trim().toLowerCase();
    const picked = archived.roots.filter((p) => fits(kindOf(p), chip) && (!q || (p.title || '').toLowerCase().includes(q)));
    const shown = filterArchived(picked, filter, filterProps, factsOf, clock.today);
    const { by, desc } = sort;
    const key = (p: PageMeta): string | number => (by === 'archivedOn' ? (p.archivedAt ?? 0) : by === 'type' ? TYPES[kindOf(p)] : by === 'area' ? areaOf(p) : p.title || '');
    const keyed = shown.map((p) => ({ p, k: key(p) }));
    keyed.sort((a, b) => {
      const c = typeof a.k === 'number' && typeof b.k === 'number' ? a.k - b.k : collator.compare(String(a.k), String(b.k));
      return desc ? -c : c;
    });
    return keyed.map((x) => x.p);
  });

  const COLUMNS: { by: SortBy; label: string }[] = [
    { by: 'name', label: t('pages.archives.columns.name') },
    { by: 'type', label: t('pages.archives.columns.type') },
    { by: 'area', label: t('pages.archives.columns.area') },
    { by: 'archivedOn', label: t('pages.archives.columns.archivedOn') },
  ];

  /** Sorts by a column; its second click turns the order round. Dates start newest first. */
  function sortBy(by: SortBy) {
    sort = sort.by === by ? { by, desc: !sort.desc } : { by, desc: by === 'archivedOn' };
  }

  /** The Area a page is in: its own or its project's (even an archived one, which it went with). */
  function areaOf(p: PageMeta): string {
    const id = builtins.areaIncludingArchived(p.id);
    const area = id ? store.byId.get(id) : undefined;
    return area && !area.deletedAt ? area.title || t('common.untitled') : '';
  }

  /** Where a page sits: the pages above it. */
  function locationOf(p: PageMeta): string {
    return store
      .ancestors(p.id)
      .map((a) => a.title || (a.kind === 'database' ? t('common.untitledDatabase') : t('common.untitled')))
      .join(' / ');
  }

  const day = (ms: number | null) => (ms ? fmt.date(ms, { year: 'numeric', month: 'short', day: 'numeric' }) : '');

  function toggle(id: string) {
    open[id] = !open[id];
  }
</script>

{#snippet item(p: PageMeta, root: PageMeta, depth: number)}
  {@const kids = depth ? [] : (archived.under.get(p.id) ?? [])}
  <tr class="a-item" class:inner={depth > 0}>
    <td>
      <div class="name">
        <span class="lead">
          {#if kids.length}
            <button class="icon-btn small fold" class:open={open[p.id]} onclick={() => toggle(p.id)} aria-expanded={!!open[p.id]} aria-label={open[p.id] ? t('pages.archives.collapse') : t('pages.archives.expand')} data-tip={open[p.id] ? t('pages.archives.collapse') : t('pages.archives.expand')}>
              <Icon name="chevron-right" size={13} stroke={2.2} />
            </button>
          {/if}
        </span>
        <button class="open-page" onclick={() => store.open(p.id)}>
          <span class="icon">{#if p.icon}<PageIcon icon={p.icon} />{:else}<Icon name={store.defaultIcon(p)} size={15} />{/if}</span>
          <span class="title">{p.title || (p.kind === 'database' ? t('common.untitledDatabase') : t('common.untitled'))}</span>
        </button>
        {#if kids.length}<span class="inside">{t('pages.archives.inside', { count: kids.length })}</span>{/if}
      </div>
    </td>
    <td class="type">{TYPES[kindOf(p)]}</td>
    <td class="area">{areaOf(p)}</td>
    <td class="when">{day(p.archivedAt ?? root.archivedAt)}</td>
    <td class="where">{locationOf(p)}</td>
    <td class="actions">
      {#if !depth}
        <div class="row-actions">
          <button class="btn small" onclick={() => void store.setArchived(p.id, false)} data-tip={t('pages.archives.restoreHint')}>{t('pages.menu.restore')}</button>
          <button class="icon-btn small" onclick={() => void store.trashPage(p.id)} aria-label={t('common.actions.moveToTrash')} data-tip={t('common.actions.moveToTrash')}><Icon name="trash" size={14} /></button>
        </div>
      {/if}
    </td>
  </tr>
  {#if kids.length && open[p.id]}
    {#each kids.slice(0, SHOWN) as k (k.id)}{@render item(k, p, depth + 1)}{/each}
    {#if kids.length > SHOWN}
      <tr class="a-more"><td colspan="6">{t('pages.archives.more', { count: kids.length - SHOWN })}</td></tr>
    {/if}
  {/if}
{/snippet}

<div class="view" data-testid="archives-view">
  <header class="view-head">
    <div>
      <h1 class="view-title">{t('common.views.archives')}</h1>
      <p class="view-sub">{t('pages.archives.subtitle', { count: archived.roots.length })}</p>
    </div>
  </header>

  {#if archived.roots.length}
    <div class="toolbar">
      <div class="kinds" role="radiogroup" aria-label={t('pages.archives.kindFilter')}>
        {#each CHIPS as c (c.value)}
          <button class="chip" class:on={chip === c.value} role="radio" aria-checked={chip === c.value} onclick={() => (chip = c.value)}>{c.label}</button>
        {/each}
      </div>
      <span class="spacer"></span>
      <button
        class="icon-btn"
        class:active={rulesOf(filter).length > 0}
        onclick={(e) => (filterAnchor = e.currentTarget as Element)}
        aria-label={t('dbTable.toolbar.filter')}
        data-tip={t('dbTable.toolbar.filter')}
      >
        <Icon name="filter" size={15} />
      </button>
      <SearchField bind:value={query} placeholder={t('pages.archives.search')} width={200} small />
    </div>
    {#if filterAnchor}
      <Popover anchor={filterAnchor} align="end" width={440} onclose={() => (filterAnchor = null)} label={t('dbTable.panel.filter')}>
        <FilterPanel dbId="" view={filterView} props={filterProps} onchange={(patch) => (filter = patch.filter ?? filter)} />
      </Popover>
    {/if}

    <table class="table">
      <thead>
        <tr>
          {#each COLUMNS as col (col.by)}
            <th aria-sort={sort.by === col.by ? (sort.desc ? 'descending' : 'ascending') : undefined}>
              <button class="sort" class:on={sort.by === col.by} onclick={() => sortBy(col.by)} data-tip={t('pages.archives.sortBy', { column: col.label })}>
                {col.label}
                {#if sort.by === col.by}<Icon name={sort.desc ? 'arrow-down' : 'arrow-up'} size={11} stroke={2.4} />{/if}
              </button>
            </th>
          {/each}
          <th>{t('pages.archives.columns.location')}</th>
          <th><span class="sr-only">{t('pages.archives.columns.actions')}</span></th>
        </tr>
      </thead>
      <tbody>
        {#each rows as p (p.id)}{@render item(p, p, 0)}{/each}
      </tbody>
    </table>
    {#if !rows.length}
      <EmptyState compact icon="archive" title={t('pages.archives.noMatch')} />
    {/if}
  {:else}
    <EmptyState icon="archive" title={t('pages.archives.empty')} text={t('pages.archives.emptyText')} />
  {/if}
</div>

<style>
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 16px;
  }
  .kinds {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .spacer {
    flex: 1;
  }
  .table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--fs-ui);
  }
  th {
    padding: 6px 8px;
    text-align: left;
    font-size: var(--fs-footnote);
    font-weight: var(--fw-500);
    color: var(--text-3);
    border-bottom: 1px solid var(--separator);
    white-space: nowrap;
  }
  .sort {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin: -2px -4px;
    padding: 2px 4px;
    border-radius: var(--r-sm);
    font: inherit;
    color: inherit;
  }
  .sort:hover {
    background: var(--fill);
    color: var(--text-2);
  }
  .sort.on {
    color: var(--text-2);
  }
  td {
    padding: 4px 8px;
    border-bottom: 1px solid var(--separator);
    color: var(--text-2);
    vertical-align: middle;
  }
  .name {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    color: var(--text);
  }
  .inner .name {
    padding-left: 36px;
  }
  .lead {
    display: grid;
    place-items: center;
    width: 24px;
    flex: none;
  }
  .fold :global(svg) {
    transition: transform var(--dur-fast) var(--ease);
  }
  .fold.open :global(svg) {
    transform: rotate(90deg);
  }
  .open-page {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    padding: 4px 6px;
    border-radius: var(--r-sm);
    text-align: left;
    color: inherit;
  }
  .open-page:hover {
    background: var(--fill);
  }
  .icon {
    display: grid;
    place-items: center;
    width: 20px;
    color: var(--text-3);
  }
  .title {
    font-weight: var(--fw-500);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .inside {
    font-size: var(--fs-footnote);
    color: var(--text-3);
    white-space: nowrap;
  }
  .when {
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .where {
    color: var(--text-3);
  }
  .actions {
    width: 1%;
  }
  .row-actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
  }
  .a-more td {
    padding-left: 44px;
    color: var(--text-3);
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
</style>
