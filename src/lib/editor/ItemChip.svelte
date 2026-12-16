<script lang="ts">
  /**
   * A link to a page, event or file inside a page. Pages show as an
   * underlined title; events carry their date.
   */
  import { split } from '../split.svelte';
  import PageIcon from '../components/PageIcon.svelte';
  import Icon from '../components/Icon.svelte';
  import { formatDate } from '../dates';
  import { t, type MessageKey, type TextKey } from '../i18n';
  import { fmt } from '../i18n/format';
  import { library } from '../library.svelte';
  import { events } from '../events.svelte';
  import { store } from '../store.svelte';
  import FileTile from '../ui/FileTile.svelte';

  type ChipKind = 'page' | 'event' | 'file';

  /** `assignment`: a link from before School mode was removed, to a task that's gone with it. */
  const NOT_HERE: Record<ChipKind | 'assignment', TextKey> = {
    page: 'blocks.chip.notHere.page',
    assignment: 'blocks.chip.notHere.assignment',
    event: 'blocks.chip.notHere.event',
    file: 'blocks.chip.notHere.file',
  };
  const DELETED = {
    page: 'blocks.chip.deleted.page',
    event: 'blocks.chip.deleted.event',
    file: 'blocks.chip.deleted.file',
  } satisfies Record<ChipKind, MessageKey>;

  /** When an event's session is: "Oct 14", or "Oct 14, 3:05 PM" with its time (and the year when it isn't this one). */
  function when(iso: string, time: string | null): string {
    if (!time) return formatDate(iso);
    const [y, mo, day] = iso.split('-').map(Number);
    const [h, m] = time.split(':').map(Number);
    const year = y !== new Date().getFullYear() ? ({ year: 'numeric' } as const) : {};
    // In UTC, so a time a daylight-saving change skips (2:30 on the night clocks go forward) still reads as written.
    return fmt.dateTime(Date.UTC(y, mo - 1, day, h, m), { month: 'short', day: 'numeric', ...year, hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  }

  let {
    id,
    kind = 'page',
    block = false,
    date,
  }: { id: string; kind?: ChipKind; block?: boolean; /** One session of an event. */ date?: string } = $props();

  const page = $derived(kind === 'page' ? store.byId.get(id) : undefined);
  const event = $derived(kind === 'event' ? events.byId.get(id) : undefined);
  const file = $derived(kind === 'file' ? library.byId.get(id) : undefined);
  const item = $derived(page ?? event ?? file);
  const missing = $derived(!item || !!item.deletedAt);
  // In the trash, it's deleted. Not here at all: someone else's (a page
  // written together links to the other person's pages) or gone for good.
  const title = $derived(
    !item
      ? t(NOT_HERE[kind] ?? NOT_HERE.page) // a kind from a newer version reads as a page
      : item.deletedAt
        ? t(DELETED[kind])
        : (page?.title ?? event?.title ?? file?.name) || t('common.untitled'),
  );

  function open(e: Event) {
    e.preventDefault();
    e.stopPropagation();
    if (missing) return;
    if (kind === 'page') {
      // Alt+click opens the page beside this one.
      if ((e as MouseEvent).altKey) split.show(id);
      else store.open(id);
    }
    else if (kind === 'event') events.openEvent(id, date);
    else library.preview(id);
  }
</script>

<span
  class="chip {kind}"
  class:block
  class:missing
  role="link"
  tabindex="-1"
  onclick={open}
  onkeydown={(e) => e.key === 'Enter' && open(e)}
>
  {#if file && !missing}
    <span class="chip-icon"><FileTile {file} size={block ? 22 : 16} thumb={false} /></span>
  {:else}
    <span class="chip-icon" style:color={event && !missing ? events.eventColor(event) : undefined}>
      {#if page?.icon && !missing}<span class="emoji"><PageIcon icon={page.icon} /></span>
      {:else}<Icon name={kind === 'page' ? 'page' : kind === 'event' ? 'calendar' : 'file'} size={block ? 18 : 15} />{/if}
    </span>
  {/if}
  <span class="chip-title">{title}</span>
  {#if event && !missing}
    <span class="chip-meta">{when(date ?? event.startDate, event.startTime)}</span>
  {/if}
</span>

<style>
  .chip {
    display: inline-flex;
    align-items: baseline;
    gap: 0.28em;
    padding: 0 0.15em;
    margin: 0 -0.05em;
    border-radius: var(--r-2xs);
    color: var(--text);
    white-space: nowrap;
    cursor: default;
    transition: background-color var(--dur-fast) var(--ease);
  }
  .chip:hover {
    background: var(--fill);
  }
  .chip-icon {
    display: inline-flex;
    align-self: center;
    color: var(--text-2);
  }
  .emoji {
    font-size: 0.95em;
    line-height: 1;
  }
  .chip-title {
    font-weight: var(--fw-550);
    white-space: normal;
    text-decoration: underline;
    text-decoration-thickness: 1px;
    text-decoration-color: var(--text-4);
    text-underline-offset: 0.22em;
    transition: text-decoration-color var(--dur-fast) var(--ease);
  }
  .chip:hover .chip-title {
    text-decoration-color: var(--text-2);
  }
  /* Planner items read as tags rather than links. */
  .event .chip-title,
  .file .chip-title {
    text-decoration: none;
  }
  .chip-meta {
    font-family: var(--font-ui);
    font-size: 0.8em;
    font-weight: var(--fw-500);
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
  }
  .event,
  .file {
    padding: 0.08em 0.4em;
    line-height: 1.35;
    border-radius: var(--r-xs);
    background: var(--fill);
  }
  .event:hover,
  .file:hover {
    background: var(--fill-2);
  }

  /* Block form: a full-width row, like a sub-page in a list. */
  .chip.block {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: var(--h-md);
    padding: 4px 8px;
    margin: 0 -8px;
    border-radius: var(--r-sm);
    background: none;
  }
  .chip.block:hover {
    background: var(--fill);
  }
  .chip.block .chip-icon {
    width: 24px;
    justify-content: center;
  }
  .chip.block .emoji {
    font-size: 18px;
  }
  .chip.block .chip-title {
    font-weight: var(--fw-500);
  }

  .missing {
    color: var(--text-3);
    background: none;
  }
  .missing .chip-icon {
    color: var(--text-4);
  }
  .missing .chip-title {
    font-weight: var(--fw-400);
    text-decoration-line: line-through;
  }
  .missing:hover {
    background: none;
  }
</style>
