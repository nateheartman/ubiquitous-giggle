// Database automations (Notion parity): triggers, the eight actions, variables,
// the builder refusing an incomplete rule, runs logged with what they sent, a
// failing rule pausing until it's resumed, automations never starting other
// automations, and everything still there after a restart. Webhooks and Slack
// go to the browser stand-in (window.__posts); notifications to
// window.__notifications and the inbox.
import type { Page } from '@playwright/test';
import { test, expect, open } from './fixtures';

const cell = (page: Page, r: number, c: number) => page.locator(`.td[data-r="${r}"][data-c="${c}"]`);
const colOf = async (page: Page, name: string) =>
  (await page.locator('.head .th').allTextContents()).findIndex((t) => t.trim().startsWith(name));
const posts = (page: Page, match: string) => page.evaluate((m) => ((window as any).__posts ?? []).filter((p: any) => p.url.includes(m)), match);

async function openPanel(page: Page) {
  await page.click('.tools .icon-btn[aria-label="Automations"]');
  await expect(page.locator('.ap')).toBeVisible();
}

/** A new rule, open in the builder, starting as "page added" with no actions. */
async function newRule(page: Page, name: string) {
  await openPanel(page);
  await page.click('.ap .pop-item:has-text("New automation")');
  const ed = page.locator('.ap .rule.open .editor');
  await expect(ed).toBeVisible();
  await ed.locator('input[aria-label="Name"]').fill(name);
  await ed.locator('.trigger select').first().selectOption('added');
  // Drop the starting action.
  while (await ed.locator('.al .action').count()) await ed.locator('.al .action').first().locator('button[aria-label="Remove action"]').click();
  return ed;
}

async function addAction(page: Page, type: string) {
  const ed = page.locator('.ap .rule.open .editor');
  await ed.locator('select.add-action').selectOption(type);
  return ed.locator('.al .action').last();
}

async function save(page: Page) {
  const ed = page.locator('.ap .rule.open .editor');
  await expect(ed.locator('.problems')).toHaveCount(0);
  await ed.locator('.buttons .btn.primary').click();
  await page.waitForTimeout(500);
}

async function closePanel(page: Page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
}

async function addRow(page: Page, title: string) {
  await page.click('button.new');
  await page.waitForTimeout(300);
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
}

async function newDatabase(page: Page, template: string, name: string) {
  // ThoughtCraft's sidebar has no Databases section: its top rows have New database.
  await page.locator('.sidebar').getByRole('button', { name: 'New database' }).click();
  await page.click(`.tile:has-text("${template}")`);
  await page.waitForTimeout(500);
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 900 });
});

test('page added: edit property and a webhook, logged with what was sent; a bad rule won’t save', async ({ page }) => {
  await open(page);
  await page.click('.sidebar >> text=Reading list');
  await page.click('.tab:has-text("Table")');

  const ed = await newRule(page, 'New book');
  const set = await addAction(page, 'set');
  await set.locator('select[aria-label="Property"]').selectOption({ label: 'Status' });
  await set.locator('select[aria-label="Value"]').selectOption({ label: 'Want to read' });
  const hook = await addAction(page, 'webhook');

  // The builder says what's wrong and won't save until it's fixed.
  await expect(ed.locator('.problems')).toContainText('http:// or https://');
  await expect(ed.locator('.buttons .btn.primary')).toBeDisabled();
  await hook.locator('input[aria-label="Webhook address"]').fill('http://localhost:9999/hook');
  await save(page);
  await expect(page.locator('.ap .rule .summary').first()).toContainText('New book');
  await expect(page.locator('.ap .rule .summary').first()).toContainText('When a row is added, set Status to Want to read, then send a webhook');
  await closePanel(page);

  await addRow(page, 'Book');
  const st = await colOf(page, 'Status');
  await expect(cell(page, 4, st)).toContainText('Want to read');
  await expect.poll(async () => (await posts(page, '/hook')).length).toBe(1);
  const [sent] = await posts(page, '/hook');
  expect(sent.body).toMatchObject({ automation: 'New book', trigger: 'added', page: { title: 'Book' } });
  expect(sent.body.page.properties.Status).toBe('Want to read');

  await openPanel(page);
  await page.locator('.ap .rule .summary', { hasText: 'New book' }).click();
  await page.click('.ap .rule.open .editor button:has-text("History")');
  const run = page.locator('.ap .run').first();
  await expect(run).toContainText('page added');
  await expect(run).toContainText('OK');
  await run.locator('.run-top').click();
  await expect(run.locator('pre').first()).toContainText('"automation": "New book"');
  await expect(run).toContainText('POST http://localhost:9999/hook → 200');
});

test('a failing rule pauses, says why, and runs again only after Resume; all of it survives a restart', async ({ page }) => {
  await open(page);
  await page.click('.sidebar >> text=Reading list');
  await page.click('.tab:has-text("Table")');

  await newRule(page, 'Ping');
  const hook = await addAction(page, 'webhook');
  await hook.locator('input[aria-label="Webhook address"]').fill('http://localhost:9999/down');
  await save(page);
  await closePanel(page);

  await addRow(page, 'First');
  await expect.poll(async () => (await posts(page, '/down')).length).toBe(1);
  await openPanel(page);
  const rule = page.locator('.ap .rule', { hasText: 'Ping' });
  await expect(rule.locator('.paused-bar')).toContainText("Couldn't reach http://localhost:9999/down");
  await closePanel(page);

  // Paused: a new page doesn't run it.
  await addRow(page, 'Second');
  await page.waitForTimeout(400);
  expect((await posts(page, '/down')).length).toBe(1);

  // The failure is in the inbox (and was a system notification).
  await page.click('.sidebar .inbox-btn');
  await expect(page.locator('.inbox .item').first()).toContainText('Automation paused: Ping');
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => (window as any).__notifications?.some((n: any) => n.title === 'Automation paused: Ping'))).toBe(true);

  // Quit and reopen: the rule, its pause and its history are all still there.
  await page.reload();
  await page.locator('.sidebar').waitFor();
  await page.click('.sidebar >> text=Reading list');
  await page.click('.tab:has-text("Table")');
  await openPanel(page);
  await expect(rule.locator('.paused-bar')).toContainText("Couldn't reach");
  await rule.locator('.summary').click();
  await page.click('.ap .rule.open .editor button:has-text("History")');
  await expect(page.locator('.ap .run').first()).toContainText('Failed');
  await page.click('.ap .rule.open .editor button:has-text("Edit")');

  // Fixed and resumed by hand: it runs again.
  await page.locator('.ap .rule.open input[aria-label="Webhook address"]').fill('http://localhost:9999/hook');
  await save(page);
  await rule.locator('.paused-bar button:has-text("Resume")').click();
  await expect(rule.locator('.paused-bar')).toHaveCount(0);
  await closePanel(page);
  await addRow(page, 'Third');
  await expect.poll(async () => (await posts(page, '/hook')).length).toBe(1);
});

test('deleting a property a rule uses pauses it with the cause', async ({ page }) => {
  await open(page);
  await page.click('.sidebar >> text=Reading list');
  await page.click('.tab:has-text("Table")');
  // The suggested rule: when Status becomes Finished, set Finished to today.
  await openPanel(page);
  await page.click('.ap .pop-item:has-text("New automation")');
  await expect(page.locator('.ap .rule .summary')).toHaveText(/When Status becomes Finished, set Finished to today/);
  await closePanel(page);

  await page.click('.th:has-text("Finished")');
  await page.click('.db-pop .pop-item:has-text("Delete property")');
  await expect(page.locator('.head .th', { hasText: 'Finished' })).toHaveCount(0);

  const st = await colOf(page, 'Status');
  await cell(page, 2, st).click();
  await page.click('.popover .opt:has-text("Finished")');
  await page.keyboard.press('Escape');
  await openPanel(page);
  await expect(page.locator('.ap .rule .paused-bar')).toContainText('no longer exists');
});

test('variables: marking a parent Finished marks its sub-items Finished too', async ({ page }) => {
  await open(page);
  await page.click('.sidebar >> text=Reading list');
  await page.click('.tab:has-text("Table")');
  await page.click('.tools .icon-btn[aria-label="View settings"]');
  await page.click('.popover button:has-text("Turn on")');
  await page.waitForTimeout(400);
  await page.keyboard.press('Escape');
  await cell(page, 1, 0).hover();
  await cell(page, 1, 0).locator('.open[aria-label="Add a sub-item"]').click({ force: true });
  await page.waitForTimeout(300);
  await page.keyboard.type('Part one');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await cell(page, 1, 0).hover();
  await cell(page, 1, 0).locator('.open[aria-label="Add a sub-item"]').click({ force: true });
  await page.waitForTimeout(300);
  await page.keyboard.type('Part two');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);

  const ed = await newRule(page, 'Finish the parts');
  await ed.locator('.trigger select').first().selectOption({ label: 'Status' });
  await ed.locator('.trigger select[aria-label="How it changes"]').selectOption('is');
  await ed.locator('.trigger select[aria-label="Value"]').selectOption({ label: 'Finished' });
  const vars = await addAction(page, 'vars');
  await vars.locator('select[aria-label="Value"]').selectOption({ label: 'Trigger page › Sub-items' });
  const edit = await addAction(page, 'edit');
  await edit.locator('select[aria-label="Which pages"]').selectOption({ label: 'The pages in Variable1' });
  await edit.locator('button:has-text("Edit a property")').click();
  await edit.locator('.cells select[aria-label="Property"]').selectOption({ label: 'Status' });
  await edit.locator('.cells select[aria-label="Value"]').selectOption({ label: 'Finished' });
  await save(page);
  await expect(page.locator('.ap .rule .summary', { hasText: 'Finish the parts' })).toContainText('define Variable1, then edit Variable1 in Reading list');
  await closePanel(page);

  const st = await colOf(page, 'Status');
  await cell(page, 1, st).click();
  await page.click('.popover .opt:has-text("Finished")');
  await page.keyboard.press('Escape');
  const parts = page.locator('.td[data-c="0"]', { hasText: 'Part ' });
  await expect(parts).toHaveCount(2);
  for (const r of [2, 3]) await expect(cell(page, r, st)).toContainText('Finished');
});

test('automations never start automations; a page added by hand does', async ({ page }) => {
  await open(page);
  await newDatabase(page, 'Tasks', 'Tasks');
  await newRule(page, 'Task hook');
  const hook = await addAction(page, 'webhook');
  await hook.locator('input[aria-label="Webhook address"]').fill('http://localhost:9999/tasks');
  await save(page);
  await closePanel(page);

  await page.click('.sidebar >> text=Reading list');
  await page.click('.tab:has-text("Table")');
  await newRule(page, 'Book makes a task');
  const add = await addAction(page, 'add');
  await add.locator('select[aria-label="Database"]').selectOption({ label: 'Tasks' });
  await add.locator('input[aria-label="Title"]').fill('Read {Title}');
  await save(page);
  await closePanel(page);

  await addRow(page, 'Novel');
  // The task is made…
  await page.click('.sidebar >> text=Tasks');
  await page.click('.tab:has-text("All tasks")');
  await expect(page.locator('.td[data-c="0"]', { hasText: 'Read Novel' })).toHaveCount(1);
  // …and doesn't start Tasks' own rule.
  await page.waitForTimeout(400);
  expect((await posts(page, '/tasks')).length).toBe(0);

  await addRow(page, 'Task');
  await expect.poll(async () => (await posts(page, '/tasks')).length).toBe(1);
});

test('a scheduled rule notifies people with the pages a filter finds (Run now), into the inbox', async ({ page }) => {
  await open(page);
  await newDatabase(page, 'Empty database', 'People');
  await addRow(page, 'Alice');
  await page.click('.sidebar >> text=Reading list');
  await page.click('.tab:has-text("Table")');

  const ed = await newRule(page, 'Morning list');
  await ed.locator('.trigger select').first().selectOption('schedule');
  await expect(ed.locator('.trigger')).toContainText('only while ThoughtCraft is open');
  // A schedule can't edit the trigger page.
  await expect(ed.locator('select.add-action option[value="set"]')).toBeDisabled();
  const vars = await addAction(page, 'vars');
  await vars.locator('select[aria-label="Value"]').selectOption('query');
  await vars.locator('button:has-text("Add filter rule")').click();
  await vars.locator('.filters select').first().selectOption({ label: 'Status' });
  await vars.locator('.filters .choice:has-text("Want to read")').click();
  const note = await addAction(page, 'notify');
  await note.locator('select[aria-label="Pick people from"]').selectOption({ label: 'People' });
  await note.locator('select[aria-label="Add a person…"]').selectOption({ label: 'Alice' });
  await note.locator('textarea[aria-label="Message"]').fill('Up next: {$Variable1}');
  await save(page);
  await expect(page.locator('.ap .rule .summary', { hasText: 'Morning list' })).toContainText('Every weekday at 09:00');

  await page.click('.ap .rule.open button:has-text("Run now")');
  await expect.poll(() => page.evaluate(() => (window as any).__notifications?.find((n: any) => n.title === 'For Alice')?.body)).toBe('Up next: The Selfish Gene, Middlemarch');
  await closePanel(page);
  await page.click('.sidebar .inbox-btn');
  await expect(page.locator('.inbox .item').first()).toContainText('Up next: The Selfish Gene, Middlemarch');
});
