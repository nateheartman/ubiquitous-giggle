// School mode is gone: one set of words, no Courses or Assignments, and the
// ways in to tasks (search, the / menu, Home's setup card) make rows of Tasks.
// Settings an older version kept for the school list carry over to Tasks.
import type { Page } from '@playwright/test';
import { test, expect, open, MOD } from './fixtures';

const palette = (page: Page) => page.getByPlaceholder('Search pages, tasks, events and files');

test('Settings has no School or Work switch and no Courses pane', async ({ page }) => {
  await open(page);
  await page.keyboard.press(`${MOD}+Comma`);
  await expect(page.locator('#settings-tab-general')).toBeVisible();
  await expect(page.locator('#settings-tab-courses')).toHaveCount(0);
  await expect(page.locator('.modal')).not.toContainText('School');
  await expect(page.locator('.modal')).not.toContainText('Courses');
});

test('search goes to Tasks and makes a task; the / menu adds one and links it', async ({ page }) => {
  await open(page);

  await test.step('Go To › Tasks opens the Tasks database', async () => {
    await page.keyboard.press('Control+k');
    await palette(page).fill('tasks');
    await page.locator('.hit', { hasText: 'Tasks' }).filter({ has: page.locator('.hit-title', { hasText: /^Tasks$/ }) }).first().click();
    await expect(page.locator('.scroller h1', { hasText: 'Tasks' })).toBeVisible();
  });

  await test.step('New task “…” in search adds a row to Tasks and opens it', async () => {
    await page.keyboard.press('Control+k');
    await palette(page).fill('Book the venue');
    await page.locator('.hit', { hasText: 'New task “Book the venue”' }).click();
    await expect(page.locator('h1.title', { hasText: 'Book the venue' })).toBeVisible();
    await expect(page.locator('.scroller')).toContainText('Status');
  });

  await test.step('/task asks for a name and links the new task in the page', async () => {
    await page.keyboard.press('Control+n');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/task');
    await page.waitForTimeout(300);
    await page.keyboard.press('Enter');
    await page.getByPlaceholder('Task name').fill('Send the agenda');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.locator('.prose .chip.page', { hasText: 'Send the agenda' })).toBeVisible();
    await page.keyboard.press('Control+2');
    await expect(page.locator('.tr', { hasText: 'Send the agenda' })).toBeVisible();
  });
});

test('a link to an assignment from before reads as a task that is not here', async ({ page }) => {
  await open(page, '?fresh');
  await page.keyboard.press('Control+n');
  await page.keyboard.press('Enter');
  await page.evaluate(() => (window as any).__editor.chain().focus('end').insertContent({ type: 'mention', attrs: { id: 'gone-assignment', kind: 'assignment' } }).run());
  await expect(page.locator('.prose .chip.missing')).toHaveText('Task not here');
});

test('the setup card on Home adds an Area', async ({ page }) => {
  await open(page, '?fresh');
  await page.keyboard.press('Control+1');
  const card = page.locator('.setup');
  await expect(card).toContainText('Add your areas');
  await card.getByRole('button', { name: 'Add an area' }).click();
  await page.getByPlaceholder('Area name').fill('Operations');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('.scroller h1', { hasText: 'Operations' })).toBeVisible();
  await page.keyboard.press('Control+1');
  await expect(card.locator('.step.done', { hasText: 'Add your areas' })).toBeVisible();
});

test("an older version's reminder choice and ⌘2 shortcut carry over to Tasks", async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    localStorage.setItem('thoughtdesk.prefs.v1', JSON.stringify({ welcomed: true, remindAssignments: 'morning', assignmentScope: 'all', shortcuts: { goAssignments: 'Mod+Digit9' } }));
    sessionStorage.setItem('seeded', '1');
  });
  await open(page);

  await test.step('the old shortcut opens Tasks', async () => {
    await page.keyboard.press('Control+9');
    await expect(page.locator('.scroller h1', { hasText: 'Tasks' })).toBeVisible();
  });

  await test.step('the reminder choice shows under Tasks', async () => {
    await page.keyboard.press(`${MOD}+Comma`);
    await page.locator('#settings-tab-calendar').click();
    const tasks = page.getByRole('radiogroup', { name: 'Task reminders' });
    await expect(tasks.getByRole('radio', { name: 'That Morning' })).toHaveAttribute('aria-checked', 'true');
  });

  await test.step('the old names are not kept', async () => {
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('thoughtdesk.prefs.v1') ?? '{}'));
    expect(saved.remindTasks).toBe('morning');
    expect(saved.shortcuts.goTasks).toBe('Mod+Digit9');
    expect(saved).not.toHaveProperty('remindAssignments');
    expect(saved).not.toHaveProperty('assignmentScope');
    expect(saved.shortcuts).not.toHaveProperty('goAssignments');
  });
});
