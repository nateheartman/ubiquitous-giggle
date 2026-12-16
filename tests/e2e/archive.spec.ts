// Archiving: anything can be archived, and then it's out of sight everywhere
// (the sidebar, search, database views; Home and Calendar once they read the
// built-ins) until it's restored from the Archives table. Archiving a project
// takes its tasks with it.
import type { Page } from '@playwright/test';
import { test, expect, open } from './fixtures';

const tree = (page: Page, name: string) => page.locator('[role=tree][aria-label=Pages] .row', { hasText: name });
const title = (page: Page) => page.locator('.scroller h1.title');
const rowOf = (page: Page, name: string) => page.locator('.tr', { hasText: name });
const colOf = async (page: Page, name: string) => (await page.locator('.head .th').allTextContents()).findIndex((t) => t.trim().startsWith(name));
const cellOf = async (page: Page, row: string, col: string) => rowOf(page, row).locator(`.td[data-c="${await colOf(page, col)}"]`);
const archives = (page: Page) => page.getByTestId('archives-view');
const archived = (page: Page, name: string) => archives(page).locator('.a-item', { hasText: name });
/** The names of the Archives table's items, top to bottom. */
const archivedNames = (page: Page) => archives(page).locator('.a-item .title').allTextContents();

const invoke = <T>(p: Page, cmd: string, args: object = {}) =>
  p.evaluate(([cmd, args]) => (window as any).__TAURI_INTERNALS__.invoke(cmd, args) as Promise<T>, [cmd, args] as const);

/** Opens a built-in database: Projects from its section's table button, Tasks from Databases. */
async function openDatabase(page: Page, name: 'Projects' | 'Tasks') {
  if (name === 'Projects') await page.locator('.sidebar').getByRole('button', { name: `Open ${name} as a table` }).click();
  else await page.locator('.sidebar .db-row', { hasText: name }).click();
  await expect(title(page)).toHaveText(name);
}

/** Opens the Tasks view that lists every open task. */
async function openTasks(page: Page) {
  await openDatabase(page, 'Tasks');
  await page.click('.tab:has-text("By due date")');
  await expect(page.locator('.grid')).toBeVisible();
}

/** Adds a row to the open table, named `name`. */
async function addRow(page: Page, name: string) {
  await page.click('button.new');
  await page.waitForTimeout(300);
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await expect(rowOf(page, name)).toHaveCount(1);
}

/** Runs a Go To command from the search palette. */
async function goTo(page: Page, command: string) {
  await page.keyboard.press('Control+k');
  await page.keyboard.type(command);
  await page.locator('.hit', { hasText: command }).first().click();
}

/** Archives a page from its row in the sidebar's tree. */
async function archiveInTree(page: Page, name: string) {
  await tree(page, name).first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(tree(page, name)).toHaveCount(0);
  // The menu fades out before another can open.
  await expect(page.getByRole('menu')).toHaveCount(0);
}

/** A project "Launch" with a task "Write brief" in it, due today. */
async function setUp(page: Page) {
  await openDatabase(page, 'Projects');
  await addRow(page, 'Launch');
  await openTasks(page);
  await addRow(page, 'Write brief');
  await (await cellOf(page, 'Write brief', 'Project')).click();
  await page.locator('.db-pop').getByText('Launch', { exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(await cellOf(page, 'Write brief', 'Project')).toContainText('Launch');
  // Due today, set the way the app stores it.
  const find = async () => (await invoke<{ id: string; title: string }[]>(page, 'list_pages')).find((p) => p.title === 'Write brief');
  await expect.poll(find, { message: 'the title is saved' }).toBeTruthy();
  const task = (await find())!;
  const today = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  await invoke(page, 'update_rows', { changes: [{ id: task.id, cells: { due: { start: today } } }] });
  await page.reload();
  await page.locator('.sidebar').waitFor();
}

/** Archives the project "Launch" from its page's menu. */
async function archiveLaunch(page: Page) {
  await openDatabase(page, 'Projects');
  await rowOf(page, 'Launch').hover();
  await rowOf(page, 'Launch').locator('.open[data-tip="Open in side peek"]').click();
  // Rows open in the side peek; its button opens the full page.
  await page.click('.peek-head .expand');
  await expect(title(page)).toHaveText('Launch');
  await page.locator('.main-pane .pane-nav [data-tip="More"]').click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
}

test('archiving a project hides its tasks, and Archives brings them back (Review Focus 3)', async ({ page }) => {
  await open(page);
  await setUp(page);
  await openTasks(page);
  await expect(rowOf(page, 'Write brief')).toHaveCount(1);

  await archiveLaunch(page);

  await test.step('the task is gone from the Tasks views', async () => {
    await openTasks(page);
    await expect(rowOf(page, 'Write brief')).toHaveCount(0);
    await page.click('.tab:has-text("Board")');
    await expect(page.locator('.card', { hasText: 'Write brief' })).toHaveCount(0);
  });

  await test.step('and the project from the Projects view', async () => {
    await openDatabase(page, 'Projects');
    await expect(rowOf(page, 'Launch')).toHaveCount(0);
  });

  await test.step('a filter on Archived shows them again', async () => {
    await openTasks(page);
    await page.click('.tools .icon-btn[aria-label="Filter"]');
    await page.click('.db-pop .add');
    const rule = page.locator('.db-pop .rule').last();
    await rule.locator('select').first().selectOption({ label: 'Archived' });
    await page.keyboard.press('Escape');
    await expect(rowOf(page, 'Write brief')).toHaveCount(1);
    // Take the filter off again (once the closed popover has faded out: its button would only close it).
    await expect(page.locator('.db-pop')).toHaveCount(0);
    await page.click('.tools .icon-btn[aria-label="Filter"]');
    await page.locator('.db-pop .rule').last().locator('.more').click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.keyboard.press('Escape');
    await expect(rowOf(page, 'Write brief')).toHaveCount(0);
  });

  await test.step('Archives lists the project under Projects, with its task under it', async () => {
    await goTo(page, 'Archives');
    await expect(archives(page)).toBeVisible();
    await archives(page).getByRole('radio', { name: 'Projects', exact: true }).click();
    await expect(archived(page, 'Launch')).toHaveCount(1);
    await expect(archived(page, 'Launch')).toContainText('Project');
    await expect(archived(page, 'Write brief'), 'collapsed under its project').toHaveCount(0);
    await archived(page, 'Launch').getByRole('button', { name: 'Show what’s in it' }).click();
    await expect(archived(page, 'Write brief')).toContainText('Task');
    await archives(page).getByRole('radio', { name: 'Areas', exact: true }).click();
    await expect(archived(page, 'Launch')).toHaveCount(0);
  });

  await test.step('Restore brings the task back', async () => {
    await archives(page).getByRole('radio', { name: 'All', exact: true }).click();
    await archived(page, 'Launch').getByRole('button', { name: 'Restore' }).click();
    await expect(archived(page, 'Launch')).toHaveCount(0);
    await expect(archives(page).getByText('Nothing is archived')).toBeVisible();
    await openTasks(page);
    await expect(rowOf(page, 'Write brief')).toHaveCount(1);
  });
});

// Home and Calendar read the built-in Tasks from Task 13 on.
test('an archived project’s task leaves Home “Due soon” and the Calendar (Review Focus 3)', async ({ page }) => {
  await open(page);
  await setUp(page);
  const dueSoon = page.locator('section', { has: page.locator('.group-title', { hasText: 'Due soon' }) });
  const todayCell = page.locator('.cell', { has: page.locator('.num.today') });

  await page.keyboard.press('Control+1');
  await expect(dueSoon).toContainText('Write brief');
  await page.keyboard.press('Control+3');
  await expect(todayCell).toContainText('Write brief');

  await archiveLaunch(page);

  await page.keyboard.press('Control+1');
  await expect(dueSoon).not.toContainText('Write brief');
  await page.keyboard.press('Control+3');
  await expect(todayCell).not.toContainText('Write brief');
});

test('archiving a page hides the pages under it from the sidebar and search', async ({ page }) => {
  await open(page);
  await tree(page, 'Biology').first().locator('.chev').click();
  await expect(tree(page, 'Cell vocabulary')).toHaveCount(1);

  await archiveInTree(page, 'Biology');
  await expect(tree(page, 'Cell vocabulary')).toHaveCount(0);

  await page.keyboard.press('Control+k');
  await page.keyboard.type('Cell vocabulary');
  // The search runs a moment after typing stops, and finds nothing to show.
  await page.waitForTimeout(400);
  await expect(page.locator('.hit-title', { hasText: /^New page/ }), 'the search ran').toHaveCount(1);
  await expect(page.locator('.hit-title', { hasText: /^Cell vocabulary$/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.hit')).toHaveCount(0);

  await test.step('in Archives the page is listed, and the one under it only when opened', async () => {
    await goTo(page, 'Archives');
    await expect(archived(page, 'Biology')).toContainText('Page');
    await expect(archived(page, 'Cell vocabulary')).toHaveCount(0);
    await archived(page, 'Biology').getByRole('button', { name: 'Show what’s in it' }).click();
    await expect(archived(page, 'Cell vocabulary')).toContainText('Biology');
  });

  await test.step('sorting by a column keeps what went with an item under it', async () => {
    await archiveInTree(page, 'Study plan');
    await goTo(page, 'Archives');
    const name = archives(page).getByRole('button', { name: 'Name', exact: true });
    await name.click();
    await expect.poll(() => archivedNames(page)).toEqual(['Biology', 'Cell vocabulary', 'Study plan']);
    await expect(archives(page).locator('th[aria-sort=ascending]')).toHaveText('Name');
    await name.click();
    await expect.poll(() => archivedNames(page)).toEqual(['Study plan', 'Biology', 'Cell vocabulary']);
  });

  await test.step('Restore brings it back', async () => {
    await archived(page, 'Biology').getByRole('button', { name: 'Restore' }).click();
    await expect(tree(page, 'Biology')).toHaveCount(1);
  });
});

test('rows picked in a table can be archived together', async ({ page }) => {
  await open(page);
  await openTasks(page);
  await addRow(page, 'Old chore');
  await rowOf(page, 'Old chore').hover();
  await rowOf(page, 'Old chore').locator('.pick').click();
  await page.locator('.bulk').getByRole('button', { name: 'Archive' }).click();
  await expect(rowOf(page, 'Old chore')).toHaveCount(0);
  await expect(page.locator('.toast', { hasText: 'Archived “Old chore”' })).toBeVisible();

  await goTo(page, 'Archives');
  await expect(archived(page, 'Old chore')).toContainText('Task');
  await expect(archived(page, 'Old chore')).toContainText('Tasks');
});

test('the built-in databases have no Archive or Move to trash item; a database of your own does', async ({ page }) => {
  await open(page);
  await page.locator('.sidebar .db-row', { hasText: 'Tasks' }).click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Archive' })).toHaveCount(0);
  await expect(page.getByRole('menuitem', { name: 'Move to trash' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menuitem')).toHaveCount(0);

  await page.locator('.sidebar .db-row', { hasText: 'Reading list' }).click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Move to trash' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(page.locator('.sidebar .db-row', { hasText: 'Reading list' })).toHaveCount(0);
});

test('an archived page leaves Home’s to-dos and Recent pages, and its tag’s pages', async ({ page }) => {
  await open(page);
  const section = (name: string) => page.locator('section', { has: page.locator('.group-title', { hasText: name }) });
  const tagPages = page.locator('.view', { has: page.locator('h1.tag-title') });
  // An edit puts it at the top of Recent pages.
  await tree(page, 'Study plan').first().click();
  await title(page).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' 2');
  await expect(title(page)).toHaveText('Study plan 2');

  await page.keyboard.press('Control+1');
  await expect(section('To-dos').locator('.todo-page', { hasText: 'Study plan' })).toHaveCount(1);
  await expect(section('To-dos')).toContainText('Redo practice exam');
  await expect(section('Recent pages').locator('.link-row', { hasText: 'Study plan' })).toHaveCount(1);
  await page.locator('.sidebar .nav-main', { hasText: '#exam' }).click();
  await expect(tagPages).toContainText('Study plan');

  await archiveInTree(page, 'Study plan');

  await page.keyboard.press('Control+1');
  await expect(section('To-dos')).not.toContainText('Redo practice exam');
  await expect(section('To-dos').locator('.todo-page', { hasText: 'Study plan' })).toHaveCount(0);
  await expect(section('Recent pages').locator('.link-row', { hasText: 'Study plan' })).toHaveCount(0);
  await page.locator('.sidebar .nav-main', { hasText: '#exam' }).click();
  await expect(tagPages.locator('h1.tag-title')).toBeVisible();
  await expect(tagPages).not.toContainText('Study plan');
});

test('Archives can be filtered by its columns, with the chips and search', async ({ page }) => {
  await open(page);
  await openTasks(page);
  await addRow(page, 'Old chore');
  await rowOf(page, 'Old chore').hover();
  await rowOf(page, 'Old chore').locator('.pick').click();
  await page.locator('.bulk').getByRole('button', { name: 'Archive' }).click();
  await expect(rowOf(page, 'Old chore')).toHaveCount(0);
  await archiveInTree(page, 'Biology');
  await archiveInTree(page, 'Study plan');
  // Biology was archived three days ago.
  await page.evaluate(() => {
    const key = 'thoughtdesk.devmock.v2';
    const rows = JSON.parse(localStorage.getItem(key)!) as { title: string; archivedAt: number | null }[];
    const bio = rows.find((r) => r.title === 'Biology')!;
    bio.archivedAt = bio.archivedAt! - 3 * 86_400_000;
    localStorage.setItem(key, JSON.stringify(rows));
  });
  await page.reload();
  await page.locator('.sidebar').waitFor();
  await goTo(page, 'Archives');
  await expect.poll(() => archivedNames(page)).toEqual(['Study plan', 'Old chore', 'Biology']);

  const filterBtn = archives(page).getByRole('button', { name: 'Filter', exact: true });
  /** A new rule on `column`, its test left as it starts. */
  const addRule = async (column: string) => {
    // A closed popover fades out first; pressing its button meanwhile would close it, not open it.
    await expect(page.locator('.db-pop')).toHaveCount(0);
    await filterBtn.click();
    await page.click('.db-pop .add');
    const rule = page.locator('.db-pop .item').last();
    await rule.locator('select').first().selectOption({ label: column });
    return rule;
  };
  const clearRules = async () => {
    // A closed popover fades out first; pressing its button meanwhile would close it, not open it.
    await expect(page.locator('.db-pop')).toHaveCount(0);
    await filterBtn.click();
    while (await page.locator('.db-pop .rule').count()) {
      await page.locator('.db-pop .rule .more').first().click();
      await page.getByRole('menuitem', { name: 'Delete' }).click();
    }
    await page.keyboard.press('Escape');
  };

  await test.step('Type is Task', async () => {
    const rule = await addRule('Type');
    await rule.locator('.choice', { hasText: 'Task' }).click();
    await page.keyboard.press('Escape');
    await expect.poll(() => archivedNames(page)).toEqual(['Old chore']);
    await expect(filterBtn).toHaveClass(/active/);
    await clearRules();
    await expect.poll(() => archivedNames(page)).toEqual(['Study plan', 'Old chore', 'Biology']);
  });

  await test.step('Archived on is today', async () => {
    const rule = await addRule('Archived on');
    await rule.getByRole('combobox', { name: 'Day' }).selectOption({ label: 'Today' });
    await page.keyboard.press('Escape');
    await expect.poll(() => archivedNames(page)).toEqual(['Study plan', 'Old chore']);
  });

  await test.step('with a chip and a search too', async () => {
    await archives(page).getByRole('radio', { name: 'Resources', exact: true }).click();
    await expect.poll(() => archivedNames(page)).toEqual(['Study plan', 'Old chore']);
    await archives(page).getByPlaceholder('Filter archives').fill('chore');
    await expect.poll(() => archivedNames(page)).toEqual(['Old chore']);
  });
});
