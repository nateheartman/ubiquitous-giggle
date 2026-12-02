<script lang="ts">
  /**
   * Action text (a title, a message, a value) with @ mentions and ∑
   * formulas: the buttons insert {Property}, {@today}, {$Variable}, {=…}
   * at the cursor, the way they're stored. Text stays plain to type in.
   */
  import Icon from '../../components/Icon.svelte';
  import { databases } from '../../databases.svelte';
  import { t } from '../../i18n';

  let {
    value,
    onchange,
    triggerDb,
    vars = [],
    formulas = true,
    multiline = false,
    label,
    placeholder = '',
  }: {
    value: string;
    onchange: (text: string) => void;
    /** The trigger page's database (null for a scheduled rule: it has no trigger page). */
    triggerDb: string | null;
    /** Variables defined by earlier actions. */
    vars?: string[];
    /** Slack messages can't have formulas. */
    formulas?: boolean;
    multiline?: boolean;
    label: string;
    placeholder?: string;
  } = $props();

  let field = $state<HTMLInputElement | HTMLTextAreaElement | null>(null);
  let menu = $state<'mention' | 'formula' | null>(null);
  let formula = $state('');

  const fields = $derived(triggerDb ? databases.visibleProps(triggerDb).filter((p) => p.type !== 'button') : []);

  /** Puts `text` at the cursor (or the end), `back` characters before its end. */
  function insert(text: string) {
    const el = field;
    const at = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? at;
    const next = value.slice(0, at) + text + value.slice(end);
    onchange(next);
    menu = null;
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + text.length, at + text.length);
    });
  }
</script>

<div class="tf">
  <div class="row">
    {#if multiline}
      <textarea bind:this={field} class="pop-input small" rows="3" {value} {placeholder} aria-label={label} oninput={(e) => onchange((e.currentTarget as HTMLTextAreaElement).value)}></textarea>
    {:else}
      <input bind:this={field} class="pop-input small" {value} {placeholder} aria-label={label} oninput={(e) => onchange((e.currentTarget as HTMLInputElement).value)} />
    {/if}
    <button class="icon-btn" class:on={menu === 'mention'} onclick={() => (menu = menu === 'mention' ? null : 'mention')} aria-label={t('automate.ui.mention')} data-tip={t('automate.ui.mention')}><Icon name="at" size={13} /></button>
    {#if formulas}
      <button class="icon-btn" class:on={menu === 'formula'} onclick={() => (menu = menu === 'formula' ? null : 'formula')} aria-label={t('automate.ui.formula')} data-tip={t('automate.ui.formula')}><Icon name="sigma" size={13} /></button>
    {/if}
  </div>
  {#if menu === 'mention'}
    <div class="menu" role="menu">
      {#if fields.length}
        <div class="sub">{t('automate.ui.triggerPage')}</div>
        {#each fields as p (p.id)}
          <button class="pop-item" role="menuitem" onclick={() => insert(`{${p.name}}`)}><span class="grow">{t('automate.ui.triggerPageProperty', { property: p.name })}</span></button>
        {/each}
      {/if}
      <div class="sub">{t('automate.ui.dates')}</div>
      <button class="pop-item" role="menuitem" onclick={() => insert('{@today}')}><span class="grow">{t('common.today')}</span></button>
      <button class="pop-item" role="menuitem" onclick={() => insert('{@now}')}><span class="grow">{t('automate.ui.now')}</span></button>
      {#if vars.length}
        <div class="sub">{t('automate.ui.variables')}</div>
        {#each vars as v (v)}<button class="pop-item" role="menuitem" onclick={() => insert(`{$${v}}`)}><span class="grow">{v}</span></button>{/each}
      {/if}
    </div>
  {:else if menu === 'formula'}
    <div class="menu">
      <input class="pop-input small mono" bind:value={formula} placeholder={'prop("Due").dateBetween(now(), "days")'} aria-label={t('automate.ui.formulaText')} onkeydown={(e) => e.key === 'Enter' && formula.trim() && insert(`{=${formula.trim()}}`)} />
      <p class="hint">{t('automate.ui.formulaHint')}</p>
      <button class="pop-item" disabled={!formula.trim()} onclick={() => insert(`{=${formula.trim()}}`)}><Icon name="plus" size={13} /><span class="grow">{t('automate.ui.insertFormula')}</span></button>
    </div>
  {/if}
</div>

<style>
  .tf {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .row {
    display: flex;
    align-items: flex-start;
    gap: 4px;
  }
  .row input,
  .row textarea {
    flex: 1;
    min-width: 0;
  }
  textarea {
    resize: vertical;
    font: inherit;
  }
  .icon-btn {
    flex: none;
    width: 24px;
    height: 24px;
  }
  .icon-btn.on {
    background: var(--fill-2, var(--fill));
  }
  .menu {
    display: flex;
    flex-direction: column;
    padding: 4px;
    border-radius: var(--r-sm);
    box-shadow: inset 0 0 0 1px var(--separator);
    max-height: 220px;
    overflow: auto;
  }
  .sub {
    padding: 4px 8px 2px;
    font-size: var(--fs-footnote);
    color: var(--text-3);
  }
  .mono {
    font-family: var(--font-mono, monospace);
  }
  .hint {
    margin: 2px 4px;
    font-size: var(--fs-footnote);
    color: var(--text-3);
  }
</style>
