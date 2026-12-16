// The sidebar arranged by PARA: Projects, Areas, Resources (databases and
// the page tree) and Archives, under the top items and Favorites.
import type { Page } from '@playwright/test';
import { test, expect, open, CLICK_MOD } from './fixtures';

const sidebar = (page: Page) => page.locator('.sidebar');
const section = (page: Page, name: string) => sidebar(page).locator('section', { has: page.locator('.section-title', { hasText: name }) });
const pagesTree = (page: Page) => sidebar(page).locator('[role=tree][aria-label=Pages]');
const dbRow = (page: Page, name: string) => sidebar(page).locator('.db-row', { hasText: name });
const title = (page: Page) => page.locator('.scroller h1.title');

const invoke = <T>(p: Page, cmd: string, args: object = {}) =>
  p.evaluate(([cmd, args]) => (window as any).__TAURI_INTERNALS__.invoke(cmd, args) as Promise<T>, [cmd, args] as const);

test('the sections come in PARA order, with Tasks among the top items', async ({ page }) => {
  await open(page);
  await expect(sidebar(page).locator('.scroll > section > .section-head:not(.sub) .section-title')).toHaveText(['Favorites', 'Projects', 'Areas', 'Resources', 'Archives', 'Tags']);
  await expect(section(page, 'Resources').locator('.subsection-title')).toHaveText(['Databases', 'Pages']);
  await expect(sidebar(page).locator('.section-title', { hasText: 'Courses' })).toHaveCount(0);
  await expect(sidebar(page).locator('nav.views')).not.toContainText('Assignments');

  await test.step('Databases lists Tasks and Notes first, locked, and not Projects or Areas', async () => {
    const names = section(page, 'Resources').locator('.db-row .label');
    await expect(names.nth(0)).toHaveText('Tasks');
    await expect(names.nth(1)).toHaveText('Notes');
    await expect(dbRow(page, 'Tasks').locator('.lock')).toHaveCount(1);
    await expect(dbRow(page, 'Reading list').locator('.lock')).toHaveCount(0);
    await expect(section(page, 'Resources').locator('.db-row', { hasText: /^Projects$/ })).toHaveCount(0);
    await expect(section(page, 'Resources').locator('.db-row .label', { hasText: /^(Projects|Areas)$/ })).toHaveCount(0);
    await expect(pagesTree(page).locator('.row', { hasText: /^(Tasks|Notes|Projects|Areas)$/ })).toHaveCount(0);
  });

  await test.step('the Tasks item opens the Tasks database', async () => {
    await sidebar(page).locator('nav.views').getByRole('button', { name: 'Tasks' }).click();
    await expect(title(page)).toHaveText('Tasks');
  });
});

test('a database inside a page shows under both Databases and Pages; one at the top level only under Databases', async ({ page }) => {
  await open(page);
  const pages = await invoke<{ id: string; title: string }[]>(page, 'list_pages');
  const host = pages.find((p) => p.title === 'Getting started')!;
  await invoke(page, 'create_database', { parentId: host.id, title: 'Reading notes', icon: '', input: { properties: [], views: [] } });
  await page.reload();
  await sidebar(page).waitFor();

  await expect(dbRow(page, 'Reading notes')).toHaveCount(1);
  // A database at the top level is under Databases only.
  await expect(dbRow(page, 'Reading list')).toHaveCount(1);
  await expect(pagesTree(page).locator('.row', { hasText: 'Reading list' })).toHaveCount(0);
  await pagesTree(page).locator('.row', { hasText: 'Getting started' }).locator('.chev').click();
  await expect(pagesTree(page).locator('.row', { hasText: 'Reading notes' })).toHaveCount(1);
  await pagesTree(page).locator('.row', { hasText: 'Reading notes' }).click();
  await expect(title(page)).toHaveText('Reading notes');
});

test('starring a page adds it to Favorites and leaves it in Pages', async ({ page }) => {
  await open(page);
  const row = pagesTree(page).locator('.row', { hasText: 'Getting started' });
  await row.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Add to Favorites' }).click();
  await expect(section(page, 'Favorites').locator('.row', { hasText: 'Getting started' })).toHaveCount(1);
  await expect(row).toHaveCount(1);
});

test('the table button on Projects opens the Projects database, whose rows the section lists', async ({ page }) => {
  await open(page);
  await section(page, 'Projects').getByRole('button', { name: 'Open Projects as a table' }).click();
  await expect(title(page)).toHaveText('Projects');

  await page.click('button.new');
  await page.waitForTimeout(300);
  await page.keyboard.type('Launch');
  await page.keyboard.press('Enter');
  await expect(section(page, 'Projects').locator('.nav-row', { hasText: 'Launch' })).toHaveCount(1);
});

test('Areas lists the Areas rows, and opening one shows its screen', async ({ page }) => {
  await open(page);
  await section(page, 'Areas').getByRole('button', { name: 'Open Areas as a table' }).click();
  await expect(title(page)).toHaveText('Areas');
  await page.click('button.new');
  await page.waitForTimeout(300);
  await page.keyboard.type('Marketing');
  await page.keyboard.press('Enter');

  await test.step("the table's Open on an Area shows its screen, not the row's page", async () => {
    await page.locator('.tr', { hasText: 'Marketing' }).locator('button.open').click();
    await expect(page.getByTestId('area-view')).toBeVisible();
    await page.getByTestId('area-view').getByRole('button', { name: 'Open page' }).click();
    await expect(title(page)).toHaveText('Marketing');
  });

  await section(page, 'Areas').locator('.nav-row', { hasText: 'Marketing' }).click();
  await expect(page.getByTestId('area-view')).toBeVisible();
  await expect(page.getByTestId('area-view').locator('h1')).toHaveText('Marketing');

  await test.step('⌘-click on an Area opens its screen in a new tab', async () => {
    await sidebar(page).getByRole('button', { name: 'Home' }).click();
    await section(page, 'Areas').locator('.nav-row', { hasText: 'Marketing' }).click({ modifiers: [CLICK_MOD] });
    const tab = page.locator('.main-pane .strip [role=tab]', { hasText: 'Marketing' });
    await expect(tab).toHaveCount(1);
    await tab.click();
    await expect(page.getByTestId('area-view').locator('h1')).toHaveText('Marketing');
  });

  await test.step('right-click on an Area offers its page menu', async () => {
    await section(page, 'Areas').locator('.nav-row', { hasText: 'Marketing' }).click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Add to Favorites' })).toBeVisible();
    await page.keyboard.press('Escape');
  });
});

test('Archives opens the Archives table', async ({ page }) => {
  await open(page);
  await sidebar(page).locator('.section-title', { hasText: 'Archives' }).click();
  await expect(page.getByTestId('archives-view')).toBeVisible();
});

test('Resources can be hidden by right-click, and Undo brings it back', async ({ page }) => {
  await open(page);
  await sidebar(page).locator('.section-title', { hasText: 'Resources' }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Hide from Sidebar' }).click();
  await expect(sidebar(page).locator('.section-title', { hasText: 'Resources' })).toHaveCount(0);
  await expect(pagesTree(page)).toHaveCount(0);
  await page.locator('.toast', { hasText: 'Resources is hidden' }).getByRole('button', { name: 'Undo' }).click();
  await expect(sidebar(page).locator('.section-title', { hasText: 'Resources' })).toHaveCount(1);
  await expect(pagesTree(page)).toHaveCount(1);
});

test('the Resources + asks for a new page or a new database', async ({ page }) => {
  await open(page);
  await section(page, 'Resources').locator('.section-head').first().hover();
  await section(page, 'Resources').getByRole('button', { name: 'New page or database' }).click();
  await expect(page.getByRole('menuitem', { name: 'New page' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'New database' })).toBeVisible();
});
