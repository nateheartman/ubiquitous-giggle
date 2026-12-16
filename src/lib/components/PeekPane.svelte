<script lang="ts">
  /**
   * The side peek: a database row's page sliding over the right of the page
   * area, with the database still there underneath. Its header opens the
   * page full, steps to the row above or below, and closes it; so do Esc
   * and a click anywhere else (a click on another row shows that row).
   */
  import { tick } from 'svelte';
  import Icon from './Icon.svelte';
  import PageView from './PageView.svelte';
  import DatabaseView from '../db/DatabaseView.svelte';
  import { cowork } from '../cowork.svelte';
  import { databases } from '../databases.svelte';
  import { t } from '../i18n';
  import { slideIn, slideOut } from '../motion';
  import { createPageLoader } from '../page-loader.svelte';
  import { paneSize } from '../pane-size';
  import { peek } from '../peek.svelte';
  import { prefs } from '../prefs.svelte';
  import { store } from '../store.svelte';
  import { ui } from '../ui.svelte';
  import type { Page } from '../types';

  let { areaWidth }: { areaWidth: number } = $props();

  let root = $state<HTMLElement>();
  let scroller = $state<HTMLDivElement>();
  let resizing = $state(false);

  const meta = $derived(peek.pageId ? store.byId.get(peek.pageId) : undefined);
  const showing = $derived(peek.duplicate ? null : (meta ?? null));
  const showingId = $derived(showing?.id);
  const showingKind = $derived(showing?.kind);
  const showingRoom = $derived(showing?.sharedRoom ?? null);

  const loader = createPageLoader(() => showingId, () => showingKind, () => showingRoom);
  // While the panel closes, the last page loaded stays: the editor saves it
  // as it goes, and the loader has already let go of it by then. Open, it's
  // always the loader's (a page kept from before would be an old copy).
  let kept = $state<Page | null>(null);
  $effect(() => {
    const loaded = loader.page;
    if (!loaded) return;
    kept = loaded;
    if (scroller) scroller.scrollTop = 0;
  });
  const page = $derived(peek.pageId ? loader.page : kept);

  const width = $derived(peek.width(areaWidth));

  // Opening it gives it the keyboard (unless a new row's title is about to take it),
  // without scrolling: it's still off to the right as it slides in, and a plain
  // focus() would scroll the whole page area sideways to reach it.
  $effect(() => {
    if (!root) return;
    void tick().then(() => {
      if (root && !root.contains(document.activeElement) && ui.focusTitle !== peek.pageId) root.focus({ preventScroll: true });
    });
  });

  /**
   * Esc closes the peek, unless something smaller is open and takes it
   * first: a menu, a pop-over, the slash menu, a dialog, or a field being
   * typed in. This listens before anything else (capture), because the
   * editor marks every Esc as handled, so "already handled" can't tell.
   */
  function onkeydown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !peek.pageId) return;
    if (ui.searchOpen || ui.settingsOpen || ui.menu) return;
    const target = e.target as Element | null;
    if (target?.closest?.('input, textarea, select, .popover')) return;
    if (document.querySelector('.suggest, .db-pop, [aria-modal="true"]')) return;
    e.preventDefault();
    e.stopPropagation();
    peek.close();
  }

  /** Floating things (menus, pop-overs, dialogs) and rows keep the peek open. */
  const KEEP = '.peek, [data-row-open], .popover, [role="menu"], [role="listbox"], [aria-modal="true"]';

  function onpointerdown(e: PointerEvent) {
    if (!peek.pageId) return;
    const target = e.target as Element | null;
    if (target?.closest?.(KEEP)) return;
    peek.returnFocus = null;
    peek.close();
  }

  function startResize(e: PointerEvent) {
    const edge = e.currentTarget as HTMLElement;
    const right = root!.getBoundingClientRect().right;
    edge.setPointerCapture(e.pointerId);
    resizing = true;
    const move = (ev: PointerEvent) => (prefs.peekWidth = Math.round(right - ev.clientX));
    const up = () => {
      resizing = false;
      prefs.peekWidth = peek.width(areaWidth);
      edge.removeEventListener('pointermove', move);
      edge.removeEventListener('pointerup', up);
    };
    edge.addEventListener('pointermove', move);
    edge.addEventListener('pointerup', up);
  }

  function nudge(e: KeyboardEvent) {
    if (e.key === 'ArrowLeft') prefs.peekWidth = peek.width(areaWidth) + 20;
    else if (e.key === 'ArrowRight') prefs.peekWidth = peek.width(areaWidth) - 20;
    else return;
    prefs.peekWidth = peek.width(areaWidth);
    e.preventDefault();
  }
</script>

<svelte:window onkeydowncapture={onkeydown} />
<svelte:document onpointerdowncapture={onpointerdown} />

{#if peek.pageId}
  <div
    class="peek"
    class:resizing
    bind:this={root}
    role="dialog"
    aria-modal="false"
    aria-label={meta?.title || t('common.untitled')}
    tabindex="-1"
    style:width="{width}px"
    in:slideIn
    out:slideOut={{ duration: peek.quiet ? 0 : 160 }}
  >
    <!-- A focusable separator is a resize control (arrow keys move it). -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div class="edge" role="separator" aria-orientation="vertical" aria-label={t('shell.peek.resize')} aria-valuenow={Math.round(width)} tabindex="0" onpointerdown={startResize} onkeydown={nudge}></div>
    <header class="peek-head">
      <button class="icon-btn expand" onclick={() => peek.expand()} data-tip={t('shell.peek.expand')} aria-label={t('shell.peek.expand')}><Icon name="expand" size={15} /></button>
      <span class="sep"></span>
      <button class="icon-btn prev" onclick={() => peek.prev()} disabled={!peek.hasPrev} data-tip={t('shell.peek.prev')} aria-label={t('shell.peek.prev')}><Icon name="chevron-up" size={15} /></button>
      <button class="icon-btn next" onclick={() => peek.next()} disabled={!peek.hasNext} data-tip={t('shell.peek.next')} aria-label={t('shell.peek.next')}><Icon name="chevron-down" size={15} /></button>
      <span class="grow"></span>
      <button class="icon-btn close" onclick={() => peek.close()} data-tip={t('shell.peek.close')} aria-label={t('shell.peek.close')}><Icon name="x" size={15} /></button>
    </header>
    <div class="peek-body" bind:this={scroller} use:paneSize>
      {#if peek.duplicate}
        <div class="dup">
          <p class="hint">{t('shell.peek.duplicate')}</p>
          <button class="btn raised small" onclick={() => peek.close()}>{t('shell.peek.close')}</button>
        </div>
      {:else if showing?.kind === 'database'}
        {#if databases.loaded}
          {#key showing.id}<DatabaseView id={showingId ?? ''} />{/key}
        {/if}
      {:else if showing && page && page.id === showing.id}
        {#key `${page.id}:${page.sharedRoom ?? ''}:${cowork.isLive(page.id)}`}<PageView {page} />{/key}
      {/if}
    </div>
  </div>
{/if}

<style>
  .peek {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 30;
    display: flex;
    flex-direction: column;
    min-width: 0;
    background: var(--bg);
    border-left: 1px solid var(--separator);
    box-shadow: -12px 0 32px -12px rgb(0 0 0 / 0.22);
    outline: none;
  }
  .peek.resizing {
    user-select: none;
  }
  .edge {
    position: absolute;
    top: 0;
    bottom: 0;
    left: -4px;
    width: 8px;
    cursor: col-resize;
    z-index: 1;
    outline: none;
  }
  .edge:focus-visible {
    background: var(--accent);
    opacity: 0.4;
  }
  .peek-head {
    display: flex;
    align-items: center;
    gap: 2px;
    height: 44px;
    flex: none;
    padding: 0 8px;
    border-bottom: 1px solid var(--separator);
  }
  .sep {
    width: 1px;
    height: 16px;
    margin: 0 6px;
    background: var(--separator);
  }
  .grow {
    flex: 1;
  }
  .peek-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
  }
  .dup {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 48px 24px;
    text-align: center;
  }
  .hint {
    margin: 0;
    font-size: var(--fs-footnote);
    color: var(--text-3);
  }
</style>
