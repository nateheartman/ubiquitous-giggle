<script lang="ts" module>
  import { builtins } from '../builtins.svelte';
  import { store } from '../store.svelte';
  import { ui, type MenuItem } from '../ui.svelte';
  import { t } from '../i18n';

  /** The menu that puts a page in an Area (or none), led by a way to its Area's screen. */
  export function openAreaMenu(anchor: Element, pageId: string) {
    const own = store.byId.get(pageId)?.areaId ?? null;
    const shown = builtins.effectiveArea(pageId);
    const name = shown ? store.byId.get(shown)?.title || t('common.untitled') : '';
    const areas = builtins.liveAreas();
    // An archived Area isn't offered, but the page's own still shows, ticked, so it can be seen and taken off.
    const gone = own && !areas.some((a) => a.id === own) ? store.byId.get(own) : undefined;
    const items: MenuItem[] = [
      ...(shown ? [{ label: t('pages.area.open', { name }), icon: 'layers', action: () => store.openArea(shown) }, { separator: true } as const] : []),
      ...(gone && !gone.deletedAt
        ? [{ label: t('pages.area.archivedName', { name: gone.title || t('common.untitled') }), dot: builtins.areaColor(gone.id), checked: true, disabled: true, action: () => {} }]
        : []),
      ...areas.map((a) => ({
        label: a.title || t('common.untitled'),
        dot: builtins.areaColor(a.id),
        checked: own === a.id,
        action: () => void store.setArea(pageId, a.id),
      })),
      ...(areas.length ? [] : [{ header: t('pages.area.noAreas') }]),
      ...(own ? [{ separator: true } as const, { label: t('pages.area.none'), icon: 'x', action: () => void store.setArea(pageId, null) }] : []),
    ];
    ui.openMenuAt(anchor, items);
  }
</script>

<script lang="ts">
  /**
   * The Area a page sits in, as a chip under its title. One it takes from
   * its project is dimmed, and says which project. Clicking picks another.
   */
  import { databases } from '../databases.svelte';

  let { pageId }: { pageId: string } = $props();

  // The Areas' colours and order are their rows'.
  $effect(() => {
    void databases.ensure([builtins.dbId('areas')]);
  });

  const areaId = $derived(builtins.effectiveArea(pageId));
  const area = $derived(areaId ? store.byId.get(areaId) : undefined);
  const from = $derived(area ? builtins.areaSource(pageId) : null);
  const archived = $derived(!!area && builtins.isArchived(area.id));
  const name = $derived(area?.title || t('common.untitled'));
</script>

{#if area && !area.deletedAt}
  <button
    class="area-chip round"
    class:inherited={!!from}
    style:--c={archived ? 'var(--text-3)' : builtins.areaColor(area.id)}
    data-testid="area-chip"
    data-tip={archived ? t('pages.area.archived') : from ? t('database.areaFromProject', { name: databases.title(from) }) : t('pages.area.change')}
    aria-label={t('pages.area.label', { name: archived ? t('pages.area.archivedName', { name }) : name })}
    onclick={(e) => openAreaMenu(e.currentTarget, pageId)}
  >
    <span class="dot" style:--dot="var(--c)"></span>{archived ? t('pages.area.archivedName', { name }) : name}
  </button>
{/if}

<style>
  /* Like a tag (TagRow): a 24px pill tinted with the Area's colour, led by a dot. */
  .area-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: var(--h-xs);
    padding: 0 10px 0 8px;
    border-radius: 12px;
    background: color-mix(in srgb, var(--c) 14%, transparent);
    color: color-mix(in srgb, var(--c) 72%, var(--text));
    font-size: var(--fs-ui);
    font-weight: var(--fw-550);
    transition: background-color var(--dur-fast) var(--ease);
  }
  .area-chip:hover {
    background: color-mix(in srgb, var(--c) 22%, transparent);
  }
  .area-chip.inherited {
    opacity: 0.6;
  }
</style>
