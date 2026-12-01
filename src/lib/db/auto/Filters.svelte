<script lang="ts">
  /** Property filters for an automation (its conditions, or the pages an action finds), in the same panel views use. */
  import FilterPanel from '../FilterPanel.svelte';
  import type { DbView, FilterGroup } from '../../types';

  let {
    db,
    filter,
    onchange,
  }: {
    db: string;
    filter: FilterGroup;
    onchange: (filter: FilterGroup) => void;
  } = $props();

  const view = $derived<DbView>({ id: 'automation', name: '', type: 'table', config: { filter }, sortKey: 'a' });
</script>

<div class="filters">
  <FilterPanel dbId={db} {view} onchange={(patch) => onchange(patch.filter ?? filter)} />
</div>

<style>
  .filters {
    border-radius: var(--r-sm);
    box-shadow: inset 0 0 0 1px var(--separator);
    padding: 2px;
  }
</style>
