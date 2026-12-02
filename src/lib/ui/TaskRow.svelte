<script lang="ts">
  /**
   * One row of the Tasks database in a list: a check that ticks it off (its
   * status to the first "done" option, or back to the first "to do" one),
   * its title, priority and projects, and when it's due. Fields are read by
   * property id, so renaming them changes nothing here.
   */
  import Icon from '../components/Icon.svelte';
  import StatusCheck from './StatusCheck.svelte';
  import { builtins, idsIn, P } from '../builtins.svelte';
  import { clock } from '../clock.svelte';
  import { colorVar } from '../colors';
  import { databases } from '../databases.svelte';
  import { formatDue } from '../dates';
  import { option } from '../db/schema';
  import { pageMenuItems } from '../page-actions';
  import { store } from '../store.svelte';
  import { ui } from '../ui.svelte';
  import { t } from '../i18n';

  let { rowId }: { rowId: string } = $props();

  const row = $derived(databases.rows[rowId]);
  const dbId = $derived(row?.dbId ?? '');
  const page = $derived(store.byId.get(rowId));
  const stage = $derived(builtins.statusGroup(dbId, rowId));
  const done = $derived(stage === 'done');

  /** Its priority's option (name and colour), if it has one. */
  const priority = $derived.by(() => {
    const p = databases.prop(dbId, P.tasks.priority);
    return p && row ? option(p, databases.cell(row, p.id)) : undefined;
  });
  /** The names of the live projects it's in. */
  const projects = $derived(
    idsIn(row?.cells[P.tasks.project])
      .map((id) => store.byId.get(id))
      .filter((p) => !!p && !p.deletedAt)
      .map((p) => p!.title || t('common.untitled')),
  );
  /** Its due date ("Tomorrow", "Mon 9 AM"), and how pressing it is. */
  const due = $derived.by(() => {
    const p = databases.prop(dbId, P.tasks.due);
    const v = p && row ? databases.cell(row, p.id) : null;
    const start = v && typeof v === 'object' && !Array.isArray(v) ? v.start : typeof v === 'string' ? v : '';
    if (!start) return null;
    const date = start.slice(0, 10);
    const time = start.length > 10 ? start.slice(11, 16) : null;
    const state = done ? 'done' : date < clock.today ? 'overdue' : date === clock.today ? 'today' : '';
    return { text: formatDue(date, time, clock.today), state };
  });

  let menuOpen = $state(false);
  function menu(e: MouseEvent, anchor?: Element) {
    e.preventDefault();
    e.stopPropagation();
    const items = pageMenuItems(rowId);
    const onClose = () => (menuOpen = false);
    menuOpen = true;
    if (anchor) ui.openMenuAt(anchor, items, { alignRight: true, onClose });
    else ui.openMenu({ x: e.clientX, y: e.clientY, items, onClose });
  }
</script>

{#if row && page}
  <div
    class="group-row task-row"
    class:done
    class:menu-open={menuOpen}
    role="button"
    tabindex="0"
    onclick={() => store.open(rowId)}
    onkeydown={(e) => e.key === 'Enter' && e.target === e.currentTarget && store.open(rowId)}
    oncontextmenu={menu}
  >
    <StatusCheck {done} label={done ? t('planner.markNotDone') : t('planner.markDone')} ontoggle={() => builtins.setStatusGroup(rowId, done ? 'todo' : 'done')} />
    <div class="main">
      <span class="title">{page.title || t('common.untitled')}</span>
      {#if stage === 'doing' || priority || projects.length}
        <span class="meta">
          {#if stage === 'doing'}<span class="bit doing"><Icon name="clock" size={12} stroke={2.2} />{t('planner.assignment.inProgress')}</span>{/if}
          {#if priority}<span class="bit" style:color={colorVar(priority.color)}><Icon name="flag" size={12} stroke={2.2} />{priority.name}</span>{/if}
          {#each projects as name, i (i)}<span class="bit"><Icon name="flag" size={12} stroke={2.2} />{name}</span>{/each}
        </span>
      {/if}
    </div>
    {#if due}<span class="due {due.state}">{due.text}</span>{/if}
    <button class="act" tabindex="-1" onclick={(e) => menu(e, e.currentTarget as Element)} data-tip={t('common.actions.more')} aria-label={t('common.actions.more')}
      ><Icon name="more" size={15} /></button
    >
  </div>
{/if}

<style>
  .task-row {
    gap: 12px;
    min-height: 52px;
    padding: 8px 8px 8px 16px;
    cursor: default;
    outline: none;
    transition: background-color var(--dur-fast) var(--ease);
  }
  /* Rounded hover that respects the group's corners. */
  .task-row:hover,
  .task-row.menu-open {
    background: var(--fill);
  }
  .task-row:first-child {
    border-top-left-radius: var(--r-md);
    border-top-right-radius: var(--r-md);
  }
  .task-row:last-child {
    border-bottom-left-radius: var(--r-md);
    border-bottom-right-radius: var(--r-md);
  }
  .task-row:focus-visible {
    box-shadow: inset 0 0 0 1.5px var(--focus);
  }
  .task-row + :global(.task-row)::before {
    left: 46px;
  }
  .main {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .title {
    font-size: var(--fs-callout);
    line-height: 20px;
    font-weight: var(--fw-500);
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    transition: color var(--dur) var(--ease);
  }
  .done .title {
    color: var(--text-3);
    text-decoration: line-through;
    text-decoration-color: var(--text-4);
  }
  .meta {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    font-size: var(--fs-footnote);
    line-height: 16px;
    color: var(--text-3);
    white-space: nowrap;
    overflow: hidden;
  }
  .bit {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .bit :global(svg) {
    flex: none;
  }
  .doing {
    color: var(--tint);
  }
  .due {
    flex: none;
    font-size: var(--fs-footnote);
    font-weight: var(--fw-500);
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
  }
  .due.overdue {
    color: var(--danger);
  }
  .due.today {
    color: var(--c-orange);
  }
  .due.done {
    color: var(--text-4);
  }
  .act {
    flex: none;
    display: grid;
    place-items: center;
    width: var(--h-xs);
    height: var(--h-xs);
    border-radius: var(--r-xs);
    color: var(--text-3);
    opacity: 0;
    transition:
      opacity var(--dur-fast) var(--ease),
      background-color var(--dur-fast) var(--ease);
  }
  .task-row:hover .act,
  .task-row.menu-open .act {
    opacity: 1;
  }
  .act:hover {
    background: var(--fill-2);
    color: var(--text);
  }
</style>
