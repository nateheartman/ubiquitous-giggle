<script lang="ts">
  import Logo from './Logo.svelte';
  import PageIcon from './PageIcon.svelte';
  import Icon from './Icon.svelte';
  import InboxPanel from './InboxPanel.svelte';
  import { automate } from '../automate.svelte';
  import TreeItem, { drag, pageDragImage } from './TreeItem.svelte';
  import { prefs } from '../prefs.svelte';
  import { shownInSidebar, sidebarItemMenu, type SidebarItem } from '../sidebar-items';
  import { assistantAvailable } from '../assistant/flag';
  import { canvasAvailable } from '../canvas-flag';
  import { assistantName, face } from '../assistant/face.svelte';
  import Face from '../assistant/ui/Face.svelte';
  import { tabs } from '../tabs.svelte';
  import { CLOUD_FEATURES } from '../features';
  import { friends } from '../friends.svelte';
  import { cowork } from '../cowork.svelte';
  import { store, type AppView } from '../store.svelte';
  import { tags } from '../tags.svelte';
  import { library } from '../library.svelte';
  import { databases } from '../databases.svelte';
  import { builtins, ROLE_IDS } from '../builtins.svelte';
  import { pageMenuItems } from '../page-actions';
  import { itemsByDay } from '../calendar.svelte';
  import { clock } from '../clock.svelte';
  import { comboKeys, shortcuts, type ShortcutId } from '../shortcuts.svelte';
  import { Progressive, sliceKeeping } from '../progressive.svelte';
  import { ui } from '../ui.svelte';
  import { t } from '../i18n';
  import { homePage } from '../home-page';
  import { fmt } from '../i18n/format';

  const MIN = 208;
  const MAX = 420;
  const DEFAULT = 252;

  let resizing = $state(false);
  let rootDrop = $state(false);

  // Thousands of top-level pages render as you scroll to them.
  const lazyRoots = new Progressive(100, 200);
  // Archived pages (and what's under them) are out of sight until restored.
  // Databases at the top level are listed under Databases only; one inside a page shows in both.
  const liveRoots = $derived(store.roots.filter((p) => !builtins.isArchived(p.id)));
  const roots = $derived(sliceKeeping(liveRoots, lazyRoots.limit, (p) => store.openPath.has(p.id)));
  const favorites = $derived(store.favorites.filter((p) => !builtins.isArchived(p.id)));

  function startResize(e: PointerEvent) {
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    resizing = true;
    const startX = e.clientX;
    const startW = prefs.sidebarWidth;
    const move = (ev: PointerEvent) => {
      prefs.sidebarWidth = Math.round(Math.min(MAX, Math.max(MIN, startW + ev.clientX - startX)));
    };
    const up = () => {
      resizing = false;
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  }

  function toggleSection(name: string) {
    prefs.sections[name] = !prefs.sections[name];
  }

  // Dropping below the tree moves a page to the end of the top level.
  function onRootDragOver(e: DragEvent) {
    if (!drag.id || drag.from) return;
    e.preventDefault();
    rootDrop = true;
  }

  function onRootDrop(e: DragEvent) {
    rootDrop = false;
    const id = drag.id;
    if (!id || drag.from) return;
    e.preventDefault();
    const count = store.treeChildren(null).filter((p) => p.id !== id).length;
    void store.move(id, null, count);
  }

  const todayEvents = $derived.by(() => {
    const d = itemsByDay(clock.today, clock.today).get(clock.today);
    return d ? d.allDay.length + d.timed.length : 0;
  });

  /** A top item: an app view, or (Tasks) a database. */
  type NavItem = { key: SidebarItem | 'assistant'; face?: boolean; label: string; icon: string; view?: AppView; page?: string; shortcut?: ShortcutId };
  /** The assistant's row sits right after Home, and exists only while the assistant does. Its label is its name and its icon its face. */
  const nav: NavItem[] = $derived([
    { key: 'home', view: 'home', label: t('common.views.home'), icon: 'home', shortcut: 'goHome' },
    ...(assistantAvailable() && prefs.assistantShown ? [{ key: 'assistant' as const, view: 'assistant' as const, label: assistantName(), icon: 'callout', face: true }] : []),
    { key: 'tasks', page: ROLE_IDS.tasks, label: t('shell.sidebar.tasks'), icon: 'check-square', shortcut: 'goTasks' },
    { key: 'plan', view: 'plan', label: t('plan.title'), icon: 'board', shortcut: 'goPlan' },
    { key: 'calendar', view: 'calendar', label: t('common.views.calendar'), icon: 'calendar', shortcut: 'goCalendar' },
    { key: 'files', view: 'files', label: t('common.views.files'), icon: 'files', shortcut: 'goFiles' },
    { key: 'cards', view: 'cards', label: t('common.views.flashcards'), icon: 'cards', shortcut: 'goCards' },
    { key: 'friends', view: 'friends', label: t('common.views.friends'), icon: 'users', shortcut: 'goFriends' },
  ]);
  const shownNav = $derived(nav.filter((n) => (n.key === 'assistant' || shownInSidebar(n.key)) && (CLOUD_FEATURES || n.key !== 'friends')));
  const searchKeys = $derived(shortcuts.combos('search')[0] ? comboKeys(shortcuts.combos('search')[0]).join(' ') : '');
  /** Friend requests and invites to write together, waiting for an answer. */
  const waiting = $derived(friends.incoming.length + cowork.incoming.length);
  const counts = $derived<Record<string, number>>({
    calendar: todayEvents,
    files: library.live.length,
    friends: waiting,
  });
  const countTips = $derived<Record<string, string>>({
    calendar: t('shell.sidebar.eventsToday', { count: todayEvents }),
    files: t('shell.sidebar.fileCount', { count: library.live.length }),
    friends: t('shell.sidebar.waiting', { count: waiting }),
  });
  /** A count at the end of a row: the locale's digits, no thousands separator (there's little room). */
  const badge = (n: number) => fmt.number(n, { useGrouping: false });

  /** The page an item opens: Tasks' database, or the page set as Home (Settings). */
  const pageOf = (n: NavItem) => (n.key === 'home' ? homePage() : null) ?? n.page;

  const navActive = (n: NavItem) => {
    const page = pageOf(n);
    return page ? store.view === 'page' && store.currentId === page : store.view === n.view;
  };

  function goNav(n: NavItem, e: MouseEvent, background = e.ctrlKey || e.metaKey) {
    const page = pageOf(n);
    if (page) background ? tabs.openPage(page, { focus: false }) : store.open(page);
    else if (n.view) background ? tabs.open({ view: n.view, id: null }, { focus: false }) : store.go(n.view);
  }

  // Projects and Areas are rows of their built-ins: those are read for the sidebar.
  $effect(() => {
    if (databases.loaded) void databases.ensure([ROLE_IDS.projects, ROLE_IDS.areas]);
  });

  /** The Projects database's rows not archived, each with whether it's done (shown quietly). */
  const projects = $derived(
    databases
      .rowsOf(ROLE_IDS.projects)
      .flatMap((r) => store.byId.get(r.id) ?? [])
      .filter((p) => !builtins.isArchived(p.id))
      .map((p) => ({ page: p, done: builtins.statusGroup(ROLE_IDS.projects, p.id) === 'done' })),
  );
  // Titles from byId: liveAreas() keeps up with where pages are, not with what they're called.
  const areas = $derived(builtins.liveAreas().flatMap((a) => store.byId.get(a.id) ?? []));

  /** Opens a project's or Area's screen, in a new background tab with ⌘/Ctrl or the middle button. */
  function openPlace(view: 'project' | 'area', id: string, e: MouseEvent, background = e.ctrlKey || e.metaKey) {
    if (background) tabs.open({ view, id }, { focus: false });
    else if (view === 'project') store.openProject(id);
    else store.openArea(id);
  }

  /** Right-click on a project or Area: the page's own menu (Favorite, Archive…). */
  let rowMenuFor = $state<string | null>(null);
  function rowMenu(e: MouseEvent, id: string) {
    e.preventDefault();
    e.stopPropagation();
    rowMenuFor = id;
    const items = pageMenuItems(id, { sidebar: true });
    const onClose = () => (rowMenuFor = null);
    // From the keyboard (the menu key) there's no pointer to open at.
    if (!e.clientX && !e.clientY) ui.openMenuAt(e.currentTarget as Element, items, { onClose });
    else ui.openMenu({ x: e.clientX, y: e.clientY, items, onClose });
  }

  /** Asks for a name and adds a row to a built-in (a project or an Area), then opens it. */
  async function addTo(role: 'projects' | 'areas') {
    const res = await ui.prompt({
      title: t(role === 'projects' ? 'shell.sidebar.newProject' : 'shell.sidebar.newArea'),
      placeholder: t(role === 'projects' ? 'shell.sidebar.projectName' : 'shell.sidebar.areaName'),
      confirmLabel: t('common.actions.add'),
      icon: role === 'projects' ? 'flag' : 'layers',
    });
    if (!res) return;
    const row = await databases.addRow(ROLE_IDS[role], { title: res.value });
    if (row) role === 'projects' ? store.openProject(row.id) : store.openArea(row.id);
  }

  /**
   * Resources' databases: every one but Projects and Areas (their sections
   * are their home), Tasks and Notes first.
   */
  const dbList = $derived.by(() => {
    const live = databases.list.filter((d) => !builtins.isArchived(d.id));
    const first = [ROLE_IDS.tasks, ROLE_IDS.notes].flatMap((id) => live.find((d) => d.id === id) ?? []);
    return [...first, ...live.filter((d) => !builtins.roleOf(d.id))];
  });

  /** The Resources +: a new page or a new database. */
  function newResource(e: MouseEvent) {
    ui.openMenuAt(e.currentTarget as Element, [
      { label: t('shell.newPage'), icon: 'page-plus', action: () => void store.create(null) },
      {
        label: t('shell.sidebar.newDatabase'),
        icon: 'database',
        action: () => {
          ui.newDatabase = { parentId: null };
        },
      },
    ]);
  }

  /** The database open, or the one whose row is open. */
  const openDb = $derived(store.current?.kind === 'database' ? store.current.id : databases.dbOf(store.currentId));
  let dbMenuFor = $state<string | null>(null);

  function dbMenu(e: MouseEvent, id: string, anchor?: Element) {
    e.preventDefault();
    e.stopPropagation();
    dbMenuFor = id;
    const items = pageMenuItems(id, { sidebar: true });
    const onClose = () => (dbMenuFor = null);
    if (anchor) ui.openMenuAt(anchor, items, { onClose });
    else ui.openMenu({ x: e.clientX, y: e.clientY, items, onClose });
  }

  /** The automations' notification inbox, open under its button. */
  let inboxOpen = $state(false);
  /** Live canvases, in the order they were made; worked out when pages come, go or move, not as titles are typed. */
  const canvasIds = $derived(
    canvasAvailable()
      ? [...store.placed.values()]
          .filter((p) => p.kind === 'canvas' && !p.deletedAt)
          .sort((a, b) => a.createdAt - b.createdAt)
          .map((p) => p.id)
      : [],
  );
  const canvases = $derived.by(() => {
    const byId = store.byId;
    return canvasIds.flatMap((id) => byId.get(id) ?? []);
  });
  /** Makes a canvas and opens it, as Ctrl+Shift+N does. */
  const newCanvas = () => void store.create(null, { kind: 'canvas' });
  /** The New Database sheet, where every way of making one starts (empty, a template or a spreadsheet); it opens what it makes. */
  function newDatabase() {
    ui.newDatabase = { parentId: null };
  }

</script>

<aside class="sidebar" class:resizing style:width="{prefs.sidebarWidth}px">
  <div class="head" data-tauri-drag-region>
    <div class="brand" data-tauri-drag-region>
      <Logo size={20} />
      <span data-tauri-drag-region>ThoughtCraft</span>
    </div>
    <div class="head-actions">
      <button class="icon-btn collapse" onclick={() => (prefs.sidebarOpen = false)} data-tip={t('shell.sidebar.hide')} data-tip-key={shortcuts.label('sidebar')}>
        <Icon name="sidebar-left" />
      </button>
      {#if automate.inbox.length}
        <button class="icon-btn inbox-btn" onclick={() => (inboxOpen = !inboxOpen)} data-tip={t('automate.inbox.open')} aria-label={t('automate.inbox.open')}>
          <Icon name="inbox" />
          {#if automate.unread}<span class="badge">{automate.unread > 9 ? '9+' : automate.unread}</span>{/if}
        </button>
      {/if}
      <button class="icon-btn" onclick={() => void store.create(null)} data-tip={t('shell.newPage')} data-tip-key={shortcuts.label('newPage')}>
        <Icon name="compose" />
      </button>
    </div>
  {#if inboxOpen}<InboxPanel onclose={() => (inboxOpen = false)} />{/if}
  </div>

  <button class="search" onclick={() => (ui.searchOpen = true)}>
    <span class="lead search-icon"><Icon name="search" size={15} stroke={2} /></span>
    <span>{t('common.views.search')}</span>
    {#if searchKeys}<kbd>{searchKeys}</kbd>{/if}
  </button>

  <div class="top">
    {#if shownNav.length}
      <nav class="views" aria-label={t('shell.sidebar.views')}>
        {#each shownNav as n (n.key)}
          <div class="nav-row" class:active={navActive(n)}>
            <button class="nav-main" onclick={(e) => goNav(n, e)} onmousedown={(e) => e.button === 1 && e.preventDefault()} onauxclick={(e) => e.button === 1 && (e.preventDefault(), goNav(n, e, true))} oncontextmenu={(e) => n.key !== 'assistant' && sidebarItemMenu(e, n.key)} aria-current={navActive(n) ? 'page' : undefined} data-tip={n.label} data-tip-key={n.shortcut ? shortcuts.label(n.shortcut) : undefined}>
              {#if n.face}
                <span class="lead face-lead"><Face mood={face.mood} size={18} /></span>
              {:else}
                <span class="lead tinted"><Icon name={n.icon} /></span>
              {/if}
              <span class="label">{n.label}</span>
            </button>
            {#if counts[n.key]}
              <span class="count" class:news={n.key === 'friends'} data-tip={countTips[n.key]}>{badge(counts[n.key])}</span>
            {/if}
          </div>
        {/each}
      </nav>
    {/if}
    <!-- Making something new: drawn as rows of the list above (their own kind's icon), but actions, not places: never marked current, no counts. -->
    <div class="create" role="group" aria-label={t('shell.sidebar.create')}>
      {#if canvasAvailable()}
        <div class="nav-row">
          <button class="nav-main" onclick={newCanvas} data-tip={t('canvas.new')} data-tip-key={shortcuts.label('newCanvas')}>
            <span class="lead tinted"><Icon name="canvas" /></span>
            <span class="label">{t('canvas.new')}</span>
          </button>
        </div>
      {/if}
      <div class="nav-row">
        <button class="nav-main" onclick={newDatabase} data-tip={t('shell.sidebar.newDatabase')}>
          <span class="lead tinted"><Icon name="database" /></span>
          <span class="label">{t('shell.sidebar.newDatabase')}</span>
        </button>
      </div>
    </div>
  </div>

  <div class="scroll">
    {#if favorites.length && shownInSidebar('favorites')}
      <section>
        <div class="section-head">
          <button class="section-title" onclick={() => toggleSection('favorites')} oncontextmenu={(e) => sidebarItemMenu(e, 'favorites')} aria-expanded={!prefs.sections.favorites}>
            {t('shell.sidebar.sections.favorites')}
            <span class="caret" class:closed={prefs.sections.favorites}><Icon name="chevron-down" size={11} stroke={2.4} /></span>
          </button>
        </div>
        {#if !prefs.sections.favorites}
          <div role="tree" aria-label={t('shell.sidebar.sections.favorites')}>
            {#each favorites as p (p.id)}
              <TreeItem page={p} favorite />
            {/each}
          </div>
        {/if}
      </section>
    {/if}

    {#if canvasAvailable() && store.loaded && shownInSidebar('canvases')}
      <!-- Canvases are pages (they stay in the tree too); this lists them all in one place, like Favorites. -->
      <section data-testid="canvases-section">
        <div class="section-head">
          <button class="section-title" onclick={() => toggleSection('canvases')} oncontextmenu={(e) => sidebarItemMenu(e, 'canvases')} aria-expanded={!prefs.sections.canvases}>
            {t('canvas.sidebar.title')}
            <span class="caret" class:closed={prefs.sections.canvases}><Icon name="chevron-down" size={11} stroke={2.4} /></span>
          </button>
          <button class="section-add" onclick={newCanvas} aria-label={t('canvas.new')} data-tip={t('canvas.new')} data-tip-key={shortcuts.label('newCanvas')}><Icon name="plus" size={14} stroke={2} /></button>
        </div>
        {#if !prefs.sections.canvases}
          {#if canvases.length}
            <div role="tree" aria-label={t('canvas.sidebar.title')}>
              {#each canvases as p (p.id)}
                <TreeItem page={p} favorite />
              {/each}
            </div>
          {:else}
            <button class="row-btn muted" onclick={newCanvas}>
              <span class="lead"><Icon name="plus" /></span>
              <span class="label">{t('canvas.sidebar.add')}</span>
            </button>
          {/if}
        {/if}
      </section>
    {/if}

    {#if databases.loaded && shownInSidebar('projects')}
      <section data-testid="projects-section">
        <div class="section-head">
          <button class="section-title" onclick={() => toggleSection('projects')} oncontextmenu={(e) => sidebarItemMenu(e, 'projects')} aria-expanded={!prefs.sections.projects}>
            {t('shell.sidebar.sections.projects')}
            <span class="caret" class:closed={prefs.sections.projects}><Icon name="chevron-down" size={11} stroke={2.4} /></span>
          </button>
          <button class="section-add" onclick={() => store.open(ROLE_IDS.projects)} aria-label={t('shell.sidebar.openProjects')} data-tip={t('shell.sidebar.openProjects')}><Icon name="table" size={14} stroke={2} /></button>
          <button class="section-add" onclick={() => void addTo('projects')} aria-label={t('shell.sidebar.newProject')} data-tip={t('shell.sidebar.newProject')}><Icon name="plus" size={14} stroke={2} /></button>
        </div>
        {#if !prefs.sections.projects}
          <div class="tag-list" role="list">
            {#each projects as { page: p, done } (p.id)}
              <div class="nav-row" role="listitem" class:active={store.view === 'project' && store.projectId === p.id} class:menu-open={rowMenuFor === p.id}>
                <button class="nav-main" class:finished={done} onclick={(e) => openPlace('project', p.id, e)} onmousedown={(e) => e.button === 1 && e.preventDefault()} onauxclick={(e) => e.button === 1 && (e.preventDefault(), openPlace('project', p.id, e, true))} oncontextmenu={(e) => rowMenu(e, p.id)}>
                  <span class="lead">{#if p.icon}<span class="emoji"><PageIcon icon={p.icon} /></span>{:else}<Icon name="flag" />{/if}</span>
                  <span class="label">{p.title || t('common.untitled')}</span>
                </button>
              </div>
            {:else}
              <button class="row-btn muted" onclick={() => void addTo('projects')}>
                <span class="lead"><Icon name="plus" /></span>
                <span class="label">{t('shell.sidebar.addProject')}</span>
              </button>
            {/each}
          </div>
        {/if}
      </section>
    {/if}

    {#if databases.loaded && shownInSidebar('areas')}
      <section data-testid="areas-section">
        <div class="section-head">
          <button class="section-title" onclick={() => toggleSection('areas')} oncontextmenu={(e) => sidebarItemMenu(e, 'areas')} aria-expanded={!prefs.sections.areas}>
            {t('shell.sidebar.sections.areas')}
            <span class="caret" class:closed={prefs.sections.areas}><Icon name="chevron-down" size={11} stroke={2.4} /></span>
          </button>
          <button class="section-add" onclick={() => store.open(ROLE_IDS.areas)} aria-label={t('shell.sidebar.openAreas')} data-tip={t('shell.sidebar.openAreas')}><Icon name="table" size={14} stroke={2} /></button>
          <button class="section-add" onclick={() => void addTo('areas')} aria-label={t('shell.sidebar.newArea')} data-tip={t('shell.sidebar.newArea')}><Icon name="plus" size={14} stroke={2} /></button>
        </div>
        {#if !prefs.sections.areas}
          <div class="tag-list" role="list">
            {#each areas as a (a.id)}
              <div class="nav-row" role="listitem" class:active={store.view === 'area' && store.areaId === a.id} class:menu-open={rowMenuFor === a.id}>
                <button class="nav-main" onclick={(e) => openPlace('area', a.id, e)} onmousedown={(e) => e.button === 1 && e.preventDefault()} onauxclick={(e) => e.button === 1 && (e.preventDefault(), openPlace('area', a.id, e, true))} oncontextmenu={(e) => rowMenu(e, a.id)}>
                  <span class="lead"><span class="dot" style:--dot={builtins.areaColor(a.id)}></span></span>
                  <span class="label">{a.title || t('common.untitled')}</span>
                </button>
              </div>
            {:else}
              <button class="row-btn muted" onclick={() => void addTo('areas')}>
                <span class="lead"><Icon name="plus" /></span>
                <span class="label">{t('shell.sidebar.addArea')}</span>
              </button>
            {/each}
          </div>
        {/if}
      </section>
    {/if}

    {#if shownInSidebar('resources')}
      <section>
        <div class="section-head">
          <button class="section-title" onclick={() => toggleSection('resources')} oncontextmenu={(e) => sidebarItemMenu(e, 'resources')} aria-expanded={!prefs.sections.resources}>
            {t('shell.sidebar.sections.resources')}
            <span class="caret" class:closed={prefs.sections.resources}><Icon name="chevron-down" size={11} stroke={2.4} /></span>
          </button>
          <button class="section-add" onclick={newResource} aria-label={t('shell.sidebar.newResource')} data-tip={t('shell.sidebar.newResource')}><Icon name="plus" size={14} stroke={2} /></button>
        </div>
        {#if !prefs.sections.resources}
          {#if databases.loaded}
            <div class="section-head sub">
              <button class="section-title subsection-title" onclick={() => toggleSection('resources.databases')} aria-expanded={!prefs.sections['resources.databases']}>
                {t('shell.sidebar.sections.databases')}
                <span class="caret" class:closed={prefs.sections['resources.databases']}><Icon name="chevron-down" size={11} stroke={2.4} /></span>
              </button>
            </div>
            {#if !prefs.sections['resources.databases']}
              <div class="tag-list">
                {#each dbList as d (d.id)}
                  {@const n = databases.rowCount(d.id)}
                  <div class="nav-row db-row" class:active={openDb === d.id} class:menu-open={dbMenuFor === d.id}>
                    <button
                      class="nav-main"
                      draggable="true"
                      onclick={() => store.open(d.id)}
                      onpointerenter={() => void databases.ensure([d.id])}
                      oncontextmenu={(e) => dbMenu(e, d.id)}
                      ondragstart={(e) => {
                        drag.id = d.id;
                        drag.from = undefined;
                        e.dataTransfer?.setData('text/plain', d.title || t('common.untitledDatabase'));
                        pageDragImage(e, d);
                      }}
                      ondragend={() => (drag.id = null)}
                    >
                      <span class="lead">{#if d.icon}<span class="emoji"><PageIcon icon={d.icon} /></span>{:else}<Icon name="database" />{/if}</span>
                      <span class="label">{d.title || t('common.untitledDatabase')}</span>
                      {#if builtins.roleOf(d.id)}<span class="lock" data-tip={t('shell.sidebar.builtIn')}><Icon name="lock" size={12} /></span>{/if}
                    </button>
                    <button class="row-more" onclick={(e) => dbMenu(e, d.id, e.currentTarget as Element)} aria-label={t('common.actions.more')} data-tip={t('common.actions.more')}><Icon name="more" size={15} /></button>
                    {#if n}<span class="count" data-tip={t('shell.rowCount', { count: n })}>{badge(n)}</span>{/if}
                  </div>
                {/each}
              </div>
            {/if}
          {/if}

          <div class="section-head sub">
            <button class="section-title subsection-title" onclick={() => toggleSection('resources.pages')} aria-expanded={!prefs.sections['resources.pages']}>
              {t('shell.sidebar.sections.pages')}
              <span class="caret" class:closed={prefs.sections['resources.pages']}><Icon name="chevron-down" size={11} stroke={2.4} /></span>
            </button>
          </div>
          {#if !prefs.sections['resources.pages']}
            <div role="tree" aria-label={t('shell.sidebar.sections.pages')}>
              {#each roots as p (p.id)}
                <TreeItem page={p} />
              {/each}
              {#if roots.length < liveRoots.length}<div {@attach lazyRoots.more}></div>{/if}
            </div>
            {#if store.loaded && liveRoots.length === 0}
              <button class="row-btn muted" onclick={() => void store.create(null)}>
                <span class="lead"><Icon name="plus" /></span>
                <span class="label">{t('shell.sidebar.addPage')}</span>
              </button>
            {/if}
            <div
              class="root-drop"
              class:over={rootDrop}
              role="presentation"
              ondragover={onRootDragOver}
              ondragleave={() => (rootDrop = false)}
              ondrop={onRootDrop}
            ></div>
          {/if}
        {/if}
      </section>
    {/if}

    {#if shownInSidebar('archives')}
      <section>
        <div class="section-head">
          <button class="section-title" class:current={store.view === 'archives'} onclick={(e) => (e.ctrlKey || e.metaKey ? tabs.open({ view: 'archives', id: null }, { focus: false }) : store.go('archives'))} oncontextmenu={(e) => sidebarItemMenu(e, 'archives')} aria-current={store.view === 'archives' ? 'page' : undefined}>
            {t('common.views.archives')}
          </button>
        </div>
      </section>
    {/if}

    {#if tags.used.length && shownInSidebar('tags')}
      <section>
        <div class="section-head">
          <button class="section-title" onclick={() => toggleSection('tags')} oncontextmenu={(e) => sidebarItemMenu(e, 'tags')} aria-expanded={!prefs.sections.tags}>
            {t('common.tags')}
            <span class="caret" class:closed={prefs.sections.tags}><Icon name="chevron-down" size={11} stroke={2.4} /></span>
          </button>
        </div>
        {#if !prefs.sections.tags}
          <div class="tag-list">
            {#each tags.used as name (name)}
              <div class="nav-row" class:active={store.view === 'tag' && store.tag === name}>
                <button class="nav-main" onclick={() => store.openTag(name)}>
                  <span class="lead"><span class="dot" style:--dot={tags.color(name)}></span></span>
                  <span class="label">#{name}</span>
                </button>
                <span class="count">{badge(tags.counts.get(name) ?? 0)}</span>
              </div>
            {/each}
          </div>
        {/if}
      </section>
    {/if}
  </div>

  <div
    class="resizer"
    role="separator"
    aria-orientation="vertical"
    onpointerdown={startResize}
    ondblclick={() => (prefs.sidebarWidth = DEFAULT)}
   
  ></div>
</aside>

<style>
  .sidebar {
    position: relative;
    /* Above the page, so the resize handle's outer half can be grabbed. */
    z-index: 1;
    flex: none;
    display: flex;
    flex-direction: column;
    height: 100%;
    background: var(--bg-sidebar);
    box-shadow: inset -1px 0 0 var(--separator);
    user-select: none;
  }
  .sidebar.resizing {
    cursor: col-resize;
  }

  /* Header: the title bar's height, its row on the tabs' line (28px down,
     centred in a tab's 40px on the strip's foot), so its button to hide the
     sidebar is level with the one that shows it again among the tabs. */
  /* Header: the title bar's height, its row on the tabs' line (upstream: 28px down,
     centred in a tab's 40px on the strip's foot), so its button to hide the
     sidebar is level with the one that shows it again among the tabs. */
  .head {
    height: var(--titlebar-h);
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    /* The logo sits in the rows' 20px icon column (16px in), the name on
       the label column, and the buttons line up with the rows' actions. */
    padding: 8px 10px 0 calc(16px + var(--traffic-lights-room));
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: var(--fs-body-ui);
    font-weight: var(--fw-650);
    letter-spacing: -0.012em;
    color: var(--text);
  }
  .brand span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .brand :global(.logo) {
    flex: none;
    --logo-hands: var(--bg-sidebar);
  }
  .head-actions {
    display: flex;
    gap: 2px;
  }
  .collapse {
    opacity: 0;
    transition:
      opacity var(--dur) var(--ease),
      background-color var(--dur-fast) var(--ease),
      color var(--dur-fast) var(--ease);
  }
  .sidebar:hover .collapse,
  .collapse:focus-visible {
    opacity: 1;
  }

  /* Search field */
  .search {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    height: var(--h-md);
    /* 6px to the first place: close, as one list with it, yet clear of a highlighted Home. */
    margin: 0 8px 6px;
    padding: 0 6px 0 8px;
    border-radius: var(--r-sm);
    background: var(--fill);
    color: var(--text-3);
    font-size: var(--fs-body-ui);
    text-align: left;
    transition: background-color var(--dur-fast) var(--ease);
  }
  .search:hover {
    background: var(--fill-2);
  }
  .search > span:not(.lead) {
    flex: 1;
  }
  .search .search-icon {
    color: var(--text-3);
  }
  .search kbd {
    background: var(--bg-elevated);
    box-shadow:
      0 0 0 0.5px var(--hairline),
      0 0.5px 1px rgba(0, 0, 0, 0.06);
  }

  .scroll {
    flex: 1;
    overflow-y: auto;
    overflow-x: hidden;
    padding-bottom: 8px;
  }
  section + section {
    margin-top: 16px;
  }

  /* Section headers */
  .section-head {
    display: flex;
    align-items: center;
    height: var(--h-sm);
    padding: 0 12px 0 8px;
  }
  .section-title {
    display: flex;
    align-items: center;
    gap: 4px;
    height: var(--h-xs);
    padding: 0 8px;
    border-radius: var(--r-xs);
    font-size: var(--fs-caption);
    font-weight: var(--fw-600);
    letter-spacing: 0.01em;
    color: var(--text-3);
    transition: color var(--dur-fast) var(--ease);
  }
  .section-title:hover {
    color: var(--text-2);
  }
  .caret {
    display: grid;
    opacity: 0;
    transition:
      opacity var(--dur-fast) var(--ease),
      transform var(--dur) var(--ease-out);
  }
  .section-head:hover .caret,
  .caret.closed {
    opacity: 1;
  }
  .caret.closed {
    transform: rotate(-90deg);
  }
  .section-add {
    margin-left: auto;
    display: grid;
    place-items: center;
    width: var(--h-xs);
    height: var(--h-xs);
    border-radius: var(--r-xs);
    color: var(--text-3);
    opacity: 0;
    transition:
      opacity var(--dur-fast) var(--ease),
      background-color var(--dur-fast) var(--ease),
      color var(--dur-fast) var(--ease);
  }
  /* Shown on hover, and whenever the keyboard is in its header (Tab always reaches it). */
  .section-head:hover .section-add,
  .section-head:has(:focus-visible) .section-add {
    opacity: 1;
  }
  .section-add:hover {
    background: var(--fill-2);
    color: var(--text);
  }
  .section-add + .section-add {
    margin-left: 2px;
  }
  /* Archives' heading is a place to go: it reads as one when open. */
  .section-title.current {
    color: var(--text);
  }
  /* Resources' groups (Databases, Pages): a step in from the section. */
  .section-head.sub {
    padding-left: 16px;
  }
  .lock {
    flex: none;
    display: grid;
    color: var(--text-3);
  }
  /* Touch: nothing hovers, so it always shows, with a 44px target around its small face. */
  @media (pointer: coarse) {
    .section-add {
      position: relative;
      opacity: 1;
    }
    .section-add::after {
      content: '';
      position: absolute;
      top: 50%;
      left: 50%;
      width: 44px;
      height: 44px;
      transform: translate(-50%, -50%);
    }
  }

  /* Navigation rows share the tree rows' metrics: a 30px row
     inset 10px from the edges, a 20px icon slot, and trailing accessories
     that sit 4px from the right edge, like a tree row's actions. */
  .nav-row {
    display: flex;
    align-items: center;
    height: var(--h-row);
    margin: 0 8px;
    border-radius: var(--r-sm);
    color: var(--text-sidebar);
    transition: background-color var(--dur-fast) var(--ease);
  }
  .nav-row:hover {
    background: var(--fill);
  }
  .nav-row:has(.nav-main:active) {
    background: var(--fill-2);
  }
  .nav-row.active {
    background: var(--fill-2);
    color: var(--text);
    font-weight: var(--fw-550);
  }
  .nav-main {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 100%;
    padding: 0 8px;
    border-radius: var(--r-sm);
    font-size: var(--fs-body-ui);
    text-align: left;
  }
  /* A done project stays listed (until archived), quietly. */
  .nav-main.finished .label {
    color: var(--text-3);
    text-decoration: line-through;
  }
  .nav-main:focus-visible {
    outline: none;
    box-shadow: inset 0 0 0 1.5px var(--focus);
  }
  .nav-row .count {
    margin-right: 12px;
  }
  .emoji {
    font-size: 15px;
    line-height: 1;
  }
  .row-more {
    display: none;
    place-items: center;
    width: var(--h-xs);
    height: var(--h-xs);
    margin-right: 4px;
    /* Concentric: the row's radius less its 4px gap. */
    border-radius: max(0px, calc(var(--r-sm) - 4px));
    color: var(--text-3);
  }
  .db-row:hover .row-more,
  .db-row.menu-open .row-more {
    display: grid;
  }
  .db-row:hover .count,
  .db-row.menu-open .count {
    display: none;
  }
  .row-more:hover {
    background: var(--fill-2);
    color: var(--text);
  }
  .db-row.menu-open,
  .nav-row.menu-open {
    background: var(--fill);
  }
  .count.news {
    color: var(--accent);
    font-weight: var(--fw-600);
  }
  /* The top: one list, the places and then the rows that make something,
     at the same 2px rhythm (two groups only for screen readers). */
  .top {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-bottom: 16px;
  }
  .views,
  .create {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  /* Touch: the top's rows grow to a 44px target. */
  @media (pointer: coarse) {
    .top .nav-row {
      height: 44px;
    }
  }
  .tinted {
    color: var(--tint);
  }
  /* The assistant's face, drawn in the icons' colour; the whites of its eyes are the sidebar's. */
  .face-lead {
    --face-ground: var(--bg-sidebar);
  }
  .tag-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .row-btn {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1;
    /* Full width like every other row (it isn't always in a flex row). */
    width: calc(100% - 16px);
    min-width: 0;
    height: var(--h-row);
    margin: 0 8px;
    padding: 0 8px;
    border-radius: var(--r-sm);
    font-size: var(--fs-body-ui);
    color: var(--text-sidebar);
    text-align: left;
    transition: background-color var(--dur-fast) var(--ease);
  }
  .row-btn:hover {
    background: var(--fill);
  }
  .row-btn:active {
    background: var(--fill-2);
  }
  .row-btn.muted {
    color: var(--text-3);
  }
  .lead {
    flex: none;
    width: 20px;
    height: 20px;
    display: grid;
    place-items: center;
    color: var(--text-2);
  }
  .label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .count {
    font-size: var(--fs-footnote);
    color: var(--text-3);
    font-variant-numeric: tabular-nums;
  }
  .root-drop {
    height: 24px;
    margin: 0 8px;
    border-radius: var(--r-sm);
  }
  .root-drop.over {
    box-shadow: inset 0 2px 0 var(--text);
  }

  /* Resize grip: invisible until hovered, then a 2px rule. */
  .resizer {
    position: absolute;
    top: 0;
    right: -4px;
    width: 8px;
    height: 100%;
    cursor: col-resize;
    z-index: 5;
  }
  .resizer::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 3px;
    width: 2px;
    background: var(--separator-strong);
    opacity: 0;
    transition: opacity var(--dur) var(--ease);
  }
  .resizer:hover::after,
  .resizing .resizer::after {
    opacity: 1;
    transition-delay: 80ms;
  }
  .inbox-btn {
    position: relative;
  }
  .badge {
    position: absolute;
    top: 1px;
    right: 1px;
    min-width: 14px;
    height: 14px;
    padding: 0 3px;
    border-radius: 7px;
    background: var(--accent);
    color: var(--on-accent, #fff);
    font-size: 9px;
    line-height: 14px;
    font-weight: 700;
    text-align: center;
  }
</style>
