<script lang="ts">
  /**
   * Who a notification or email is for: people (rows of any database, a
   * People one say), the people in a property of the trigger page, or (for
   * email) an address typed in.
   */
  import Icon from '../../components/Icon.svelte';
  import { databases } from '../../databases.svelte';
  import { t } from '../../i18n';
  import type { Recipient } from '../../types';

  let {
    to,
    onchange,
    triggerDb,
    emails = false,
    label,
  }: {
    to: Recipient[];
    onchange: (to: Recipient[]) => void;
    triggerDb: string | null;
    /** Email: typed addresses, and email properties. */
    emails?: boolean;
    label: string;
  } = $props();

  /** The database people are picked from (a People database, if there's one). */
  let peopleDb = $state(databases.list.find((d) => /people|person|contacts|team/i.test(d.title))?.id ?? databases.list[0]?.id ?? '');
  let typed = $state('');

  $effect(() => {
    if (peopleDb) void databases.ensure([peopleDb]);
  });

  const fromTrigger = $derived(triggerDb ? databases.visibleProps(triggerDb).filter((p) => p.type === 'relation' || (emails && p.type === 'email')) : []);
  const people = $derived(peopleDb ? databases.rowsOf(peopleDb).slice(0, 300) : []);

  function name(r: Recipient): string {
    if (r.kind === 'row') return databases.title(r.id) || t('common.untitled');
    if (r.kind === 'prop') return t('automate.ui.triggerPageProperty', { property: triggerDb ? (databases.prop(triggerDb, r.prop)?.name ?? '?') : '?' });
    return r.email;
  }

  const has = (r: Recipient) => to.some((x) => JSON.stringify(x) === JSON.stringify(r));
  const add = (r: Recipient) => !has(r) && onchange([...to, r]);
</script>

<div class="rc" role="group" aria-label={label}>
  <div class="chips">
    {#each to as r, i (i)}
      <span class="chip"><Icon name={r.kind === 'email' ? 'mail' : r.kind === 'prop' ? 'relation' : 'user'} size={11} />{name(r)}<button class="x" onclick={() => onchange(to.filter((_, j) => j !== i))} aria-label={t('common.actions.remove')}><Icon name="x" size={10} /></button></span>
    {/each}
  </div>
  <div class="line">
    {#if fromTrigger.length}
      <select
        class="pop-input small"
        value=""
        onchange={(e) => {
          const v = (e.currentTarget as HTMLSelectElement).value;
          if (v) add({ kind: 'prop', prop: v });
          (e.currentTarget as HTMLSelectElement).value = '';
        }}
        aria-label={t('automate.ui.peopleInProperty')}
      >
        <option value="">{t('automate.ui.peopleInProperty')}</option>
        {#each fromTrigger as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
      </select>
    {/if}
  </div>
  <div class="line">
    <select class="pop-input small db" bind:value={peopleDb} aria-label={t('automate.ui.peopleFrom')}>
      {#each databases.list as d (d.id)}<option value={d.id}>{d.title || t('common.untitled')}</option>{/each}
    </select>
    <select
      class="pop-input small"
      value=""
      onchange={(e) => {
        const v = (e.currentTarget as HTMLSelectElement).value;
        if (v) add({ kind: 'row', id: v });
        (e.currentTarget as HTMLSelectElement).value = '';
      }}
      aria-label={t('automate.ui.addPerson')}
    >
      <option value="">{t('automate.ui.addPerson')}</option>
      {#each people as r (r.id)}<option value={r.id}>{databases.title(r) || t('common.untitled')}</option>{/each}
    </select>
  </div>
  {#if emails}
    <div class="line">
      <input
        class="pop-input small"
        type="email"
        bind:value={typed}
        placeholder="alice@example.com"
        aria-label={t('automate.ui.emailAddress')}
        onkeydown={(e) => {
          if (e.key === 'Enter' && typed.trim()) {
            add({ kind: 'email', email: typed.trim() });
            typed = '';
          }
        }}
      />
      <button
        class="icon-btn"
        disabled={!typed.trim()}
        onclick={() => {
          add({ kind: 'email', email: typed.trim() });
          typed = '';
        }}
        aria-label={t('automate.ui.addAddress')}><Icon name="plus" size={13} /></button
      >
    </div>
  {/if}
</div>

<style>
  .rc {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 1px 4px 1px 7px;
    border-radius: 999px;
    background: var(--fill);
    box-shadow: inset 0 0 0 1px var(--separator);
    font-size: var(--fs-footnote);
  }
  .x {
    display: inline-flex;
    padding: 2px;
    color: var(--text-3);
  }
  .line {
    display: flex;
    gap: 4px;
  }
  .line > * {
    flex: 1;
    min-width: 0;
  }
  .line .db {
    flex: 0 0 40%;
  }
  .icon-btn {
    flex: none;
    width: 24px;
    height: 24px;
  }
</style>
