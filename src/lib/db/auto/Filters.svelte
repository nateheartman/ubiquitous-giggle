<script lang="ts">
  /** Property filters for an automation (its conditions, or the pages an action finds), in the same panel views use. */
  import FilterPanel from '../FilterPanel.svelte';
  import type { DbView, FilterRule } from '../../types';

  let {
    db,
    filters,
    match,
    onchange,
  }: {
    db: string;
    filters: FilterRule[];
    match: 'all' | 'any';
    onchange: (filters: FilterRule[], match: 'all' | 'any') => void;
  } = $props();

  const view = $derived<DbView>({ id: 'automation', name: '', type: 'table', config: { filters, match }, sortKey: 'a' });
</script>

<div class="filters">
  <FilterPanel dbId={db} {view} onchange={(patch) => onchange(patch.filters ?? filters, patch.match ?? match)} />
</div>

<style>
  .filters {
    border-radius: var(--r-sm);
    box-shadow: inset 0 0 0 1px var(--separator);
    padding: 2px;
  }
</style>
