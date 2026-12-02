// A project's screen reads the built-in databases: the project is a row of
// Projects, its tasks and notes rows of Tasks and Notes that link to it. It
// shows how far along the project is, the properties people added to
// Projects, and opens its tasks as a table without changing Tasks' views.
import type { Page } from '@playwright/test';
import { test, expect, open } from './fixtures';

const sidebar = (page: Page) => page.locator('.sidebar');
const projectRow = (page: Page, name: string) => page.getByTestId('projects-section').locator('.nav-row', { hasText: name });
const view = (page: Page) => page.getByTestId('project-view');
const title = (page: Page) => page.locator('.scroller h1.title');
const rowOf = (page: Page, name: string) => page.locator('.tr', { hasText: name });
const colOf = async (page: Page, name: string) => (await page.locator('.head .th').allTextContents()).findIndex((t) => t.trim().startsWith(name));
const cellOf = async (page: Page, row: string, col: string) => rowOf(page, row).locator(`.td[data-c="${await colOf(page, col)}"]`);

/** Adds a project from the sidebar's Projects +; its screen opens. */
async function addProject(page: Page, name: string) {
  await page.getByTestId('projects-section').getByRole('button', { name: 'New project' }).click();
  await page.getByPlaceholder('Project name').fill(name);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(view(page).locator('h1')).toHaveText(name);
}

/** Adds a task on the open project's screen. */
async function addTask(page: Page, name: string) {
  await view(page).locator('.view-head').getByRole('button', { name: 'Task' }).click();
  await page.getByPlaceholder('Task name').fill(name);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(view(page).locator('.task-row', { hasText: name })).toHaveCount(1);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
}

test('a project screen shows its tasks, progress, own properties and notes from the databases', async ({ page }) => {
  await open(page);
  const progress = page.getByTestId('project-progress');

  await test.step('a new project from the sidebar has no tasks yet', async () => {
    await addProject(page, 'Launch website');
    await expect(progress).toHaveText('No tasks yet');
    await expect(progress.getByRole('progressbar')).toHaveCount(0);
  });

  await test.step('three tasks, one ticked off: 33%', async () => {
    for (const name of ['Draft home page', 'Pick a host', 'Write copy']) await addTask(page, name);
    await expect(progress).toContainText('0 of 3 tasks done · 0%');
    await view(page).locator('.task-row', { hasText: 'Pick a host' }).getByRole('checkbox', { name: 'Mark as done' }).click();
    await expect(progress).toContainText('1 of 3 tasks done · 33%');
    await expect(progress.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '33');
  });

  await test.step('unticking puts it back', async () => {
    const check = view(page).locator('.task-row', { hasText: 'Pick a host' }).getByRole('checkbox');
    await expect(check).toHaveAttribute('aria-checked', 'true');
    await check.click();
    await expect(progress).toContainText('0 of 3 tasks done · 0%');
    await check.click();
    await expect(progress).toContainText('1 of 3 tasks done · 33%');
  });

  await test.step('Open as table shows only its tasks, and Tasks keeps its own views', async () => {
    await view(page).getByRole('button', { name: 'Open as table' }).click();
    await expect(title(page)).toHaveText('Tasks');
    await expect(page.locator('.tr')).toHaveCount(3);
    await expect(page.getByTestId('db-scope')).toContainText('Launch website');
    // Clear (of a search) while pinned leaves the view's own, hidden filters alone.
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.keyboard.type('Pick');
    await expect(page.locator('.tr')).toHaveCount(1);
    await page.locator('.chips').getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(page.locator('.tr')).toHaveCount(3);
    await page.getByTestId('db-scope').getByRole('button', { name: 'Show all' }).click();
    await expect(page.getByTestId('db-scope')).toHaveCount(0);
    // "Unsorted" still has its own filter (tasks in no project): none of these.
    await expect(page.locator('.tab', { hasText: 'Unsorted' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.tr')).toHaveCount(0);
    await page.locator('.sidebar .db-row', { hasText: 'Notes' }).click();
    await page.locator('.sidebar .db-row', { hasText: 'Tasks' }).click();
    await expect(page.getByTestId('db-scope')).toHaveCount(0);
  });

  await test.step('a Budget property added to Projects shows on the screen', async () => {
    await sidebar(page).getByRole('button', { name: 'Open Projects as a table' }).click();
    await expect(title(page)).toHaveText('Projects');
    await page.click('.th.add');
    await page.click('.db-pop .pop-item:has-text("Number")');
    await expect(page.getByRole('textbox', { name: 'Property name' })).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Budget');
    await page.keyboard.press('Enter');
    await expect(page.locator('.head .th', { hasText: 'Budget' })).toBeVisible();

    await projectRow(page, 'Launch website').locator('.nav-main').click();
    const props = view(page).getByTestId('project-props');
    await expect(props.locator('.prop .name', { hasText: 'Budget' })).toBeVisible();
    // The built-in ones have their own places on the screen.
    await expect(props.locator('.prop .name', { hasText: /^(Status|Deadline|Outcome|Progress|Tasks)$/ })).toHaveCount(0);
  });

  await test.step('a note added on the screen is in Notes with its Project set', async () => {
    await view(page).locator('.view-head').getByRole('button', { name: 'Note' }).click();
    await expect(title(page)).toBeFocused();
    await page.keyboard.type('Kickoff notes');
    await expect(title(page)).toHaveText('Kickoff notes');
    await page.locator('.sidebar .db-row', { hasText: 'Notes' }).click();
    await expect(title(page)).toHaveText('Notes');
    await expect(await cellOf(page, 'Kickoff notes', 'Project')).toContainText('Launch website');

    await projectRow(page, 'Launch website').locator('.nav-main').click();
    await expect(view(page).getByTestId('project-notes')).toContainText('Kickoff notes');
  });
});

test('a project id that is gone shows an empty state', async ({ page }) => {
  await open(page);
  await addProject(page, 'Short-lived');
  await projectRow(page, 'Short-lived').locator('.nav-main').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
  await expect(page.getByTestId('project-gone')).toBeVisible();
});

test('renamed properties change nothing: due date, progress and ticking still work (Review Focus 4)', async ({ page }) => {
  await open(page);
  const progress = page.getByTestId('project-progress');
  await addProject(page, 'Renamed');
  await addTask(page, 'Ship it');
  const due = view(page).locator('.task-row', { hasText: 'Ship it' }).locator('.due');

  await test.step('give the task a due date in the Tasks table', async () => {
    await view(page).getByRole('button', { name: 'Open as table' }).click();
    await (await cellOf(page, 'Ship it', 'Due')).click();
    await page.keyboard.type('2026-12-25');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(await cellOf(page, 'Ship it', 'Due')).toContainText('Dec 25');
  });

  /** Renames a column of the open table. */
  async function rename(from: string, to: string) {
    await page.locator('.head .th', { hasText: from }).first().click();
    await expect(page.getByRole('textbox', { name: 'Property name' })).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type(to);
    await page.keyboard.press('Enter');
    await expect(page.locator('.head .th', { hasText: to })).toBeVisible();
  }

  await test.step('rename Tasks "Due" to "Deadline" and Projects "Status" to "Stage"', async () => {
    await rename('Due', 'Deadline');
    await sidebar(page).getByRole('button', { name: 'Open Projects as a table' }).click();
    await expect(title(page)).toHaveText('Projects');
    await rename('Status', 'Stage');
  });

  await test.step('the project screen still reads them', async () => {
    await projectRow(page, 'Renamed').locator('.nav-main').click();
    await expect(due).not.toBeEmpty();
    await expect(progress).toContainText('0 of 1 task done · 0%');
    await view(page).locator('.task-row', { hasText: 'Ship it' }).getByRole('checkbox', { name: 'Mark as done' }).click();
    await expect(progress).toContainText('1 of 1 task done · 100%');
    await view(page).getByRole('button', { name: 'Mark Done' }).click();
    await expect(view(page).getByRole('button', { name: 'Reopen' })).toBeVisible();
    await expect(view(page).locator('.view-sub')).toContainText('Done');
  });
});
