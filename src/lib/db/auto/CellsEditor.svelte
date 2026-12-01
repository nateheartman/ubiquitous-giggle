<script lang="ts">
  /** Properties of a database and what to put in each ("Status → Done, Owner + Trigger page"). */
  import Icon from '../../components/Icon.svelte';
  import ValuePicker from './ValuePicker.svelte';
  import { databases } from '../../databases.svelte';
  import { AUTO_SET_TYPES } from '../../automate.svelte';
  import { firstValue } from './values';
  import { t } from '../../i18n';
  import type { CellAction } from '../../types';

  let {
    db,
    cells,
    onchange,
    triggerDb,
    vars = [],
    addLabel,
  }: {
    db: string;
    cells: CellAction[];
    onchange: (cells: CellAction[]) => void;
    triggerDb: string | null;
    vars?: string[];
    addLabel: string;
  } = $props();

  const settable = $derived(databases.visibleProps(db).filter((p) => AUTO_SET_TYPES.has(p.type)));
  const free = $derived(settable.filter((p) => !cells.some((c) => c.prop === p.id)));

  function update(i: number, c: CellAction) {
    onchange(cells.map((x, j) => (j === i ? c : x)));
  }
</script>

<div class="cells">
  {#each cells as c, i (c.prop + i)}
    {@const p = databases.prop(db, c.prop)}
    <div class="cell">
      <select
        class="pop-input small prop"
        value={c.prop}
        onchange={(e) => {
          const id = (e.currentTarget as HTMLSelectElement).value;
          update(i, { prop: id, value: firstValue(databases.prop(db, id), triggerDb) });
        }}
        aria-label={t('dbAuto.actions.property')}
      >
        {#if !p}<option value={c.prop}>{t('automate.ui.deletedProperty')}</option>{/if}
        {#each settable as q (q.id)}<option value={q.id}>{q.name}</option>{/each}
      </select>
      {#if p}
        <ValuePicker prop={p} value={c.value} onchange={(value) => update(i, { ...c, value })} {triggerDb} {vars} />
      {/if}
      <button class="icon-btn" onclick={() => onchange(cells.filter((_, j) => j !== i))} aria-label={t('common.actions.remove')}><Icon name="x" size={12} /></button>
    </div>
  {/each}
  {#if free.length}
    <button class="pop-item add" onclick={() => onchange([...cells, { prop: free[0].id, value: firstValue(free[0], triggerDb) }])}><Icon name="plus" size={13} /><span class="grow">{addLabel}</span></button>
  {/if}
</div>

<style>
  .cells {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .cell {
    display: flex;
    align-items: flex-start;
    gap: 4px;
  }
  .prop {
    flex: 0 0 38%;
    min-width: 0;
  }
  .icon-btn {
    flex: none;
    width: 24px;
    height: 24px;
  }
  .add {
    color: var(--text-2);
  }
</style>
