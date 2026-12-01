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

/** Opens a built-in database from the sidebar's Databases. */
async function openDatabase(page: Page, name: 'Areas' | 'Projects' | 'Tasks' | 'Notes') {
  await page.locator('.sidebar .db-row', { hasText: name }).click();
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
  await rowOf(page, name).locator('.open[data-tip="Open as a page"]').click();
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
    await page.locator('.titlebar .new-tab').click();
    await expect(page.locator('.titlebar [role=tab]')).toHaveCount(2);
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
    await page.locator('.titlebar [role=tab]').first().click();
    await expect(page.getByTestId('area-gone')).toBeVisible();
    await expect(page.locator('.titlebar [role=tab]').first()).toHaveText('Area');
  });
});
