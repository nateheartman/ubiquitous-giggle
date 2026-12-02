<script lang="ts">
  /**
   * A view's filter: a tree of rules (a property, a test like "contains" or
   * "is before", and a value) in and/or groups, edited Notion-style by
   * FilterGroupBlock. Saves only the tree.
   */
  import FilterGroupBlock from './FilterGroupBlock.svelte';
  import { useViewScope } from './view-scope.svelte';
  import { viewTree } from './filter-tree';
  import { t } from '../i18n';
  import type { DbView, Property, ViewConfig } from '../types';

  let {
    dbId,
    view,
    host = null,
    props,
    onchange,
  }: {
    dbId: string;
    view: DbView;
    host?: string | null;
    /** Properties to filter by instead of the database's (see FilterGroupBlock). */
    props?: Property[];
    /** Where changes go instead of the view (an automation's conditions use the same panel). */
    onchange?: (patch: Partial<ViewConfig>) => void;
  } = $props();
  const scope = useViewScope();

  function update(patch: Partial<ViewConfig>) {
    if (onchange) onchange(patch);
    else scope.updateView(dbId, view.id, patch);
  }

  const tree = $derived(viewTree(view.config));
</script>

<div class="filters">
  {#if !tree.items.length}
    <p class="empty">{t('dbEdit.filter.empty')}</p>
  {/if}
  <FilterGroupBlock group={tree} depth={1} {dbId} {host} {props} onchange={(filter) => update({ filter })} />
</div>

<style>
  .filters {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 4px;
  }
  .empty {
    margin: 4px 6px 6px;
    font-size: var(--fs-ui);
    color: var(--text-3);
    line-height: 1.45;
  }
</style>
