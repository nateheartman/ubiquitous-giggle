<script lang="ts">
  /**
   * A project's screen. The project is a row of Projects; its tasks and notes
   * are rows of Tasks and Notes that link to it. Fields are read by property
   * id, so renaming them changes nothing here. Archived tasks and notes stay
   * out of sight (unless the project itself is what archived them).
   */
  import PageIcon from '../components/PageIcon.svelte';
  import Icon from '../components/Icon.svelte';
  import TaskRow from '../ui/TaskRow.svelte';
  import EmptyState from '../ui/EmptyState.svelte';
  import ProgressBar from '../ui/ProgressBar.svelte';
  import RowProperties from '../db/RowProperties.svelte';
  import { openAreaMenu } from '../ui/AreaChip.svelte';
  import { builtins, idsIn, P, ROLE_IDS } from '../builtins.svelte';
  import { clock } from '../clock.svelte';
  import { databases } from '../databases.svelte';
  import { diffDays } from '../dates';
  import { pageMenuItems } from '../page-actions';
  import { store } from '../store.svelte';
  import { relativeTime } from '../time';
  import { t } from '../i18n';
  import { fmt } from '../i18n/format';
  import { ui } from '../ui.svelte';
  import type { DbRow, Property } from '../types';

  let { id }: { id: string } = $props();

  // Tasks and notes say which project they're in: their rows must be read first.
  $effect(() => {
    void databases.ensure([ROLE_IDS.projects, ROLE_IDS.tasks, ROLE_IDS.notes]);
  });

  const page = $derived(store.byId.get(id));
  /** Gone: deleted, in the trash, or not a project at all. */
  const gone = $derived(!page || !!page.deletedAt || databases.dbOf(id) !== ROLE_IDS.projects);
  const row = $derived(gone ? undefined : databases.rows[id]);
  const prop = (propId: string) => databases.prop(ROLE_IDS.projects, propId);

  const finished = $derived(builtins.statusGroup(ROLE_IDS.projects, id) === 'done');
  const outcome = $derived.by(() => {
    const p = prop(P.projects.outcome);
    const v = p && row ? databases.cell(row, p.id) : null;
    return typeof v === 'string' ? v : '';
  });
  const deadline = $derived.by(() => {
    const p = prop(P.projects.deadline);
    const v = p && row ? databases.cell(row, p.id) : null;
    const start = v && typeof v === 'object' && !Array.isArray(v) ? v.start : typeof v === 'string' ? v : '';
    return start ? start.slice(0, 10) : null;
  });
  const area = $derived.by(() => {
    const a = page?.areaId ? store.byId.get(page.areaId) : undefined;
    return a && !a.deletedAt ? a : undefined;
  });

  /** Whether a task or note is out of sight: archived, unless only by this project being archived. */
  const projectRoot = $derived(builtins.archiveRoot(id));
  const hidden = (rowId: string) => builtins.isArchived(rowId) && (!projectRoot || builtins.archiveRoot(rowId) !== projectRoot);
  /** Rows of a built-in that link to this project. */
  const linked = (dbId: string, propId: string): DbRow[] => databases.rowsOf(dbId).filter((r) => idsIn(r.cells[propId]).includes(id) && !hidden(r.id));

  const tasks = $derived(linked(ROLE_IDS.tasks, P.tasks.project));
  const open = $derived(tasks.filter((r) => builtins.statusGroup(ROLE_IDS.tasks, r.id) !== 'done'));
  const doneCount = $derived(tasks.length - open.length);
  /** Open tasks first, then the finished ones (dimmed, still there to untick). */
  const ordered = $derived([...open, ...tasks.filter((r) => !open.includes(r))]);
  const notes = $derived(
    linked(ROLE_IDS.notes, P.notes.project)
      .flatMap((r) => store.byId.get(r.id) ?? [])
      .sort((a, b) => b.updatedAt - a.updatedAt),
  );

  /** Progress, as the Projects table shows it: its "progress" rollup of the tasks it links to. */
  // The rollup counts every live linked task, archived ones included, so it matches the Projects table (ruling R20).
  const progress = $derived.by(() => {
    const tasksProp = prop(P.projects.tasks);
    const progressProp = prop(P.projects.progress);
    if (!row || !tasksProp || !progressProp) return null;
    const all = databases.related(row, tasksProp);
    if (!all.length) return null;
    const v = databases.rollup(row, progressProp);
    const percent = typeof v === 'number' ? v : 0;
    const done = all.filter((r) => builtins.statusGroup(ROLE_IDS.tasks, r.id) === 'done').length;
    return { done, total: all.length, percent };
  });

  /** Whole days until the deadline: negative once it has passed. */
  const daysLeft = $derived(deadline ? diffDays(clock.today, deadline) : null);
  const deadlineText = $derived.by(() => {
    if (daysLeft === null) return t('planner.project.noDeadline');
    if (daysLeft < 0) return t('planner.project.overdueBy', { count: -daysLeft });
    if (daysLeft === 0) return t('planner.project.dueToday');
    return t('planner.project.daysLeft', { count: daysLeft });
  });
  const summary = $derived([finished ? t('planner.project.statusDone') : deadlineText, t('planner.project.openTasks', { count: open.length })].join(' · '));

  /** Properties people added to Projects: the built-in ones have their places above. */
  const own = (p: Property) => !builtins.isCore(ROLE_IDS.projects, p.id);

  function setCell(propId: string, value: string | { start: string } | null) {
    const p = prop(propId);
    if (row && p) databases.setOne(row, p, value);
  }

  async function newTask() {
    const res = await ui.prompt({ title: t('planner.project.newTaskTitle'), placeholder: t('planner.project.taskName'), confirmLabel: t('common.actions.add'), icon: 'check-square' });
    if (res) await databases.addRow(ROLE_IDS.tasks, { title: res.value, cells: { [P.tasks.project]: [id] } });
  }

  async function newNote() {
    const made = await databases.addRow(ROLE_IDS.notes, { cells: { [P.notes.project]: [id] } });
    if (!made) return;
    store.open(made.id);
    ui.focusTitle = made.id;
  }

  /** Tasks as a table, showing just this project's for now: the Tasks views stay as they are. */
  function openTable() {
    ui.dbScope = { dbId: ROLE_IDS.tasks, rule: { id: 'project', prop: P.tasks.project, op: 'hasAny', value: [id] }, label: page?.title || t('common.untitled') };
    store.open(ROLE_IDS.tasks);
  }

  function menu(e: MouseEvent) {
    ui.openMenuAt(e.currentTarget as Element, pageMenuItems(id), { alignRight: true });
  }
</script>

{#if gone}
  <div class="view" data-testid="project-gone">
    <EmptyState icon="flag" title={t('planner.project.gone')} text={t('planner.project.goneText')} />
  </div>
{:else if page && row}
  <div class="view project" data-testid="project-view">
    <header class="view-head">
      <div>
        <div class="eyebrow">{t('planner.project.singular')}</div>
        <h1 class="view-title">{#if page.icon}<span class="emoji"><PageIcon icon={page.icon} /></span>{/if}{page.title || t('common.untitled')}</h1>
        <p class="view-sub">{summary}</p>
        <div class="progress" data-testid="project-progress">
          {#if progress}
            <ProgressBar done={progress.done} total={progress.total} color="var(--accent)" label={t('planner.project.progressBar')} />
            <span class="progress-text"
              >{t('planner.project.progress', { done: progress.done, count: progress.total, percent: fmt.number(progress.percent / 100, { style: 'percent', maximumFractionDigits: 0, useGrouping: false }) })}</span
            >
          {:else}
            <span class="progress-text">{t('planner.project.noTasksYet')}</span>
          {/if}
        </div>
      </div>
      <div class="view-actions">
        <button class="icon-btn" onclick={menu} data-tip={t('planner.project.options')} aria-label={t('planner.project.options')}><Icon name="more" /></button>
        <button class="btn" onclick={() => builtins.setStatusGroup(id, finished ? 'todo' : 'done')}>
          <Icon name={finished ? 'undo' : 'check'} size={15} stroke={2.2} />
          {finished ? t('planner.project.reopen') : t('planner.project.markDone')}
        </button>
        <button class="btn" onclick={openTable}><Icon name="table" size={15} /> {t('planner.project.openTable')}</button>
        <button class="btn" onclick={() => void newTask()}><Icon name="plus" size={15} stroke={2.2} /> {t('planner.project.newTask')}</button>
        <button class="btn primary" onclick={() => void newNote()}><Icon name="note" size={15} stroke={2} /> {t('planner.project.newNote')}</button>
      </div>
    </header>

    <div class="columns">
      <div class="col">
        <section>
          <h2 class="group-title">
            <span>{t('planner.project.tasks')}</span>
            <span class="count">{doneCount ? t('sheets.projectView.doneCount', { count: doneCount }) : ''}</span>
          </h2>
          <div class="group" data-testid="project-tasks">
            {#each ordered as r (r.id)}
              <TaskRow rowId={r.id} />
            {:else}
              <EmptyState compact icon="assignment" title={t('sheets.projectView.nothingOpen')} text={t('planner.project.nothingOpenText')} />
            {/each}
          </div>
        </section>
      </div>

      <div class="col">
        <section>
          <h2 class="group-title"><span>{t('sheets.details')}</span></h2>
          <div class="group">
            <div class="group-row compact detail">
              <span class="detail-icon"><Icon name="flag" size={15} /></span>
              <span class="detail-label">{prop(P.projects.outcome)?.name ?? t('planner.project.outcome')}</span>
              <label class="field">
                <input
                  value={outcome}
                  placeholder={t('planner.project.outcomePlaceholder')}
                  aria-label={prop(P.projects.outcome)?.name ?? t('planner.project.outcome')}
                  onchange={(e) => setCell(P.projects.outcome, e.currentTarget.value.trim() || null)}
                />
              </label>
            </div>
            <div class="group-row compact detail">
              <span class="detail-icon"><Icon name="calendar" size={15} /></span>
              <span class="detail-label">
                {prop(P.projects.deadline)?.name ?? t('planner.project.deadline')}
                <small class="deadline-state" class:late={daysLeft !== null && daysLeft < 0 && !finished}>{deadlineText}</small>
              </span>
              <label class="field">
                <input
                  type="date"
                  value={deadline ?? ''}
                  aria-label={prop(P.projects.deadline)?.name ?? t('planner.project.deadline')}
                  onchange={(e) => setCell(P.projects.deadline, e.currentTarget.value ? { start: e.currentTarget.value } : null)}
                />
              </label>
            </div>
            <div class="group-row compact detail">
              <span class="detail-icon"><Icon name="layers" size={15} /></span>
              <span class="detail-label">{t('common.area')}</span>
              <button class="btn small raised picker" onclick={(e) => openAreaMenu(e.currentTarget, id)}>
                {#if area}<span class="dot" style:--dot={builtins.areaColor(area.id)}></span>{area.title || t('common.untitled')}{:else}<span class="muted">{t('planner.project.noArea')}</span>{/if}
                <Icon name="chevron-down" size={12} stroke={2.2} />
              </button>
            </div>
          </div>
          <div class="own-props" data-testid="project-props">
            <RowProperties rowId={id} only={own} />
          </div>
        </section>

        <section>
          <h2 class="group-title">
            <span>{t('sheets.section.notes')}</span>
            <button class="see-all" onclick={() => void newNote()}>{t('sheets.projectView.newNote')} <Icon name="plus" size={12} stroke={2.2} /></button>
          </h2>
          <div class="group" data-testid="project-notes">
            {#each notes.slice(0, 8) as p (p.id)}
              <button class="group-row compact link-row" onclick={() => store.open(p.id)}>
                <span class="page-icon">{#if p.icon}<PageIcon icon={p.icon} />{:else}<Icon name={store.defaultIcon(p)} size={16} />{/if}</span>
                <span class="page-title">{p.title || t('common.untitled')}</span>
                <span class="meta">{relativeTime(p.updatedAt)}</span>
              </button>
            {:else}
              <EmptyState compact icon="note" title={t('sheets.projectView.noNotes')} text={t('planner.project.noNotesText')} />
            {/each}
          </div>
        </section>
      </div>
    </div>
  </div>
{/if}

<style>
  .progress {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-width: 360px;
    margin-top: 10px;
  }
  .progress-text {
    font-size: var(--fs-footnote);
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
  }
  .emoji {
    margin-right: 10px;
  }
  .own-props {
    margin-top: 12px;
  }
  .col > section + section {
    margin-top: 24px;
  }
  .columns {
    display: grid;
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    gap: 0 32px;
    align-items: start;
  }
  .see-all {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: var(--h-xs);
    padding: 0 6px 0 8px;
    margin-right: -6px;
    border-radius: var(--r-xs);
    font-size: var(--fs-footnote);
    font-weight: var(--fw-500);
    color: var(--text-3);
    transition:
      background-color var(--dur-fast) var(--ease),
      color var(--dur-fast) var(--ease);
  }
  .see-all:hover {
    background: var(--fill);
    color: var(--text);
  }
  .count {
    font-weight: var(--fw-500);
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
  }
  .detail {
    justify-content: flex-start;
    gap: 12px;
  }
  .detail-icon {
    flex: none;
    display: grid;
    place-items: center;
    width: 24px;
    color: var(--text-3);
  }
  .detail-label {
    flex: none;
    display: flex;
    flex-direction: column;
    width: 96px;
    font-size: var(--fs-body-ui);
    font-weight: var(--fw-500);
    color: var(--text);
  }
  .deadline-state {
    font-size: var(--fs-footnote);
    font-weight: var(--fw-400);
    color: var(--text-3);
  }
  .deadline-state.late {
    color: var(--c-red);
  }
  .detail .field,
  .detail .picker {
    flex: 1;
  }
  .dot {
    display: inline-block;
    width: 8px;
    height: 8px;
    margin-right: 6px;
    border-radius: 50%;
    background: var(--dot);
  }
  .muted {
    color: var(--text-3);
  }

  .link-row {
    width: 100%;
    justify-content: flex-start;
    gap: 12px;
    text-align: left;
    transition: background-color var(--dur-fast) var(--ease);
  }
  .link-row:hover {
    background: var(--fill);
  }
  .group > .link-row:first-child {
    border-top-left-radius: var(--r-md);
    border-top-right-radius: var(--r-md);
  }
  .group > .link-row:last-child {
    border-bottom-left-radius: var(--r-md);
    border-bottom-right-radius: var(--r-md);
  }
  .page-icon {
    flex: none;
    display: grid;
    place-items: center;
    width: 24px;
    font-size: 16px;
    color: var(--text-3);
  }
  .page-title {
    flex: 1;
    min-width: 0;
    font-size: var(--fs-body-ui);
    font-weight: var(--fw-500);
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .meta {
    flex: none;
    font-size: var(--fs-footnote);
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
  }

  /* One column when the pane is narrow (pane-size.ts). */
  :global([data-below-720]) .columns {
    grid-template-columns: minmax(0, 1fr);
  }
  :global([data-below-720]) .columns > .col + .col {
    margin-top: 24px;
  }
</style>
