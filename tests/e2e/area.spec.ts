// Areas: any page can sit in one (the chip under its title), a task or note
// takes its project's Area unless it has its own, and an Area's screen lists
// what's in it. Deleting an Area for good unlinks everything that was in it.
import type { Page } from '@playwright/test';
import { test, expect, open } from './fixtures';

const tree = (page: Page, name: string) => page.locator('[role=tree][aria-label=Pages] .row', { hasText: name });
const title = (page: Page) => page.locator('.scroller h1.title');
const rowOf = (page: Page, name: string) => page.locator('.tr', { hasText: name });
const colOf = async (page: Page, name: string) => (await page.locator('.head .th').allTextContents()).findIndex((t) => t.trim().startsWith(name));
const cellOf = async (page: Page, row: string, col: string) => rowOf(page, row).locator(`.td[data-c="${await colOf(page, col)}"]`);
const chip = (page: Page) => page.getByTestId('area-chip');

/** Opens a built-in database: Projects and Areas from their sections' table button, the others from Databases. */
async function openDatabase(page: Page, name: 'Areas' | 'Projects' | 'Tasks' | 'Notes') {
  if (name === 'Projects' || name === 'Areas') await page.locator('.sidebar').getByRole('button', { name: `Open ${name} as a table` }).click();
  else await page.locator('.sidebar .db-row', { hasText: name }).click();
  await expect(title(page)).toHaveText(name);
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

/** Picks an Area in a row's Area cell. */
async function setAreaCell(page: Page, row: string, area: string) {
  await (await cellOf(page, row, 'Area')).click();
  await page.locator('.db-pop .pop-item', { hasText: area }).click();
}

/** Links a task to a project in its Project cell. */
async function setProjectCell(page: Page, row: string, project: string) {
  await (await cellOf(page, row, 'Project')).click();
  await page.locator('.db-pop').getByText(project, { exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(await cellOf(page, row, 'Project')).toContainText(project);
}

/** Opens a row of the open table as a page. */
async function openRow(page: Page, name: string) {
  await rowOf(page, name).hover();
  await rowOf(page, name).locator('.open[data-tip="Open in side peek"]').click();
  // Rows open in the side peek; its button opens the full page.
  await page.click('.peek-head .expand');
  await expect(title(page)).toHaveText(name);
}

/** Areas X and Y, a project "Launch" in X, and a task "Write brief" in that project. */
async function setUp(page: Page) {
  await openDatabase(page, 'Areas');
  await addRow(page, 'Marketing');
  await addRow(page, 'Sales');
  await openDatabase(page, 'Projects');
  await addRow(page, 'Launch');
  await setAreaCell(page, 'Launch', 'Marketing');
  await expect(await cellOf(page, 'Launch', 'Area')).toContainText('Marketing');
  await openDatabase(page, 'Tasks');
  await page.click('.tab:has-text("By due date")');
  await addRow(page, 'Write brief');
  await setProjectCell(page, 'Write brief', 'Launch');
}

/** Opens an Area's screen from the chip on the open page. */
async function openAreaFromChip(page: Page, area: string) {
  await chip(page).click();
  await page.getByRole('menuitem', { name: `Open ${area}` }).click();
  await expect(page.getByTestId('area-view').locator('h1.view-title')).toHaveText(area);
}

test('a page, a project and a task sit in Areas', async ({ page }) => {
  await open(page);
  await setUp(page);

  await test.step('a task in a project takes its Area, dimmed, with where it came from', async () => {
    const cell = await cellOf(page, 'Write brief', 'Area');
    await expect(cell).toContainText('Marketing');
    await expect(cell.locator('.pill')).toHaveClass(/inherited/);
    await expect(cell.locator('.pill')).toHaveAttribute('data-tip', 'From project Launch');
    await openRow(page, 'Write brief');
    await expect(chip(page)).toContainText('Marketing');
    await expect(chip(page)).toHaveClass(/inherited/);
    await expect(chip(page)).toHaveAttribute('data-tip', 'From project Launch');
  });

  await test.step("the task is on Marketing's screen, under Tasks, and the project under Projects", async () => {
    await openAreaFromChip(page, 'Marketing');
    await expect(page.getByTestId('area-tasks')).toContainText('Write brief');
    await expect(page.getByTestId('area-projects')).toContainText('Launch');
  });

  await test.step('a plain page put in an Area shows under its Resources', async () => {
    await tree(page, 'Getting started').first().click();
    await expect(title(page)).toHaveText('Getting started');
    await expect(chip(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Add area' }).click();
    await page.getByRole('menuitem', { name: 'Sales' }).click();
    await expect(chip(page)).toContainText('Sales');
    await expect(chip(page)).not.toHaveClass(/inherited/);
    await openAreaFromChip(page, 'Sales');
    await expect(page.getByTestId('area-resources')).toContainText('Getting started');
    await expect(page.getByTestId('area-tasks')).not.toContainText('Write brief');
  });

  await test.step("setting the task's own Area to Sales moves it there", async () => {
    await openDatabase(page, 'Tasks');
    await page.click('.tab:has-text("By due date")');
    await setAreaCell(page, 'Write brief', 'Sales');
    const cell = await cellOf(page, 'Write brief', 'Area');
    await expect(cell).toContainText('Sales');
    await expect(cell.locator('.pill')).not.toHaveClass(/inherited/);
    await openRow(page, 'Write brief');
    await openAreaFromChip(page, 'Sales');
    await expect(page.getByTestId('area-tasks')).toContainText('Write brief');
  });

  await test.step('a filter on Area goes by the Area a row ends up in', async () => {
    await openDatabase(page, 'Projects');
    await addRow(page, 'Hiring');
    await openDatabase(page, 'Tasks');
    await page.click('.tab:has-text("By due date")');
    await addRow(page, 'Post the job');
    await setProjectCell(page, 'Post the job', 'Launch');
    await page.click('.tools .icon-btn[aria-label="Filter"]');
    await page.click('.db-pop .add');
    await page.locator('.db-pop select').first().selectOption({ label: 'Area' });
    await page.locator('.db-pop .choice', { hasText: 'Marketing' }).click();
    await page.keyboard.press('Escape');
    await expect(rowOf(page, 'Post the job'), 'inherits Marketing from Launch').toHaveCount(1);
    await expect(rowOf(page, 'Write brief'), 'its own Area is Sales').toHaveCount(0);
  });
});

test('deleting an Area for good unlinks what was in it (Review Focus 5)', async ({ page }) => {
  await open(page);
  await setUp(page);

  await test.step("open Marketing's screen in a tab of its own", async () => {
    await openRow(page, 'Write brief');
    await openAreaFromChip(page, 'Marketing');
    await page.locator('.main-pane [data-tip="New tab"]').click();
    await expect(page.locator('.main-pane .strip [role=tab]')).toHaveCount(2);
  });

  await test.step('delete Marketing for good', async () => {
    await openDatabase(page, 'Areas');
    await rowOf(page, 'Marketing').hover();
    await rowOf(page, 'Marketing').locator('.pick').click();
    await page.click('.bulk .destructive');
    await expect(rowOf(page, 'Marketing')).toHaveCount(0);
    await page.click('.titlebar .trash');
    await page.locator('.group-row.item', { hasText: 'Marketing' }).getByRole('button', { name: 'Delete permanently' }).click();
    await page.click('button[type=submit]:has-text("Delete")');
    await expect(page.locator('.group-row.item', { hasText: 'Marketing' })).toHaveCount(0);
    await page.getByRole('dialog', { name: 'Trash' }).getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog', { name: 'Trash' })).toHaveCount(0);
  });

  await test.step("the project's Area is empty and the task has none", async () => {
    await openDatabase(page, 'Projects');
    await expect(await cellOf(page, 'Launch', 'Area')).toHaveText('');
    await openDatabase(page, 'Tasks');
    await page.click('.tab:has-text("By due date")');
    await expect(await cellOf(page, 'Write brief', 'Area')).toHaveText('');
    await openRow(page, 'Write brief');
    await expect(chip(page)).toHaveCount(0);
  });

  await test.step("Marketing's old screen shows that it's gone", async () => {
    // Its tab no longer knows the name.
    await page.locator('.main-pane .strip [role=tab]').first().click();
    await expect(page.getByTestId('area-gone')).toBeVisible();
    await expect(page.locator('.main-pane .strip [role=tab]').first()).toHaveText('Area');
  });
});

test('a user database can sit in an Area, and shows under its Resources', async ({ page }) => {
  await open(page);
  await openDatabase(page, 'Areas');
  await addRow(page, 'Marketing');
  await page.locator('.sidebar .db-row', { hasText: 'Reading list' }).click();
  await expect(title(page)).toHaveText('Reading list');
  await expect(chip(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Add area' }).click();
  await page.getByRole('menuitem', { name: 'Marketing' }).click();
  await expect(chip(page)).toContainText('Marketing');
  await openAreaFromChip(page, 'Marketing');
  await expect(page.getByTestId('area-resources')).toContainText('Reading list');

  await test.step('the built-in databases have no Area', async () => {
    await openDatabase(page, 'Tasks');
    await expect(page.getByRole('button', { name: 'Add area' })).toHaveCount(0);
  });
});

const invoke = <T>(p: Page, cmd: string, args: object = {}) =>
  p.evaluate(([cmd, args]) => (window as any).__TAURI_INTERNALS__.invoke(cmd, args) as Promise<T>, [cmd, args] as const);

test('a retired course property loads empty, marked Legacy, and can be retyped or deleted', async ({ page }) => {
  await open(page);
  // A database made before school mode went: a course property with a value in it.
  const pages = await invoke<{ id: string; title: string; parentId: string | null }[]>(page, 'list_pages');
  const db = pages.find((p) => p.title === 'Reading list')!;
  const row = pages.find((p) => p.parentId === db.id)!;
  await invoke(page, 'save_property', { dbId: db.id, property: { id: 'oldCourse', name: 'Class', type: 'course', config: {}, sortKey: 'z' } });
  await invoke(page, 'update_rows', { changes: [{ id: row.id, cells: { oldCourse: 'course-1234' } }] });
  await page.reload();
  await page.locator('.sidebar').waitFor();

  await page.locator('.sidebar .db-row', { hasText: 'Reading list' }).click();
  await page.click('.tab:has-text("Table")');
  const head = page.locator('.head .th', { hasText: 'Class' });
  await expect(head).toContainText('Legacy');
  const col = await colOf(page, 'Class');
  for (const text of await page.locator(`.td[data-c="${col}"]`).allInnerTexts()) expect(text.trim()).toBe('');
  await expect(page.locator('.grid')).not.toContainText('course-1234');

  await test.step('its menu offers only its type, hiding and deleting', async () => {
    await head.click();
    const menu = page.locator('.db-pop').last();
    await expect(menu).toContainText('retired course property');
    await expect(menu.getByRole('button', { name: 'Sort ascending' })).toHaveCount(0);
    await expect(menu.getByRole('button', { name: 'Duplicate' })).toHaveCount(0);
    await menu.getByRole('button', { name: /Type/ }).click();
    await page.locator('.db-pop .pop-item').filter({ has: page.locator('.grow', { hasText: /^Text$/ }) }).click();
    await expect(page.locator('.head .th', { hasText: 'Class' })).not.toContainText('Legacy');
  });

  await test.step('or it can be deleted', async () => {
    await invoke(page, 'save_property', { dbId: db.id, property: { id: 'older', name: 'Seminar', type: 'course', config: {}, sortKey: 'zz' } });
    await page.reload();
    await page.locator('.sidebar').waitFor();
    await page.locator('.sidebar .db-row', { hasText: 'Reading list' }).click();
    await page.click('.tab:has-text("Table")');
    await page.locator('.head .th', { hasText: 'Seminar' }).click();
    await page.locator('.db-pop').last().getByRole('button', { name: 'Delete property' }).click();
    await expect(page.locator('.head .th', { hasText: 'Seminar' })).toHaveCount(0);
  });
});

test('a project in an archived Area shows “archived”, until the Area is restored', async ({ page }) => {
  await open(page);
  await setUp(page);
  await openDatabase(page, 'Areas');
  await rowOf(page, 'Marketing').hover();
  await rowOf(page, 'Marketing').locator('.pick').click();
  await page.locator('.bulk').getByRole('button', { name: 'Archive' }).click();
  await expect(rowOf(page, 'Marketing')).toHaveCount(0);

  await test.step('its cell and chip say so, and its menu shows it ticked', async () => {
    await openDatabase(page, 'Projects');
    const cell = await cellOf(page, 'Launch', 'Area');
    await expect(cell).toContainText('Marketing · archived');
    await cell.click();
    const current = page.locator('.db-pop .pop-item', { hasText: 'Marketing · archived' });
    await expect(current).toBeDisabled();
    await expect(page.locator('.db-pop .pop-item', { hasText: 'No area' })).toBeVisible();
    await page.keyboard.press('Escape');

    await openRow(page, 'Launch');
    await expect(chip(page)).toHaveText('Marketing · archived');
    await expect(chip(page)).toHaveAttribute('data-tip', 'Area: archived');
    await chip(page).click();
    const item = page.getByRole('menuitem', { name: 'Marketing · archived' });
    await expect(item).toBeDisabled();
    await expect(page.getByRole('menuitem', { name: 'No area' })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  await test.step('restoring the Area takes the marker off', async () => {
    await page.keyboard.press('Control+k');
    await page.keyboard.type('Archives');
    await page.locator('.hit', { hasText: 'Archives' }).first().click();
    await page.getByTestId('archives-view').locator('.a-item', { hasText: 'Marketing' }).getByRole('button', { name: 'Restore' }).click();
    await openDatabase(page, 'Projects');
    await openRow(page, 'Launch');
    await expect(chip(page)).toHaveText('Marketing');
  });
});
