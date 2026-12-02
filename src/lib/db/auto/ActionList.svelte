<script lang="ts">
  /**
   * An automation's actions, run top to bottom: edit property, add page to,
   * edit pages in, send notification, send mail, send webhook, send Slack
   * notification, define variables. Variables defined by an action are
   * offered to the ones after it.
   */
  import Icon from '../../components/Icon.svelte';
  import CellsEditor from './CellsEditor.svelte';
  import Filters from './Filters.svelte';
  import Recipients from './Recipients.svelte';
  import TextField from './TextField.svelte';
  import ValuePicker from './ValuePicker.svelte';
  import { databases } from '../../databases.svelte';
  import { automate, AUTO_SET_TYPES } from '../../automate.svelte';
  import { firstValue } from './values';
  import { t, type TextKey } from '../../i18n';
  import { toTree } from '../filter-tree';
  import { queryTree, targetTree } from '../automation';
  import type { DbAction } from '../../types';

  let {
    dbId,
    actions,
    onchange,
    scheduled,
  }: {
    dbId: string;
    actions: DbAction[];
    onchange: (actions: DbAction[]) => void;
    /** A scheduled rule has no trigger page. */
    scheduled: boolean;
  } = $props();

  const triggerDb = $derived(scheduled ? null : dbId);
  const settable = $derived(databases.visibleProps(dbId).filter((p) => AUTO_SET_TYPES.has(p.type)));

  const KINDS: { type: DbAction['type']; key: TextKey; icon: string }[] = [
    { type: 'set', key: 'automate.action.set', icon: 'pencil' },
    { type: 'add', key: 'automate.action.add', icon: 'page-plus' },
    { type: 'edit', key: 'automate.action.edit', icon: 'layers' },
    { type: 'notify', key: 'automate.action.notify', icon: 'inbox' },
    { type: 'mail', key: 'automate.action.mail', icon: 'mail' },
    { type: 'webhook', key: 'automate.action.webhook', icon: 'link' },
    { type: 'slack', key: 'automate.action.slack', icon: 'hash' },
    { type: 'vars', key: 'automate.action.vars', icon: 'function' },
  ];

  /** Variables defined before action `i`. */
  function varsBefore(i: number): string[] {
    return actions.slice(0, i).flatMap((a) => (a.type === 'vars' ? a.vars.map((v) => v.name).filter(Boolean) : []));
  }

  function fresh(type: DbAction['type'], i: number): DbAction {
    const other = databases.list.find((d) => d.id !== dbId)?.id ?? dbId;
    switch (type) {
      case 'set': {
        const p = settable.find((x) => x.type !== 'title') ?? settable[0];
        return { type: 'set', prop: p?.id ?? '', value: firstValue(p, triggerDb) };
      }
      case 'add':
        return { type: 'add', db: other, title: '', cells: [] };
      case 'edit': {
        const v = varsBefore(i).at(-1);
        return { type: 'edit', db: dbId, target: v ? { mode: 'var', name: v } : { mode: 'filter', filter: toTree() }, sets: [] };
      }
      case 'notify':
        return { type: 'notify', to: [], message: scheduled ? '' : '{Name}' };
      case 'mail':
        return { type: 'mail', to: [], subject: '', message: '' };
      case 'webhook':
        return { type: 'webhook', url: '' };
      case 'slack':
        return { type: 'slack', message: '' };
      case 'vars':
        return { type: 'vars', vars: [{ name: `Variable${varsBefore(i).length + 1}`, formula: '' }] };
      case 'open':
        return { type: 'open' };
      case 'url':
        return { type: 'url', url: '' };
    }
  }

  function update(i: number, a: DbAction) {
    onchange(actions.map((x, j) => (j === i ? a : x)));
  }

  function move(i: number, by: number) {
    const j = i + by;
    if (j < 0 || j >= actions.length) return;
    const next = [...actions];
    [next[i], next[j]] = [next[j], next[i]];
    onchange(next);
  }

  const dbTitle = (id: string) => databases.list.find((d) => d.id === id)?.title || t('common.untitled');
</script>

<div class="al">
  {#each actions as a, i (i)}
    {@const vars = varsBefore(i)}
    <div class="action" data-type={a.type}>
      <div class="head">
        <span class="n">{i + 1}</span>
        <select class="pop-input small kind" value={a.type} onchange={(e) => update(i, fresh((e.currentTarget as HTMLSelectElement).value as DbAction['type'], i))} aria-label={t('dbAuto.actions.action')}>
          {#each KINDS as k (k.type)}<option value={k.type} disabled={k.type === 'set' && scheduled}>{t(k.key)}</option>{/each}
          {#if a.type === 'open'}<option value="open">{t('dbAuto.actions.type.open')}</option>{/if}
          {#if a.type === 'url'}<option value="url">{t('dbAuto.actions.type.url')}</option>{/if}
        </select>
        <button class="icon-btn" disabled={i === 0} onclick={() => move(i, -1)} aria-label={t('automate.ui.moveUp')}><Icon name="arrow-up" size={12} /></button>
        <button class="icon-btn" disabled={i === actions.length - 1} onclick={() => move(i, 1)} aria-label={t('automate.ui.moveDown')}><Icon name="arrow-down" size={12} /></button>
        <button class="icon-btn" onclick={() => onchange(actions.filter((_, j) => j !== i))} aria-label={t('dbAuto.actions.remove')}><Icon name="x" size={13} /></button>
      </div>

      {#if a.type === 'set'}
        {@const p = databases.prop(dbId, a.prop)}
        <div class="line">
          <select class="pop-input small prop" value={a.prop} onchange={(e) => update(i, { type: 'set', prop: (e.currentTarget as HTMLSelectElement).value, value: firstValue(databases.prop(dbId, (e.currentTarget as HTMLSelectElement).value), triggerDb) })} aria-label={t('dbAuto.actions.property')}>
            {#if !p}<option value={a.prop}>{t('automate.ui.deletedProperty')}</option>{/if}
            {#each settable as q (q.id)}<option value={q.id}>{q.name}</option>{/each}
          </select>
          {#if p}<ValuePicker prop={p} value={a.value} onchange={(value) => update(i, { ...a, value })} {triggerDb} {vars} />{/if}
        </div>
      {:else if a.type === 'add'}
        <select class="pop-input small" value={a.db} onchange={(e) => update(i, { ...a, db: (e.currentTarget as HTMLSelectElement).value, link: null, cells: [] })} aria-label={t('dbAuto.actions.database')}>
          {#each databases.list as d (d.id)}<option value={d.id}>{d.title || t('common.untitled')}</option>{/each}
        </select>
        <TextField value={a.title ?? ''} onchange={(title) => update(i, { ...a, title })} {triggerDb} {vars} label={t('dbAuto.actions.title')} placeholder={t('automate.ui.pageTitle')} />
        <CellsEditor db={a.db} cells={a.cells ?? []} onchange={(cells) => update(i, { ...a, cells })} {triggerDb} {vars} addLabel={t('automate.ui.setProperty')} />
      {:else if a.type === 'edit'}
        {@const target = a.target}
        <select class="pop-input small" value={a.db} onchange={(e) => update(i, { ...a, db: (e.currentTarget as HTMLSelectElement).value, sets: [], target: target.mode === 'filter' ? { mode: 'filter', filter: toTree() } : target })} aria-label={t('dbAuto.actions.database')}>
          {#each databases.list as d (d.id)}<option value={d.id}>{d.title || t('common.untitled')}</option>{/each}
        </select>
        <select
          class="pop-input small"
          value={target.mode === 'var' ? `$${target.name}` : 'filter'}
          onchange={(e) => {
            const v = (e.currentTarget as HTMLSelectElement).value;
            update(i, { ...a, target: v === 'filter' ? { mode: 'filter', filter: toTree() } : { mode: 'var', name: v.slice(1) } });
          }}
          aria-label={t('automate.ui.whichPages')}
        >
          <option value="filter">{t('automate.ui.pagesMatching', { database: dbTitle(a.db) })}</option>
          {#each vars as v (v)}<option value={`$${v}`}>{t('automate.ui.pagesInVariable', { name: v })}</option>{/each}
          {#if target.mode === 'var' && !vars.includes(target.name)}<option value={`$${target.name}`}>{t('automate.ui.pagesInVariable', { name: target.name })}</option>{/if}
        </select>
        {#if target.mode === 'filter'}
          <Filters db={a.db} filter={targetTree(target)} onchange={(filter) => update(i, { ...a, target: { mode: 'filter', filter } })} />
        {/if}
        <CellsEditor db={a.db} cells={a.sets} onchange={(sets) => update(i, { ...a, sets })} {triggerDb} {vars} addLabel={t('automate.ui.editProperty')} />
      {:else if a.type === 'notify'}
        <Recipients to={a.to} onchange={(to) => update(i, { ...a, to })} {triggerDb} label={t('automate.ui.notifyWho')} />
        <TextField value={a.message} onchange={(message) => update(i, { ...a, message })} {triggerDb} {vars} multiline label={t('automate.ui.message')} placeholder={t('automate.ui.messagePlaceholder')} />
      {:else if a.type === 'mail'}
        <div class="sub">{t('automate.ui.to')}</div>
        <Recipients to={a.to} onchange={(to) => update(i, { ...a, to })} {triggerDb} emails label={t('automate.ui.to')} />
        <details>
          <summary>{t('automate.ui.ccBcc')}</summary>
          <div class="sub">Cc</div>
          <Recipients to={a.cc ?? []} onchange={(cc) => update(i, { ...a, cc })} {triggerDb} emails label="Cc" />
          <div class="sub">Bcc</div>
          <Recipients to={a.bcc ?? []} onchange={(bcc) => update(i, { ...a, bcc })} {triggerDb} emails label="Bcc" />
          <input class="pop-input small" type="email" value={a.replyTo ?? ''} placeholder={t('automate.ui.replyTo')} aria-label={t('automate.ui.replyTo')} oninput={(e) => update(i, { ...a, replyTo: (e.currentTarget as HTMLInputElement).value })} />
        </details>
        <TextField value={a.subject} onchange={(subject) => update(i, { ...a, subject })} {triggerDb} {vars} label={t('automate.ui.subject')} placeholder={t('automate.ui.subject')} />
        <TextField value={a.message} onchange={(message) => update(i, { ...a, message })} {triggerDb} {vars} multiline label={t('automate.ui.message')} placeholder={t('automate.ui.message')} />
        <p class="note">{t('automate.ui.mailNote')}</p>
      {:else if a.type === 'webhook'}
        <input class="pop-input small" value={a.url} placeholder="https://example.com/hook" aria-label={t('automate.ui.webhookUrl')} oninput={(e) => update(i, { ...a, url: (e.currentTarget as HTMLInputElement).value })} />
        <p class="note">{t('automate.ui.webhookNote')}</p>
      {:else if a.type === 'slack'}
        <TextField value={a.message} onchange={(message) => update(i, { ...a, message })} {triggerDb} {vars} formulas={false} multiline label={t('automate.ui.message')} placeholder={t('automate.ui.message')} />
        <p class="note">{automate.settings.slackUrl ? t('automate.ui.slackNote') : t('automate.ui.slackMissing')}</p>
      {:else if a.type === 'vars'}
        {#each a.vars as v, k (k)}
          {@const before = [...vars, ...a.vars.slice(0, k).map((x) => x.name)]}
          <div class="var">
            <div class="line">
              <input class="pop-input small name" value={v.name} aria-label={t('automate.ui.variableName')} oninput={(e) => update(i, { ...a, vars: a.vars.map((x, j) => (j === k ? { ...x, name: (e.currentTarget as HTMLInputElement).value } : x)) })} />
              <select
                class="pop-input small"
                value={v.query ? 'query' : /^prop\("[^"]*"\)$/.test(v.formula) ? `p:${v.formula}` : 'formula'}
                onchange={(e) => {
                  const k2 = (e.currentTarget as HTMLSelectElement).value;
                  const next = k2 === 'query' ? { name: v.name, formula: '', query: { db: dbId, filter: toTree() } } : k2 === 'formula' ? { name: v.name, formula: v.query ? '' : v.formula } : { name: v.name, formula: k2.slice(2) };
                  update(i, { ...a, vars: a.vars.map((x, j) => (j === k ? next : x)) });
                }}
                aria-label={t('automate.ui.variableValue')}
              >
                {#if triggerDb}
                  {#each databases.visibleProps(dbId).filter((p) => p.type !== 'button') as p (p.id)}<option value={`p:prop("${p.name}")`}>{t('automate.ui.triggerPageProperty', { property: p.name })}</option>{/each}
                {/if}
                <option value="query">{t('automate.ui.pagesFound')}</option>
                <option value="formula">{t('automate.ui.formulaValue')}</option>
              </select>
              <button class="icon-btn" onclick={() => update(i, { ...a, vars: a.vars.filter((_, j) => j !== k) })} aria-label={t('common.actions.remove')}><Icon name="x" size={12} /></button>
            </div>
            {#if v.query}
              {@const q = v.query}
              <select class="pop-input small" value={q.db} onchange={(e) => update(i, { ...a, vars: a.vars.map((x, j) => (j === k ? { ...x, query: { db: (e.currentTarget as HTMLSelectElement).value, filter: toTree() } } : x)) })} aria-label={t('dbAuto.actions.database')}>
                {#each databases.list as d (d.id)}<option value={d.id}>{d.title || t('common.untitled')}</option>{/each}
              </select>
              <Filters db={q.db} filter={queryTree(q)} onchange={(filter) => update(i, { ...a, vars: a.vars.map((x, j) => (j === k ? { ...x, query: { db: q.db, filter } } : x)) })} />
            {:else if !/^prop\("[^"]*"\)$/.test(v.formula) || !triggerDb}
              <input class="pop-input small mono" value={v.formula} placeholder={'prop("Sub-items").filter(current.prop("Done") == false)'} aria-label={t('automate.ui.formulaText')} oninput={(e) => update(i, { ...a, vars: a.vars.map((x, j) => (j === k ? { ...x, formula: (e.currentTarget as HTMLInputElement).value } : x)) })} />
            {/if}
            {#if before.length}<p class="note">{t('automate.ui.variablesSoFar', { names: before.join(', ') })}</p>{/if}
          </div>
        {/each}
        <button class="pop-item add" onclick={() => update(i, { ...a, vars: [...a.vars, { name: `Variable${vars.length + a.vars.length + 1}`, formula: '' }] })}><Icon name="plus" size={13} /><span class="grow">{t('automate.ui.addVariable')}</span></button>
      {:else if a.type === 'url'}
        <TextField value={a.url} onchange={(url) => update(i, { ...a, url })} {triggerDb} {vars} label={t('dbAuto.actions.link')} />
      {/if}
    </div>
  {/each}
  <select
    class="pop-input small add-action"
    value=""
    onchange={(e) => {
      const v = (e.currentTarget as HTMLSelectElement).value as DbAction['type'];
      if (v) onchange([...actions, fresh(v, actions.length)]);
      (e.currentTarget as HTMLSelectElement).value = '';
    }}
    aria-label={t('dbAuto.actions.add')}
  >
    <option value="">{t('dbAuto.actions.add')}</option>
    {#each KINDS as k (k.type)}<option value={k.type} disabled={k.type === 'set' && scheduled}>{t(k.key)}</option>{/each}
  </select>
</div>

<style>
  .al {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .action {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 8px;
    border-radius: var(--r-sm);
    background: var(--fill);
  }
  .head,
  .line {
    display: flex;
    align-items: flex-start;
    gap: 4px;
    min-width: 0;
  }
  .head .kind {
    flex: 1;
    font-weight: var(--fw-600);
  }
  .n {
    flex: none;
    width: 18px;
    padding-top: 4px;
    font-size: var(--fs-footnote);
    color: var(--text-3);
    text-align: center;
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
  .sub {
    font-size: var(--fs-footnote);
    color: var(--text-3);
  }
  .note {
    margin: 0;
    font-size: var(--fs-footnote);
    line-height: 1.4;
    color: var(--text-3);
  }
  details summary {
    cursor: default;
    font-size: var(--fs-footnote);
    color: var(--text-2);
  }
  details {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .var {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .var .name {
    flex: 0 0 34%;
    min-width: 0;
  }
  .var select {
    flex: 1;
    min-width: 0;
  }
  .mono {
    font-family: var(--font-mono, monospace);
  }
  .add {
    color: var(--text-2);
  }
</style>
