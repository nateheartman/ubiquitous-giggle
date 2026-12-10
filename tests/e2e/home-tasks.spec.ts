// Home, the Calendar, Quick Capture and .ics import read and write the
// built-in Tasks and Notes databases. Fields are found by their ids, so
// renaming them changes nothing. Home can be any page.
import type { Page } from '@playwright/test';
import { test, expect, open } from './fixtures';

const sidebar = (page: Page) => page.locator('.sidebar');
const title = (page: Page) => page.locator('.scroller h1.title');
const rowOf = (page: Page, name: string) => page.locator('.tr', { hasText: name });
const colOf = async (page: Page, name: string) => (await page.locator('.head .th').allTextContents()).findIndex((t) => t.trim().startsWith(name));
const cellOf = async (page: Page, row: string, col: string) => rowOf(page, row).locator(`.td[data-c="${await colOf(page, col)}"]`);
const dueSoon = (page: Page) => page.locator('section', { has: page.locator('.group-title', { hasText: 'Due soon' }) });
const view = (page: Page) => page.getByTestId('project-view');

const invoke = <T>(p: Page, cmd: string, args: object = {}) =>
  p.evaluate(([cmd, args]) => (window as any).__TAURI_INTERNALS__.invoke(cmd, args) as Promise<T>, [cmd, args] as const);

/** Tomorrow as the app stores dates ("2026-12-03"), in the page's own time zone. */
const tomorrow = (page: Page) =>
  page.evaluate(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });

/** Opens a built-in database from the sidebar, on one of its views. */
async function openDatabase(page: Page, name: 'Tasks' | 'Notes', tab?: string) {
  await sidebar(page).locator('.db-row', { hasText: name }).click();
  await expect(title(page)).toHaveText(name);
  if (tab) await page.click(`.tab:has-text("${tab}")`);
}

/** The Calendar's month cell for `date`, moving on a month when it isn't on screen. */
async function calendarCell(page: Page, date: string) {
  await page.keyboard.press('Control+3');
  const cell = page.locator(`.cell[data-date="${date}"]`);
  await expect(page.locator('.cell').first()).toBeVisible();
  if (!(await cell.count())) await page.getByRole('button', { name: 'Next month' }).click();
  return cell;
}

/** Adds a project from the sidebar's Projects +; its screen opens. */
async function addProject(page: Page, name: string) {
  await page.getByTestId('projects-section').getByRole('button', { name: 'New project' }).click();
  await page.getByPlaceholder('Project name').fill(name);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(view(page).locator('h1')).toHaveText(name);
}

test('a task due tomorrow shows in Home “Due soon” and on the Calendar', async ({ page }) => {
  await open(page);
  await openDatabase(page, 'Tasks');
  await page.click('button.new');
  await page.waitForTimeout(300);
  await page.keyboard.type('Call the printer');
  await page.keyboard.press('Enter');
  await expect(rowOf(page, 'Call the printer')).toHaveCount(1);

  const find = async () => (await invoke<{ id: string; title: string }[]>(page, 'list_pages')).find((p) => p.title === 'Call the printer');
  await expect.poll(find, { message: 'the title is saved' }).toBeTruthy();
  const day = await tomorrow(page);
  await invoke(page, 'update_rows', { changes: [{ id: (await find())!.id, cells: { due: { start: day } } }] });
  await page.reload();
  await sidebar(page).waitFor();

  await page.keyboard.press('Control+1');
  await expect(dueSoon(page).locator('.task-row', { hasText: 'Call the printer' })).toContainText('Tomorrow');
  await expect(page.locator('.view-sub')).toContainText('1 due this week');

  await test.step('“See all” opens the Tasks database', async () => {
    await dueSoon(page).getByRole('button', { name: 'Tasks' }).click();
    await expect(title(page)).toHaveText('Tasks');
  });

  await test.step('ticking it off on Home takes it out of “Due soon”', async () => {
    await page.keyboard.press('Control+1');
    await dueSoon(page).locator('.task-row', { hasText: 'Call the printer' }).getByRole('checkbox', { name: 'Mark as done' }).click();
    await expect(dueSoon(page).locator('.task-row', { hasText: 'Call the printer' })).toHaveCount(0);
    await page.keyboard.press('Control+z');
  });

  const cell = await calendarCell(page, day);
  await expect(cell).toContainText('Call the printer');
  await expect(cell.locator('.item', { hasText: 'Call the printer' }), 'shown once').toHaveCount(1);
});

test('renamed properties: Home, the Calendar and the project screen still read them (Review Focus 4)', async ({ page }) => {
  await open(page);
  const day = await tomorrow(page);
  await addProject(page, 'Renamed');
  await view(page).locator('.view-head').getByRole('button', { name: 'Task' }).click();
  await page.getByPlaceholder('Task name').fill('Ship it');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(view(page).locator('.task-row', { hasText: 'Ship it' })).toHaveCount(1);

  /** Renames a column of the open table. */
  async function rename(from: string, to: string) {
    await page.locator('.head .th', { hasText: from }).first().click();
    await expect(page.getByRole('textbox', { name: 'Property name' })).toBeFocused();
    await page.keyboard.press('Control+a');
    await page.keyboard.type(to);
    await page.keyboard.press('Enter');
    await expect(page.locator('.head .th', { hasText: to })).toBeVisible();
  }

  await test.step('due tomorrow, then rename Tasks "Due" and Projects "Status"', async () => {
    await view(page).getByRole('button', { name: 'Open as table' }).click();
    await (await cellOf(page, 'Ship it', 'Due')).click();
    await page.keyboard.type(day);
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(await cellOf(page, 'Ship it', 'Due')).not.toBeEmpty();
    await rename('Due', 'Deadline');
    await sidebar(page).getByRole('button', { name: 'Open Projects as a table' }).click();
    await expect(title(page)).toHaveText('Projects');
    await rename('Status', 'Stage');
  });

  await test.step('Home and the Calendar still show the task', async () => {
    await page.keyboard.press('Control+1');
    await expect(dueSoon(page)).toContainText('Ship it');
    await expect(await calendarCell(page, day)).toContainText('Ship it');
  });

  await test.step('the project screen still shows the progress', async () => {
    await page.getByTestId('projects-section').locator('.nav-row', { hasText: 'Renamed' }).locator('.nav-main').click();
    await expect(page.getByTestId('project-progress')).toContainText('0 of 1 task done · 0%');
  });
});

test('Quick Capture: a to-do lands in Tasks › Unsorted, a note in Notes › Inbox', async ({ page }) => {
  await open(page);

  await test.step('a to-do from Home', async () => {
    await page.keyboard.press('Control+1');
    await page.fill('.capture-card textarea', 'Email the venue');
    await page.keyboard.press('Enter');
    await expect(page.locator('.toast', { hasText: 'Added to Tasks' })).toBeVisible();
    await openDatabase(page, 'Tasks', 'Unsorted');
    await expect(rowOf(page, 'Email the venue')).toHaveCount(1);
  });

  await test.step('a note from the Quick Capture window', async () => {
    await page.keyboard.press('Control+Shift+Space');
    await expect(page.locator('.modal', { hasText: 'Quick Capture' })).toBeVisible();
    await page.click('.modal [role=radio] >> text=Note');
    await page.keyboard.type('Venue ideas');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('The old library has a hall');
    await page.click('.modal-foot >> text=Save');
    await expect(page.locator('.modal', { hasText: 'Quick Capture' })).toHaveCount(0);
    await openDatabase(page, 'Notes', 'Inbox');
    await expect(rowOf(page, 'Venue ideas')).toHaveCount(1);
    await rowOf(page, 'Venue ideas').hover();
    await rowOf(page, 'Venue ideas').locator('.open[data-tip="Open in side peek"]').click();
    // Rows open in the side peek; its button opens the full page.
    await page.click('.peek-head .expand');
    await expect(title(page)).toHaveText('Venue ideas');
    await expect(page.locator('.prose')).toContainText('The old library has a hall');
  });

  await test.step('no Inbox page is made', async () => {
    await expect(page.locator('[role=tree][aria-label=Pages] .row', { hasText: /^Inbox$/ })).toHaveCount(0);
  });
});

test('a page set as Home opens from the Home item, and built-in Home comes back when it’s gone', async ({ page }) => {
  await open(page);
  const home = sidebar(page).locator('.views .nav-main', { hasText: 'Home' });

  await page.keyboard.press('Control+Comma');
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings).toBeVisible();
  await settings.getByRole('button', { name: 'Home page: Built-in Home' }).click();
  await page.getByRole('menuitem', { name: 'Getting started' }).click();
  await expect(settings.getByRole('button', { name: 'Home page: Getting started' })).toBeVisible();
  await settings.getByRole('button', { name: 'Close' }).click();
  await expect(settings).toHaveCount(0);

  await page.keyboard.press('Control+3');
  await home.click();
  await expect(title(page)).toHaveText('Getting started');
  await expect(home.locator('..')).toHaveClass(/active/);

  await test.step('trashed: Home is the built-in one again', async () => {
    await page.locator('[role=tree][aria-label=Pages] .row', { hasText: 'Getting started' }).first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Move to Trash' }).click();
    await home.click();
    await expect(page.locator('h1.view-title')).toHaveText(/Good|Working/);
  });
});

test('importing the same .ics twice makes no duplicates', async ({ page }) => {
  await open(page);
  const day = (await tomorrow(page)).replaceAll('-', '');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:assignment-essay-1',
    `DTSTART;VALUE=DATE:${day}`,
    'SUMMARY:Essay draft',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');

  async function importIt() {
    await page.keyboard.press('Control+3');
    const chooser = page.waitForEvent('filechooser');
    await page.locator('.import-btn').click();
    await (await chooser).setFiles({ name: 'school.ics', mimeType: 'text/calendar', buffer: Buffer.from(ics) });
    const sheet = page.getByRole('dialog', { name: 'Import Calendar' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('radio', { name: 'Task', exact: true })).toBeChecked();
    return sheet;
  }

  const first = await importIt();
  await first.getByRole('button', { name: 'Import 1' }).click();
  await expect(page.locator('.toast', { hasText: '1 added' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Import Calendar' })).toHaveCount(0);

  const again = await importIt();
  await expect(again.locator('.chip', { hasText: 'Update' })).toBeVisible();
  await again.getByRole('button', { name: 'Import 1' }).click();
  await expect(page.locator('.toast', { hasText: '1 updated' })).toBeVisible();

  await openDatabase(page, 'Tasks', 'By due date');
  await expect(rowOf(page, 'Essay draft')).toHaveCount(1);
});
