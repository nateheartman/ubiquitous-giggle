<script lang="ts">
  /**
   * An Area's screen: what sits in it, by kind. Projects, tasks and notes are
   * rows of the built-ins; everything else (any other page) is a resource. A
   * task or note counts where its project is, unless it has an Area of its
   * own. Archived pages stay out of sight.
   */
  import PageIcon from '../components/PageIcon.svelte';
  import Icon from '../components/Icon.svelte';
  import EmptyState from '../ui/EmptyState.svelte';
  import { builtins, ROLE_IDS, type Role } from '../builtins.svelte';
  import { databases } from '../databases.svelte';
  import { store } from '../store.svelte';
  import { relativeTime } from '../time';
  import { t } from '../i18n';
  import { fmt } from '../i18n/format';
  import type { PageMeta } from '../types';

  let { id }: { id: string } = $props();

  // A task or note takes its project's Area: their rows (and the projects) must be read first.
  $effect(() => {
    void databases.ensure([ROLE_IDS.areas, ROLE_IDS.projects, ROLE_IDS.tasks, ROLE_IDS.notes]);
  });

  const area = $derived.by(() => {
    const p = store.byId.get(id);
    return p && !p.deletedAt && p.parentId === ROLE_IDS.areas ? p : undefined;
  });

  type Section = 'projects' | 'tasks' | 'notes' | 'resources';
  const SECTIONS: { key: Section; title: string; icon: string }[] = [
    { key: 'projects', title: t('pages.area.projects'), icon: 'flag' },
    { key: 'tasks', title: t('pages.area.tasks'), icon: 'check-square' },
    { key: 'notes', title: t('pages.area.notes'), icon: 'note' },
    { key: 'resources', title: t('pages.area.resources'), icon: 'page' },
  ];

  /** The pages in this Area, sorted into sections. */
  const items = $derived.by(() => {
    const out: Record<Section, PageMeta[]> = { projects: [], tasks: [], notes: [], resources: [] };
    if (!area) return out;
    for (const p of store.all) {
      if (p.deletedAt || databases.isTemplate(p.id) || builtins.effectiveArea(p.id) !== id || builtins.isArchived(p.id)) continue;
      const role: Role | '' = builtins.roleOf(databases.dbOf(p.id));
      out[role === 'projects' || role === 'tasks' || role === 'notes' ? role : 'resources'].push(p);
    }
    for (const list of Object.values(out)) list.sort((a, b) => b.updatedAt - a.updatedAt);
    return out;
  });
  const total = $derived(Object.values(items).reduce((n, list) => n + list.length, 0));
</script>

{#if area}
  <div class="view" data-testid="area-view" style:--area={builtins.areaColor(id)}>
    <header class="view-head">
      <div>
        <div class="eyebrow">{t('common.area')}</div>
        <h1 class="view-title"><span class="area-dot"></span>{area.title || t('common.untitled')}</h1>
        <p class="view-sub">{t('pages.area.items', { count: total })}</p>
      </div>
      <div class="view-actions">
        <button class="btn" onclick={() => store.open(id, { asPage: true })}><Icon name="page" size={15} /> {t('pages.area.openPage')}</button>
      </div>
    </header>

    {#each SECTIONS as s (s.key)}
      <section data-testid="area-{s.key}">
        <h2 class="group-title"><span>{s.title}</span><span class="count">{items[s.key].length ? fmt.number(items[s.key].length) : ''}</span></h2>
        <div class="group">
          {#each items[s.key] as p (p.id)}
            <button class="group-row compact link-row" onclick={() => store.open(p.id)}>
              <span class="icon">{#if p.icon}<PageIcon icon={p.icon} />{:else}<Icon name={store.defaultIcon(p)} size={16} />{/if}</span>
              <span class="title">{p.title || t('common.untitled')}</span>
              <span class="meta">{relativeTime(p.updatedAt)}</span>
            </button>
          {:else}
            <EmptyState compact icon={s.icon} title={t('pages.area.nothingHere')} />
          {/each}
        </div>
      </section>
    {/each}
  </div>
{:else}
  <div class="view" data-testid="area-gone">
    <EmptyState icon="layers" title={t('pages.area.gone')} text={t('pages.area.goneText')} />
  </div>
{/if}

<style>
  .area-dot {
    display: inline-block;
    width: 14px;
    height: 14px;
    margin: 0 12px 4px 2px;
    border-radius: 50%;
    background: var(--area);
    vertical-align: middle;
  }
  .count {
    font-weight: var(--fw-500);
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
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
  .link-row:first-child {
    border-top-left-radius: var(--r-md);
    border-top-right-radius: var(--r-md);
  }
  .link-row:last-child {
    border-bottom-left-radius: var(--r-md);
    border-bottom-right-radius: var(--r-md);
  }
  .icon {
    display: grid;
    place-items: center;
    width: 28px;
    font-size: 16px;
    color: var(--text-3);
  }
  .title {
    flex: 1;
    min-width: 0;
    font-size: var(--fs-body-ui);
    font-weight: var(--fw-500);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .meta {
    font-size: var(--fs-footnote);
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
  }
</style>
