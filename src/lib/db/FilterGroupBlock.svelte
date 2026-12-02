<script lang="ts">
  /**
   * One filter group, Notion-style: its rules and child groups in order, the
   * first led by "Where", the second by the And/Or menu that sets the group's
   * match, the rest by that word. Each has a menu (Duplicate, Turn into group,
   * Delete), and the foot adds a rule or a group. Child groups are drawn by
   * this same component, one level deeper, up to MAX_DEPTH.
   */
  import Self from './FilterGroupBlock.svelte';
  import Icon from '../components/Icon.svelte';
  import { databases } from '../databases.svelte';
  import { useViewScope } from './view-scope.svelte';
  import { store } from '../store.svelte';
  import { tags } from '../tags.svelte';
  import { ui, type MenuItem } from '../ui.svelte';
  import { OPS, RELATIVE_DAYS, THIS_PAGE } from './query';
  import { MAX_DEPTH, depthOf, isGroup } from './filter-tree';
  import { shortId, typeInfo } from './schema';
  import { t } from '../i18n';
  import Rich from '../i18n/Rich.svelte';
  import type { FilterGroup, FilterNode, FilterRule, Property } from '../types';

  let {
    group,
    depth,
    dbId,
    host = null,
    props,
    onchange,
  }: {
    group: FilterGroup;
    /** This group's level: the top group is 1. */
    depth: number;
    dbId: string;
    /** The page a linked view sits in (for "This page" relation filters). */
    host?: string | null;
    /** Properties to filter by instead of the database's (a table that isn't a database, like Archives). */
    props?: Property[];
    onchange: (g: FilterGroup) => void;
  } = $props();
  const scope = useViewScope();

  const allProps = $derived(props ?? databases.filterProps(dbId));

  /** The property a rule names. */
  function propOf(propId: string): Property | undefined {
    return props ? props.find((p) => p.id === propId) : databases.filterProp(dbId, propId);
  }

  function setItems(items: FilterNode[]) {
    onchange({ ...group, items });
  }

  function replace(i: number, n: FilterNode) {
    setItems(group.items.map((x, j) => (j === i ? n : x)));
  }

  function opsFor(p: Property | undefined) {
    return p ? OPS[databases.kind(dbId, p)] : [];
  }

  /** A new rule on the first property, with its first test. */
  function newRule(): FilterRule | null {
    const p = allProps[0];
    return p ? { id: shortId(), prop: p.id, op: opsFor(p)[0]?.op ?? 'isNotEmpty' } : null;
  }

  function addRule() {
    const r = newRule();
    if (r) setItems([...group.items, r]);
  }

  function addGroup() {
    const r = newRule();
    if (r) setItems([...group.items, { id: shortId(), match: 'and', items: [r] }]);
  }

  /** A copy with fresh ids all the way down. */
  function copyOf(n: FilterNode): FilterNode {
    return isGroup(n) ? { ...n, id: shortId(), items: n.items.map(copyOf) } : { ...n, id: shortId() };
  }

  /** Whether putting this item inside a new group keeps the tree within MAX_DEPTH. */
  function canWrap(n: FilterNode): boolean {
    return depth + (isGroup(n) ? depthOf(n) : 0) < MAX_DEPTH;
  }

  function menu(e: MouseEvent, i: number) {
    const n = group.items[i];
    const items: MenuItem[] = [
      { label: t('common.actions.duplicate'), icon: 'copy', action: () => setItems([...group.items.slice(0, i + 1), copyOf(n), ...group.items.slice(i + 1)]) },
      ...(canWrap(n) ? [{ label: t('database.filter.turnIntoGroup'), icon: 'list-tree', action: () => replace(i, { id: shortId(), match: 'and', items: [n] }) }] : []),
      { separator: true },
      { label: t('common.actions.delete'), icon: 'trash', danger: true, action: () => setItems(group.items.filter((_, j) => j !== i)) },
    ];
    ui.openMenuAt(e.currentTarget as Element, items, { alignRight: true });
  }

  function patch(i: number, rule: FilterRule, p: Partial<FilterRule>) {
    replace(i, { ...rule, ...p });
  }

  function setProp(i: number, rule: FilterRule, propId: string) {
    const p = propOf(propId);
    patch(i, rule, { prop: propId, op: opsFor(p)[0]?.op ?? 'isNotEmpty', value: undefined });
  }

  /** Choices a filter value can be (options, Areas, tags, linked rows). */
  function choices(p: Property, rule: FilterRule): { key: string; label: string; color?: string; icon?: string }[] {
    if (p.type === 'tags') return tags.used.map((tag) => ({ key: tag, label: `#${tag}`, color: tags.color(tag) }));
    if (p.type === 'relation' && p.config.database) {
      // "This page" is for views a page owns (a linked block); elsewhere it only stays if it's already picked, so it can be taken off.
      const here = scope.local || (Array.isArray(rule.value) && (rule.value as string[]).includes(THIS_PAGE));
      return [...(here ? [{ key: THIS_PAGE, label: t('dbEdit.filter.thisPage'), icon: 'page' }] : []), ...databases.rowsOf(p.config.database).slice(0, 60).map((r) => ({ key: r.id, label: store.byId.get(r.id)?.title || t('common.untitled') }))];
    }
    return databases.groupsFor(p);
  }

  function toggleChoice(i: number, rule: FilterRule, key: string) {
    const cur = Array.isArray(rule.value) ? (rule.value as string[]) : [];
    patch(i, rule, { value: cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key] });
  }

  const word = $derived(group.match === 'and' ? t('database.filter.and') : t('database.filter.or'));
</script>

<!-- Unkeyed: ids are only unique within one tree, and the fallback root's is the same everywhere. -->
{#each group.items as n, i}
  <div class="item">
    {#if i === 0}
      <span class="lead">{t('database.filter.where')}</span>
    {:else if i === 1}
      <select class="pop-input lead" value={group.match} onchange={(e) => onchange({ ...group, match: (e.currentTarget as HTMLSelectElement).value as 'and' | 'or' })} aria-label={t('dbEdit.filter.match')}>
        <option value="and">{t('database.filter.and')}</option>
        <option value="or">{t('database.filter.or')}</option>
      </select>
    {:else}
      <span class="lead">{word}</span>
    {/if}

    <div class="body">
      {#if isGroup(n)}
        <div class="group-box">
          <Self group={n} depth={depth + 1} {dbId} {host} {props} onchange={(g) => replace(i, g)} />
        </div>
      {:else}
        {@const rule = n}
        {@const p = propOf(rule.prop)}
        {@const info = opsFor(p).find((o) => o.op === rule.op)}
        <div class="rule">
          <select class="pop-input" value={rule.prop} onchange={(e) => setProp(i, rule, (e.currentTarget as HTMLSelectElement).value)} aria-label={t('dbEdit.filter.property')}>
            {#if !p}<option value={rule.prop} disabled>{t('dbEdit.filter.deletedProperty')}</option>{/if}
            {#each allProps as q (q.id)}<option value={q.id}>{q.name || typeInfo(q.type).label}</option>{/each}
          </select>
          <select class="pop-input op" value={rule.op} onchange={(e) => patch(i, rule, { op: (e.currentTarget as HTMLSelectElement).value })} aria-label={t('dbEdit.filter.test')}>
            {#each opsFor(p) as o (o.op)}<option value={o.op}>{o.label}</option>{/each}
          </select>
          <button class="icon-btn small more" onclick={(e) => menu(e, i)} aria-label={t('common.actions.more')} data-tip={t('common.actions.more')}><Icon name="more" size={14} /></button>
        </div>
        {#if p && info && info.input !== 'none'}
          <div class="value">
            {#if info.input === 'text'}
              <input class="pop-input" value={(rule.value as string) ?? ''} placeholder={t('dbEdit.filter.typeValue')} oninput={(e) => patch(i, rule, { value: (e.currentTarget as HTMLInputElement).value })} aria-label={t('dbEdit.filter.value')} />
            {:else if info.input === 'number'}
              <input class="pop-input" type="number" value={(rule.value as number) ?? ''} placeholder={t('dbEdit.filter.aNumber')} oninput={(e) => {
                const v = (e.currentTarget as HTMLInputElement).value;
                patch(i, rule, { value: v === '' ? undefined : Number(v) });
              }} aria-label={t('dbEdit.filter.value')} />
            {:else if info.input === 'days'}
              <div class="days">
                <Rich key="dbEdit.filter.days" params={{ count: typeof rule.value === 'number' ? rule.value : 7 }}>
                  {#snippet input()}<input class="pop-input" type="number" min="0" value={(rule.value as number) ?? 7} oninput={(e) => patch(i, rule, { value: Number((e.currentTarget as HTMLInputElement).value) })} aria-label={t('dbEdit.filter.daysLabel')} />{/snippet}
                </Rich>
              </div>
            {:else if info.input === 'date'}
              {@const rel = RELATIVE_DAYS.some((r) => r.key === rule.value)}
              <div class="days">
                <select class="pop-input" value={rel ? (rule.value as string) : rule.value ? 'exact' : ''} onchange={(e) => {
                  const v = (e.currentTarget as HTMLSelectElement).value;
                  patch(i, rule, { value: v === 'exact' ? databases.ctx(dbId).today : v || undefined });
                }} aria-label={t('dbEdit.filter.day')}>
                  <option value="" disabled>{t('dbEdit.filter.chooseDay')}</option>
                  {#each RELATIVE_DAYS as r (r.key)}<option value={r.key}>{r.label}</option>{/each}
                  <option value="exact">{t('dbEdit.filter.exactDate')}</option>
                </select>
                {#if rule.value && !rel}
                  <input class="pop-input" type="date" value={rule.value as string} onchange={(e) => patch(i, rule, { value: (e.currentTarget as HTMLInputElement).value })} aria-label={t('dbEdit.date.field')} />
                {/if}
              </div>
            {:else if info.input === 'options'}
              <div class="choices">
                {#each choices(p, rule) as c (c.key)}
                  {@const on = Array.isArray(rule.value) && (rule.value as string[]).includes(c.key)}
                  <button class="pill choice" class:on style:--pill={c.color} onclick={() => toggleChoice(i, rule, c.key)} aria-pressed={on}>
                    {#if on}<Icon name="check" size={11} stroke={2.6} />{:else if c.icon}<Icon name={c.icon} size={11} />{/if}<span>{c.label}</span>
                  </button>
                {:else}
                  <span class="none">{t('dbEdit.filter.nothingToChoose')}</span>
                {/each}
              </div>
              {#if p.type === 'relation' && Array.isArray(rule.value) && (rule.value as string[]).includes(THIS_PAGE) && !databases.hostFits(host, p)}
                <p class="note">{t('dbEdit.filter.thisPageNote', { database: store.byId.get(p.config.database ?? '')?.title || t('common.untitledDatabase') })}</p>
              {/if}
            {/if}
          </div>
        {/if}
      {/if}
    </div>

    {#if isGroup(n)}
      <button class="icon-btn small more" onclick={(e) => menu(e, i)} aria-label={t('common.actions.more')} data-tip={t('common.actions.more')}><Icon name="more" size={14} /></button>
    {/if}
  </div>
{/each}

<div class="foot">
  <button class="pop-item add" onclick={addRule}><Icon name="plus" size={14} /><span>{t('database.filter.addRule')}</span></button>
  {#if depth < MAX_DEPTH}
    <button class="pop-item add-group" onclick={addGroup}><Icon name="plus" size={14} /><span>{t('database.filter.addGroup')}</span></button>
  {/if}
</div>

<style>
  .item {
    display: flex;
    align-items: flex-start;
    gap: 6px;
  }
  .lead {
    flex: none;
    width: 58px;
    height: 26px;
    line-height: 26px;
    font-size: var(--fs-footnote);
    color: var(--text-3);
    text-align: right;
  }
  select.lead {
    padding: 0 4px;
    text-align: left;
    color: var(--text-2);
  }
  .body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .group-box {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 4px;
    border-radius: var(--r-sm);
    background: var(--fill-3);
    box-shadow: inset 0 0 0 1px var(--separator);
  }
  .rule {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .rule select {
    flex: 1;
    min-width: 0;
    height: 26px;
    font-size: var(--fs-ui);
  }
  .rule .op {
    flex: 0.9;
  }
  .icon-btn.small {
    flex: none;
    width: 24px;
    height: 24px;
  }
  .item > .more {
    margin-top: 1px;
  }
  .value {
    padding: 0 30px 4px 0;
  }
  .value .pop-input {
    height: 26px;
    font-size: var(--fs-ui);
  }
  .days {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--fs-ui);
    color: var(--text-2);
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .choice {
    cursor: pointer;
    gap: 3px;
    opacity: 0.6;
    transition: opacity var(--dur-fast) var(--ease);
  }
  .choice.on,
  .choice:hover {
    opacity: 1;
  }
  .choice.on {
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--pill, var(--c-gray)) 60%, transparent);
  }
  .note {
    margin: 4px 0 0;
    font-size: var(--fs-footnote);
    color: var(--text-3);
    line-height: 1.45;
  }
  .none {
    font-size: var(--fs-ui);
    color: var(--text-3);
  }
  .foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 8px;
  }
  .add,
  .add-group {
    width: auto;
    color: var(--text-2);
  }
</style>
