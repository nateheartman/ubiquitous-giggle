<script lang="ts">
  /**
   * A database's automations: rules like "when Status becomes Done, set
   * Finished to today". Each reads as a sentence; open one to change it in
   * the builder (trigger → conditions → actions, as in Notion), which saves
   * only a rule that's whole. A rule that failed shows why, paused, until
   * it's resumed. Each keeps a history of its runs, and can be run now
   * against a page to try it.
   */
  import Icon from '../components/Icon.svelte';
  import Switch from '../ui/Switch.svelte';
  import Segmented from '../ui/Segmented.svelte';
  import ActionList from './auto/ActionList.svelte';
  import Filters from './auto/Filters.svelte';
  import { sentence, weekdayName, WEEKDAYS } from './auto/describe';
  import { databases } from '../databases.svelte';
  import { automate } from '../automate.svelte';
  import { store } from '../store.svelte';
  import { ui } from '../ui.svelte';
  import { options } from './schema';
  import { changeOps, conditionTree, triggersOf, validZone } from './automation';
  import { rulesOf } from './filter-tree';
  import { formatTimestamp } from './schema';
  import { t, type TextKey } from '../i18n';
  import type { AutoTrigger, Automation, AutomationRun, ChangeOp, Property } from '../types';

  let { dbId }: { dbId: string } = $props();

  const rules = $derived(databases.automations(dbId));
  let open = $state<string | null>(null);
  /** The rule being changed: a copy, saved only when it's whole. */
  let draft = $state<Automation | null>(null);
  let tab = $state<'edit' | 'history'>('edit');
  let runs = $state<AutomationRun[]>([]);
  let shown = $state<string | null>(null);
  let testRow = $state('');

  const watchable = $derived(databases.visibleProps(dbId).filter((p) => !['button', 'formula', 'rollup', 'created', 'edited', 'id'].includes(p.type)));
  const zones = (() => {
    try {
      return Intl.supportedValuesOf('timeZone');
    } catch {
      return [Intl.DateTimeFormat().resolvedOptions().timeZone];
    }
  })();
  const here = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const triggers = $derived(draft ? triggersOf(draft, (id) => databases.prop(dbId, id)) : []);
  const scheduled = $derived(triggers.some((x) => x.kind === 'schedule'));
  const problems = $derived(draft ? automate.problems(dbId, draft) : []);
  const dirty = $derived(!!draft && JSON.stringify(draft) !== JSON.stringify(rules.find((r) => r.id === draft!.id)));

  function edit(a: Automation) {
    if (open === a.id) {
      open = null;
      draft = null;
      return;
    }
    open = a.id;
    tab = 'edit';
    shown = null;
    // Older rules become the builder's shape (their triggers listed).
    const copy = structuredClone($state.snapshot(a)) as Automation;
    copy.config.triggers = triggersOf(copy, (id) => databases.prop(dbId, id));
    delete copy.config.prop;
    delete copy.config.to;
    draft = copy;
    testRow = databases.rowsOf(dbId)[0]?.id ?? '';
    void loadRuns();
  }

  async function loadRuns() {
    if (!open) return;
    runs = await automate.history(dbId, open, 30);
  }

  $effect(() => {
    void automate.runs;
    void loadRuns();
  });

  function save() {
    if (!draft || problems.length) return;
    const first = draft.config.triggers?.[0]?.kind ?? 'changed';
    databases.updateAutomation(dbId, draft.id, { name: draft.name, type: first, config: $state.snapshot(draft.config) as Automation['config'] });
    ui.toast(t('automate.ui.saved'));
  }

  function cancel() {
    open = null;
    draft = null;
  }

  /**
   * A new rule starts as the most likely one: when the status (or a
   * checkbox) reaches "done", set the first date to today.
   */
  function add() {
    const props = databases.visibleProps(dbId);
    const watch =
      props.find((p) => p.type === 'status') ??
      props.find((p) => p.type === 'select' && /status|stage|state/i.test(p.name)) ??
      props.find((p) => p.type === 'checkbox') ??
      props.find((p) => p.type === 'select');
    const a = databases.addAutomation(dbId, watch ? 'changed' : 'added');
    if (!a) return;
    const date = props.find((p) => p.type === 'date');
    const actions = date ? [{ type: 'set' as const, prop: date.id, value: { mode: 'today' as const } }] : [];
    let to: string | boolean | null = null;
    if (watch?.type === 'checkbox') to = true;
    else if (watch?.type === 'status') to = options(watch).find((o) => o.group === 'done')?.id ?? null;
    else if (watch) to = options(watch).at(-1)?.id ?? null;
    const trigger: AutoTrigger = watch ? { kind: 'changed', prop: watch.id, op: watch.type === 'multiSelect' ? 'added' : 'is', value: to } : { kind: 'added' };
    databases.updateAutomation(dbId, a.id, { config: { ...a.config, triggers: [trigger], actions } });
    open = null;
    const live = databases.automations(dbId).find((x) => x.id === a.id);
    if (live) edit(live);
  }

  // ------------------------------------------------------------ triggers

  function setTriggers(next: AutoTrigger[]) {
    if (draft) draft.config.triggers = next;
  }

  function triggerKey(x: AutoTrigger): string {
    return x.kind === 'changed' ? `p:${x.prop ?? ''}` : x.kind;
  }

  function changeTrigger(i: number, key: string) {
    let next: AutoTrigger;
    if (key === 'added') next = { kind: 'added' };
    else if (key === 'schedule') next = { kind: 'schedule', every: 'weekday', time: '09:00', tz: here };
    else next = { kind: 'changed', prop: key.slice(2) || null, op: 'edited' };
    // A schedule stands alone.
    setTriggers(next.kind === 'schedule' ? [next] : triggers.map((x, j) => (j === i ? next : x)).filter((x) => x.kind !== 'schedule'));
  }

  function patchTrigger(i: number, patch: Partial<AutoTrigger>) {
    setTriggers(triggers.map((x, j) => (j === i ? ({ ...x, ...patch } as AutoTrigger) : x)));
  }

  const OP_LABELS: Record<ChangeOp, TextKey> = {
    edited: 'automate.op.edited',
    is: 'automate.op.is',
    contains: 'automate.op.contains',
    added: 'automate.op.added',
    removed: 'automate.op.removed',
  };

  /** Values a trigger can ask for: a property's choices (or none, for text and numbers, typed instead). */
  function valueChoices(p: Property): { key: string; label: string }[] | null {
    if (p.type === 'checkbox')
      return [
        { key: 'true', label: t('dbAuto.automations.isChecked') },
        { key: 'false', label: t('dbAuto.automations.isUnchecked') },
      ];
    if (p.type === 'select' || p.type === 'status' || p.type === 'multiSelect') return options(p).map((o) => ({ key: o.id, label: o.name }));
    if (p.type === 'relation' && p.config.database) return databases.rowsOf(p.config.database).slice(0, 200).map((r) => ({ key: r.id, label: databases.title(r) || t('common.untitled') }));
    return null;
  }

  // ------------------------------------------------------------ runs

  async function runNow() {
    if (!draft) return;
    if (dirty) save();
    const r = await automate.runNow(dbId, draft.id, scheduled ? null : testRow || null);
    if (r) ui.toast(r.status === 'ok' ? t('automate.ui.ranOk') : t('automate.ui.ranFailed', { reason: r.error ?? '' }));
    tab = 'history';
    await loadRuns();
  }

  const causeLabel: Record<AutomationRun['trigger'], TextKey> = {
    added: 'automate.cause.added',
    changed: 'automate.cause.changed',
    schedule: 'automate.cause.schedule',
    manual: 'automate.cause.manual',
  };
</script>

<div class="ap">
  <div class="head">
    <Icon name="bolt" size={15} />
    <div>
      <h3>{t('dbAuto.automations.title')}</h3>
      <p>{t('automate.ui.intro')}</p>
    </div>
  </div>

  {#each rules as a (a.id)}
    <div class="rule" class:off={a.config.off} class:open={open === a.id} class:paused={!!a.config.paused}>
      <div class="rule-top">
        <button class="summary" onclick={() => edit(a)} aria-expanded={open === a.id}>
          <Icon name="chevron-right" size={12} stroke={2.2} />
          <span>{#if a.name.trim()}<b>{a.name}</b> · {/if}{sentence(dbId, a)}</span>
        </button>
        <Switch on={!a.config.off} label={t('dbAuto.automations.turnOn')} onchange={() => databases.updateAutomation(dbId, a.id, { config: { ...a.config, off: !a.config.off } })} />
      </div>
      {#if a.config.paused}
        <div class="paused-bar" role="status">
          <Icon name="info" size={13} />
          <span class="grow">{t('automate.ui.pausedBecause', { reason: a.config.paused.reason })}</span>
          <button class="btn small raised" onclick={() => automate.resume(dbId, a.id)}>{t('automate.ui.resume')}</button>
        </div>
      {/if}
      {#if open === a.id && draft}
        <div class="editor">
          <Segmented
            label={t('automate.ui.view')}
            value={tab}
            options={[
              { value: 'edit', label: t('automate.ui.edit') },
              { value: 'history', label: t('automate.ui.history') },
            ]}
            onchange={(v) => (tab = v as 'edit' | 'history')}
          />

          {#if tab === 'edit'}
            <input class="pop-input small" bind:value={draft.name} placeholder={t('automate.ui.namePlaceholder')} aria-label={t('automate.ui.name')} />

            <div class="pop-head">{t('dbAuto.automations.when')}</div>
            {#each triggers as x, i (i)}
              <div class="trigger">
                <div class="line">
                  <select class="pop-input small" value={triggerKey(x)} onchange={(e) => changeTrigger(i, (e.currentTarget as HTMLSelectElement).value)} aria-label={t('dbAuto.automations.when')}>
                    <option value="added">{t('automate.ui.pageAdded')}</option>
                    <optgroup label={t('automate.ui.propertyEdited')}>
                      <option value="p:">{t('automate.ui.anyProperty')}</option>
                      {#each watchable as p (p.id)}<option value="p:{p.id}">{p.name}</option>{/each}
                    </optgroup>
                    <option value="schedule">{t('automate.ui.every')}</option>
                  </select>
                  {#if triggers.length > 1}<button class="icon-btn" onclick={() => setTriggers(triggers.filter((_, j) => j !== i))} aria-label={t('common.actions.remove')}><Icon name="x" size={12} /></button>{/if}
                </div>
                {#if x.kind === 'changed' && x.prop}
                  {@const p = databases.prop(dbId, x.prop)}
                  {#if p}
                    <div class="line">
                      <select class="pop-input small" value={x.op} onchange={(e) => patchTrigger(i, { op: (e.currentTarget as HTMLSelectElement).value as ChangeOp, value: null })} aria-label={t('automate.ui.how')}>
                        {#each changeOps(p) as op (op)}<option value={op}>{t(OP_LABELS[op])}</option>{/each}
                      </select>
                      {#if x.op !== 'edited'}
                        {@const choices = valueChoices(p)}
                        {#if choices}
                          <select
                            class="pop-input small"
                            value={x.value === null || x.value === undefined ? '' : String(x.value)}
                            onchange={(e) => {
                              const v = (e.currentTarget as HTMLSelectElement).value;
                              patchTrigger(i, { value: p.type === 'checkbox' ? v === 'true' : v || null });
                            }}
                            aria-label={t('automate.ui.value')}
                          >
                            {#if p.type !== 'checkbox'}<option value="">{x.op === 'is' ? t('automate.ui.emptyValue') : t('automate.ui.anyValue')}</option>{/if}
                            {#each choices as c (c.key)}<option value={c.key}>{c.label}</option>{/each}
                          </select>
                        {:else}
                          <input
                            class="pop-input small"
                            type={p.type === 'number' ? 'number' : p.type === 'date' ? 'date' : 'text'}
                            value={x.value === null || x.value === undefined ? '' : String(x.value)}
                            oninput={(e) => {
                              const v = (e.currentTarget as HTMLInputElement).value;
                              patchTrigger(i, { value: p.type === 'number' ? (v === '' ? null : Number(v)) : v });
                            }}
                            aria-label={t('automate.ui.value')}
                          />
                        {/if}
                      {/if}
                    </div>
                  {/if}
                {:else if x.kind === 'schedule'}
                  <div class="line">
                    <select class="pop-input small" value={x.every} onchange={(e) => patchTrigger(i, { every: (e.currentTarget as HTMLSelectElement).value as 'day' })} aria-label={t('automate.ui.frequency')}>
                      <option value="day">{t('automate.ui.daily')}</option>
                      <option value="weekday">{t('automate.ui.weekdays')}</option>
                      <option value="week">{t('automate.ui.weekly')}</option>
                      <option value="month">{t('automate.ui.monthly')}</option>
                    </select>
                    <input class="pop-input small time" type="time" value={x.time} oninput={(e) => patchTrigger(i, { time: (e.currentTarget as HTMLInputElement).value })} aria-label={t('automate.ui.time')} />
                  </div>
                  {#if x.every === 'week'}
                    <div class="days" role="group" aria-label={t('automate.ui.onDays')}>
                      {#each WEEKDAYS as d (d)}
                        {@const on = (x.days?.length ? x.days : [1]).includes(d)}
                        <button
                          class="day"
                          class:on
                          aria-pressed={on}
                          onclick={() => {
                            const cur = x.days?.length ? x.days : [1];
                            const next = on ? cur.filter((y) => y !== d) : [...cur, d].sort();
                            patchTrigger(i, { days: next.length ? next : cur });
                          }}>{weekdayName(d, 'short')}</button
                        >
                      {/each}
                    </div>
                  {:else if x.every === 'month'}
                    <label class="inline">{t('automate.ui.onDay')} <input class="pop-input small num" type="number" min="1" max="31" value={x.monthDay ?? 1} oninput={(e) => patchTrigger(i, { monthDay: Math.min(31, Math.max(1, Number((e.currentTarget as HTMLInputElement).value) || 1)) })} /></label>
                  {/if}
                  <select class="pop-input small" value={x.tz} onchange={(e) => patchTrigger(i, { tz: (e.currentTarget as HTMLSelectElement).value })} aria-label={t('automate.ui.timeZone')}>
                    {#if !validZone(x.tz)}<option value={x.tz}>{x.tz}</option>{/if}
                    {#each zones as z (z)}<option value={z}>{z}</option>{/each}
                  </select>
                  <div class="line">
                    <label class="inline">{t('automate.ui.from')} <input class="pop-input small" type="date" value={x.start ?? ''} oninput={(e) => patchTrigger(i, { start: (e.currentTarget as HTMLInputElement).value || null })} /></label>
                    <label class="inline">{t('automate.ui.until')} <input class="pop-input small" type="date" value={x.end ?? ''} oninput={(e) => patchTrigger(i, { end: (e.currentTarget as HTMLInputElement).value || null })} /></label>
                  </div>
                  <p class="note">{t('automate.ui.whileOpen')}</p>
                {/if}
              </div>
            {/each}
            {#if !scheduled}
              <div class="line">
                <button class="pop-item add" onclick={() => setTriggers([...triggers, { kind: 'changed', prop: null, op: 'edited' }])}><Icon name="plus" size={13} /><span class="grow">{t('automate.ui.addTrigger')}</span></button>
              </div>
              {#if triggers.length > 1}
                <Segmented
                  label={t('automate.ui.match')}
                  value={draft.config.match ?? 'any'}
                  options={[
                    { value: 'any', label: t('automate.ui.anyOf') },
                    { value: 'all', label: t('automate.ui.allOf') },
                  ]}
                  onchange={(v) => draft && (draft.config.match = v as 'any' | 'all')}
                />
                {#if draft.config.match === 'all'}<p class="note">{t('automate.ui.allWindow')}</p>{/if}
              {/if}

              <details open={!!rulesOf(conditionTree(draft)).length}>
                <summary class="pop-head">{t('automate.ui.onlyIf')}</summary>
                <Filters
                  db={dbId}
                  filter={conditionTree(draft)}
                  onchange={(filter) => {
                    if (!draft) return;
                    draft.config.condition = filter;
                    delete draft.config.conditions;
                    delete draft.config.conditionMatch;
                  }}
                />
              </details>
            {/if}

            <div class="pop-head">{t('dbAuto.automations.then')}</div>
            <ActionList {dbId} actions={draft.config.actions ?? []} {scheduled} onchange={(actions) => draft && (draft.config.actions = actions)} />

            {#if problems.length}
              <ul class="problems" role="alert">
                {#each problems as p (p)}<li><Icon name="info" size={12} />{p}</li>{/each}
              </ul>
            {/if}

            <div class="buttons">
              <button class="btn small primary" disabled={!!problems.length || !dirty} onclick={save}>{t('automate.ui.save')}</button>
              <button class="btn small raised" onclick={cancel}>{dirty ? t('automate.ui.discard') : t('automate.ui.close')}</button>
            </div>

            <div class="pop-sep"></div>
            <div class="line test">
              {#if !scheduled}
                <select class="pop-input small" bind:value={testRow} aria-label={t('automate.ui.testPage')}>
                  {#each databases.rowsOf(dbId) as r (r.id)}<option value={r.id}>{databases.title(r) || t('common.untitled')}</option>{/each}
                </select>
              {/if}
              <button class="btn small raised" disabled={!!problems.length || (!scheduled && !testRow)} onclick={runNow}><Icon name="bolt" size={12} /> {t('automate.ui.runNow')}</button>
            </div>
            <button class="pop-item danger" onclick={() => draft && void databases.deleteAutomation(dbId, draft.id).then(cancel)}><Icon name="trash" size={14} /><span class="grow">{t('dbAuto.automations.delete')}</span></button>
          {:else}
            <div class="runs">
              {#each runs as r (r.id)}
                <div class="run" class:failed={r.status === 'failed'}>
                  <button class="run-top" onclick={() => (shown = shown === r.id ? null : r.id)} aria-expanded={shown === r.id}>
                    <Icon name={r.status === 'ok' ? 'check-circle' : 'info'} size={13} />
                    <span class="grow">{formatTimestamp(r.startedAt)} · {t(causeLabel[r.trigger])}{r.pageId && store.byId.get(r.pageId) ? ` · ${store.byId.get(r.pageId)?.title || t('common.untitled')}` : ''}</span>
                    <span class="status">{r.status === 'ok' ? t('automate.ui.ok') : t('automate.ui.failed')}</span>
                  </button>
                  {#if r.error}<p class="err">{r.error}</p>{/if}
                  {#if shown === r.id}
                    <ol class="steps">
                      {#each r.steps as s, k (k)}
                        <li class:bad={!s.ok}>
                          {s.text}{#if s.error}: {s.error}{/if}
                          {#if s.sent !== undefined}<pre>{JSON.stringify(s.sent, null, 2)}</pre>{/if}
                          {#if s.reply}<pre>{s.status} {s.reply}</pre>{/if}
                        </li>
                      {/each}
                    </ol>
                  {/if}
                </div>
              {:else}
                <p class="empty">{t('automate.ui.noRuns')}</p>
              {/each}
            </div>
          {/if}
        </div>
      {/if}
    </div>
  {:else}
    <p class="empty">{t('dbAuto.automations.empty')}</p>
  {/each}

  <button class="pop-item new" onclick={add}><Icon name="plus" size={14} /><span class="grow">{t('dbAuto.automations.new')}</span></button>
  <p class="note foot">{t('automate.ui.guard')}</p>
</div>

<style>
  .ap {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .head {
    display: flex;
    gap: 10px;
    padding: 6px 8px 4px;
  }
  .head :global(.icon) {
    margin-top: 2px;
    color: var(--text-2);
  }
  h3 {
    margin: 0;
    font-size: var(--fs-body-ui);
    font-weight: var(--fw-650);
  }
  .head p {
    margin: 2px 0 0;
    font-size: var(--fs-footnote);
    line-height: 1.4;
    color: var(--text-3);
  }
  .rule {
    border-radius: var(--r-md);
    box-shadow: inset 0 0 0 1px var(--separator);
  }
  .rule-top {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 8px 4px 4px;
  }
  .summary {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: flex-start;
    gap: 6px;
    padding: 6px;
    /* Concentric: the rule's radius less its 4px padding. */
    border-radius: max(0px, calc(var(--r-md) - 4px));
    font-size: var(--fs-ui);
    line-height: 1.4;
    color: var(--text);
    text-align: left;
  }
  .summary:hover {
    background: var(--fill);
  }
  .summary :global(.icon) {
    flex: none;
    margin-top: 3px;
    color: var(--text-3);
    transition: transform var(--dur-fast) var(--ease);
  }
  .rule.open .summary :global(.icon) {
    transform: rotate(90deg);
  }
  .rule.off .summary span {
    color: var(--text-3);
  }
  .paused-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0 8px 6px;
    padding: 6px 8px;
    border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--red, #d33) 12%, transparent);
    font-size: var(--fs-footnote);
    line-height: 1.4;
  }
  .editor {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 0 10px 8px;
  }
  .trigger {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px;
    border-radius: var(--r-sm);
    background: var(--fill);
  }
  .line {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
  }
  .line > select,
  .line > input {
    flex: 1;
    min-width: 0;
  }
  .time {
    flex: 0 0 110px !important;
  }
  .num {
    width: 64px;
  }
  .inline {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: var(--fs-footnote);
    color: var(--text-2);
  }
  .days {
    display: flex;
    gap: 3px;
  }
  .day {
    flex: 1;
    padding: 3px 0;
    border-radius: var(--r-sm);
    font-size: var(--fs-footnote);
    box-shadow: inset 0 0 0 1px var(--separator);
  }
  .day.on {
    background: var(--accent);
    color: var(--on-accent, #fff);
  }
  .icon-btn {
    flex: none;
    width: 24px;
    height: 24px;
  }
  details summary {
    cursor: default;
  }
  .problems {
    margin: 0;
    padding: 6px 8px;
    list-style: none;
    border-radius: var(--r-sm);
    background: color-mix(in srgb, var(--red, #d33) 10%, transparent);
    font-size: var(--fs-footnote);
    line-height: 1.5;
  }
  .problems li {
    display: flex;
    gap: 6px;
    align-items: baseline;
  }
  .buttons {
    display: flex;
    gap: 6px;
  }
  .test select {
    flex: 1;
  }
  .runs {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .run {
    border-radius: var(--r-sm);
    background: var(--fill);
  }
  .run-top {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    padding: 6px 8px;
    font-size: var(--fs-footnote);
    text-align: left;
  }
  .run.failed .status,
  .err,
  .steps .bad {
    color: var(--red, #c33);
  }
  .err {
    margin: 0 8px 6px;
    font-size: var(--fs-footnote);
  }
  .steps {
    margin: 0 8px 8px 24px;
    padding: 0;
    font-size: var(--fs-footnote);
    line-height: 1.5;
  }
  pre {
    max-height: 160px;
    overflow: auto;
    margin: 4px 0;
    padding: 6px;
    border-radius: var(--r-sm);
    background: var(--bg);
    font-size: 11px;
    white-space: pre-wrap;
    word-break: break-all;
  }
  .note {
    margin: 0;
    font-size: var(--fs-footnote);
    line-height: 1.4;
    color: var(--text-3);
  }
  .foot {
    padding: 0 8px 4px;
  }
  .empty {
    margin: 4px 8px;
    font-size: var(--fs-footnote);
    line-height: 1.4;
    color: var(--text-3);
  }
  .new,
  .add {
    color: var(--text-2);
  }
  .grow {
    flex: 1;
  }
</style>
