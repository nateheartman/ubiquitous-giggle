<script lang="ts">
  /**
   * Notifications automations sent (and the ones saying a rule paused),
   * newest first. Clicking one opens the page it's about. All of them live
   * on this computer (the inbox table).
   */
  import Icon from './Icon.svelte';
  import { automate } from '../automate.svelte';
  import { store } from '../store.svelte';
  import { formatTimestamp } from '../db/schema';
  import { t } from '../i18n';

  let { onclose }: { onclose: () => void } = $props();

  function open(pageId: string | null) {
    if (pageId && store.byId.get(pageId)) store.open(pageId);
    onclose();
  }

  $effect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onclose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
</script>

<button class="scrim" aria-label={t('automate.inbox.close')} onclick={onclose}></button>
<div class="inbox" role="dialog" aria-label={t('automate.inbox.title')}>
  <div class="top">
    <h3>{t('automate.inbox.title')}</h3>
    <button class="btn small" disabled={!automate.unread} onclick={() => void automate.readAll()}>{t('automate.inbox.readAll')}</button>
    <button class="btn small" disabled={!automate.inbox.length} onclick={() => void automate.clearInbox()}>{t('automate.inbox.clear')}</button>
  </div>
  <div class="list">
    {#each automate.inbox as n (n.id)}
      <button class="item" class:unread={!n.readAt} onclick={() => open(n.pageId)}>
        <Icon name="bolt" size={13} />
        <span class="text">
          <b>{n.title}</b>
          {#if n.body}<span class="body">{n.body}</span>{/if}
          <small>{formatTimestamp(n.createdAt)}</small>
        </span>
      </button>
    {:else}
      <p class="empty">{t('automate.inbox.empty')}</p>
    {/each}
  </div>
</div>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 70;
    background: transparent;
    cursor: default;
  }
  .inbox {
    position: fixed;
    top: 46px;
    left: 12px;
    z-index: 71;
    width: min(360px, calc(100vw - 24px));
    max-height: min(480px, calc(100vh - 80px));
    display: flex;
    flex-direction: column;
    border-radius: var(--r-lg, 10px);
    background: var(--bg-elevated, var(--bg));
    box-shadow: var(--shadow-pop, 0 8px 30px rgb(0 0 0 / 0.2));
  }
  .top {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 10px 12px 6px;
  }
  h3 {
    flex: 1;
    margin: 0;
    font-size: var(--fs-body-ui);
  }
  .list {
    overflow: auto;
    padding: 4px;
  }
  .item {
    display: flex;
    gap: 8px;
    width: 100%;
    padding: 8px;
    border-radius: var(--r-sm);
    text-align: left;
    font-size: var(--fs-ui);
  }
  .item:hover {
    background: var(--fill);
  }
  .item :global(.icon) {
    flex: none;
    margin-top: 2px;
    color: var(--text-3);
  }
  .item.unread :global(.icon) {
    color: var(--accent);
  }
  .text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .item:not(.unread) b {
    font-weight: var(--fw-500, 500);
  }
  .body {
    color: var(--text-2);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  small {
    color: var(--text-3);
    font-size: var(--fs-footnote);
  }
  .empty {
    margin: 8px;
    font-size: var(--fs-footnote);
    color: var(--text-3);
  }
</style>
