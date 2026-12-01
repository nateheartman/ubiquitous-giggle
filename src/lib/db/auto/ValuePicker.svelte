<script lang="ts">
  /**
   * What an automation puts in one property: a fixed value, today, the
   * opposite, a number more, items added to or removed from a list (the
   * trigger page and variables included), or text with mentions and
   * formulas.
   */
  import Icon from '../../components/Icon.svelte';
  import TextField from './TextField.svelte';
  import { databases } from '../../databases.svelte';
  import { builtins } from '../../builtins.svelte';
  import { tags } from '../../tags.svelte';
  import { options } from '../schema';
  import { LIST_TYPES } from '../automation';
  import { t } from '../../i18n';
  import type { ActionValue, Property } from '../../types';

  let {
    prop: p,
    value,
    onchange,
    triggerDb,
    vars = [],
  }: {
    prop: Property;
    value: ActionValue;
    onchange: (v: ActionValue) => void;
    triggerDb: string | null;
    vars?: string[];
  } = $props();

  const isList = $derived(LIST_TYPES.has(p.type));
  const textual = $derived(['title', 'text', 'url', 'email', 'phone'].includes(p.type));

  /** One key per choice in the menu. */
  const key = $derived.by(() => {
    const v = value;
    switch (v.mode) {
      case 'value':
        if (p.type === 'checkbox') return v.value ? 'on' : 'off';
        if (p.type === 'select' || p.type === 'status' || p.type === 'area') return `o:${String(v.value ?? '')}`;
        if (p.type === 'multiSelect' && Array.isArray(v.value) && v.value.length === 1) return `o:${v.value[0]}`;
        if (p.type === 'number') return 'number';
        return 'text';
      case 'today':
        return `today:${v.days ?? 0}`;
      default:
        return v.mode;
    }
  });

  function pick(k: string) {
    if (k === 'clear' || k === 'now' || k === 'toggle') onchange({ mode: k });
    else if (k === 'on' || k === 'off') onchange({ mode: 'value', value: k === 'on' });
    else if (k.startsWith('today:')) onchange({ mode: 'today', days: Number(k.slice(6)) });
    else if (k === 'add') onchange({ mode: 'add', by: value.mode === 'add' ? value.by : 1 });
    else if (k === 'number') onchange({ mode: 'value', value: value.mode === 'value' && typeof value.value === 'number' ? value.value : 0 });
    else if (k === 'include' || k === 'exclude') onchange({ mode: k, ids: value.mode === 'include' || value.mode === 'exclude' ? value.ids : [] });
    else if (k === 'text') onchange({ mode: 'text', text: value.mode === 'text' ? value.text : '' });
    else if (k.startsWith('o:')) {
      const id = k.slice(2);
      onchange({ mode: 'value', value: p.type === 'multiSelect' ? [id] : id });
    }
  }

  /** What a list can have added or removed: its choices, the trigger page, variables, the related rows. */
  const items = $derived.by((): { key: string; label: string }[] => {
    if (p.type === 'multiSelect') return options(p).map((o) => ({ key: o.id, label: o.name }));
    if (p.type === 'tags') return tags.used.map((x) => ({ key: x, label: `#${x}` }));
    if (p.type === 'relation') {
      const db = p.config.database;
      return [
        ...(triggerDb && db === triggerDb ? [{ key: '@trigger', label: t('automate.ui.triggerPage') }] : []),
        ...vars.map((v) => ({ key: `$${v}`, label: t('automate.ui.variableItem', { name: v }) })),
        ...(db ? databases.rowsOf(db).slice(0, 200).map((r) => ({ key: r.id, label: databases.title(r) || t('common.untitled') })) : []),
      ];
    }
    return [];
  });
  const chosen = $derived(value.mode === 'include' || value.mode === 'exclude' ? value.ids : []);
  const labelOf = (k: string) => items.find((x) => x.key === k)?.label ?? (k.startsWith('$') ? k.slice(1) : '?');

  $effect(() => {
    if (p.type === 'relation' && p.config.database) void databases.ensure([p.config.database]);
  });
</script>

<div class="vp">
  <select class="pop-input small" value={key} onchange={(e) => pick((e.currentTarget as HTMLSelectElement).value)} aria-label={t('dbAuto.actions.value')}>
    {#if p.type === 'checkbox'}
      <option value="on">{t('dbAuto.actions.checked')}</option>
      <option value="off">{t('dbAuto.actions.unchecked')}</option>
      <option value="toggle">{t('dbAuto.actions.opposite')}</option>
    {:else if p.type === 'date'}
      <option value="today:0">{t('common.today')}</option>
      <option value="today:1">{t('common.tomorrow')}</option>
      <option value="today:7">{t('dbAuto.actions.inAWeek')}</option>
      <option value="now">{t('dbAuto.actions.nowWithTime')}</option>
      <option value="text">{t('automate.ui.fromText')}</option>
    {:else if p.type === 'select' || p.type === 'status'}
      {#each options(p) as o (o.id)}<option value="o:{o.id}">{o.name}</option>{/each}
      <option value="text">{t('automate.ui.fromText')}</option>
    {:else if p.type === 'area'}
      {#each builtins.liveAreas() as a (a.id)}<option value="o:{a.id}">{a.title || t('common.untitled')}</option>{/each}
    {:else if p.type === 'number'}
      <option value="add">{t('dbAuto.actions.itselfPlus')}</option>
      <option value="number">{t('dbAuto.actions.aNumber')}</option>
      <option value="text">{t('automate.ui.fromText')}</option>
    {:else if isList}
      {#if p.type === 'multiSelect'}{#each options(p) as o (o.id)}<option value="o:{o.id}">{t('automate.ui.setOnly', { value: o.name })}</option>{/each}{/if}
      <option value="include">{t('automate.ui.include')}</option>
      <option value="exclude">{t('automate.ui.exclude')}</option>
    {:else if textual}
      <option value="text">{t('dbAuto.actions.textValue')}</option>
    {/if}
    <option value="clear">{t('dbAuto.actions.empty')}</option>
  </select>

  {#if value.mode === 'add'}
    <input class="pop-input small" type="number" value={value.by} oninput={(e) => onchange({ mode: 'add', by: Number((e.currentTarget as HTMLInputElement).value) || 0 })} aria-label={t('dbAuto.actions.number')} />
  {:else if value.mode === 'value' && p.type === 'number'}
    <input class="pop-input small" type="number" value={Number(value.value ?? 0)} oninput={(e) => onchange({ mode: 'value', value: Number((e.currentTarget as HTMLInputElement).value) || 0 })} aria-label={t('dbAuto.actions.number')} />
  {:else if value.mode === 'text' || (value.mode === 'value' && textual)}
    <TextField
      value={value.mode === 'text' ? value.text : String(value.value ?? '')}
      onchange={(text) => onchange({ mode: 'text', text })}
      {triggerDb}
      {vars}
      label={t('dbAuto.actions.text')}
      placeholder={p.type === 'date' ? '{=dateAdd(now(), 3, "days")}' : t('dbAuto.actions.textPlaceholder', { example: '{Name}' })}
    />
  {:else if value.mode === 'include' || value.mode === 'exclude'}
    {@const v = value}
    <div class="chips">
      {#each chosen as k (k)}
        <span class="chip">{labelOf(k)}<button class="x" onclick={() => onchange({ ...v, ids: chosen.filter((x) => x !== k) })} aria-label={t('common.actions.remove')}><Icon name="x" size={10} /></button></span>
      {/each}
      <select
        class="pop-input small"
        value=""
        onchange={(e) => {
          const k = (e.currentTarget as HTMLSelectElement).value;
          if (k && !chosen.includes(k)) onchange({ ...v, ids: [...chosen, k] });
          (e.currentTarget as HTMLSelectElement).value = '';
        }}
        aria-label={t('automate.ui.addItem')}
      >
        <option value="">{t('automate.ui.addItem')}</option>
        {#each items.filter((x) => !chosen.includes(x.key)) as it (it.key)}<option value={it.key}>{it.label}</option>{/each}
      </select>
    </div>
  {/if}
</div>

<style>
  .vp {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    flex: 1;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    align-items: center;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 1px 4px 1px 8px;
    border-radius: 999px;
    background: var(--fill);
    box-shadow: inset 0 0 0 1px var(--separator);
    font-size: var(--fs-footnote);
  }
  .x {
    display: inline-flex;
    padding: 2px;
    border-radius: 999px;
    color: var(--text-3);
  }
  .chips select {
    flex: 1;
    min-width: 120px;
  }
</style>
