// Databases: Notion-style filter groups. A view filtered on
// "Status is Done OR (Priority is High AND Due is empty)", kept across a
// reload, shown as one "Advanced filter" chip, and nested no deeper than three.
import type { Page } from '@playwright/test';
import { test, expect, open } from './fixtures';

async function newDatabase(page: Page, template: string, name: string) {
  await page.click('.section-head:has-text("Resources") .section-add', { force: true });
  await page.getByRole('menuitem', { name: 'New database' }).click();
  await page.click(`.tile:has-text("${template}")`);
  await page.waitForTimeout(500);
  await page.keyboard.type(name);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
}

async function addRows(page: Page, titles: string[]) {
  for (const t of titles) {
    await page.click('button.new');
    await page.waitForTimeout(300);
    await page.keyboard.type(t);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
  }
}

/** Sets cells by row title and property id, through the app's own database module. */
async function setCells(page: Page, cells: Record<string, Record<string, unknown>>) {
  await page.evaluate(async (cells) => {
    // @ts-expect-error served by the dev server, and the same module instance the app uses
    const { databases } = await import('/src/lib/databases.svelte.ts');
    // @ts-expect-error as above
    const { store } = await import('/src/lib/store.svelte.ts');
    const title = (r: { id: string }) => store.byId.get(r.id)?.title ?? '';
    const db = (Object.values(databases.schemas) as { id: string }[]).find((d) => databases.rowsOf(d.id).some((r: { id: string }) => title(r) === 'Alpha'))!;
    const changes = [];
    for (const row of databases.rowsOf(db.id)) {
      for (const [prop, value] of Object.entries(cells[title(row)] ?? {})) changes.push({ row, prop: databases.prop(db.id, prop), value });
    }
    databases.set(changes, { undo: false, automate: false });
  }, cells);
}

/** Points the rule in `row` (a `.rule` locator) at a property, a test and, for choices, one value. */
async function setRule(rule: ReturnType<Page['locator']>, prop: string, op?: string, choice?: string) {
  await rule.locator('select[aria-label="Property"]').selectOption({ label: prop });
  if (op) await rule.locator('select[aria-label="Test"]').selectOption({ label: op });
  if (choice) await rule.locator('xpath=following-sibling::div[contains(@class,"value")][1]').locator('.choice', { hasText: choice }).click();
}

test('a nested and/or filter: built, counted, kept across a reload, nested at most three deep', async ({ page }) => {
  await open(page);
  await newDatabase(page, 'Tasks', 'Chores');
  await page.click('.tab:has-text("All tasks")');
  await addRows(page, ['Alpha', 'Bravo', 'Charlie', 'Delta']);
  await expect(page.locator('.tr')).toHaveCount(4);
  // Alpha: done. Bravo: high, no due date. Charlie: high but due. Delta: low, no due date.
  await setCells(page, {
    Alpha: { status: 'done', priority: 'high', due: { start: '2026-12-03' } },
    Bravo: { status: 'todo', priority: 'high' },
    Charlie: { status: 'todo', priority: 'high', due: { start: '2026-12-04' } },
    Delta: { status: 'doing', priority: 'low' },
  });

  await test.step('build Status is Done OR (Priority is High AND Due is empty)', async () => {
    await page.click('.tools .icon-btn[aria-label="Filter"]');
    const panel = page.locator('.popover .filters');
    await panel.locator('button:has-text("Add filter rule")').click();
    await setRule(panel.locator('.rule').first(), 'Status', undefined, 'Done');

    await panel.locator('button.add-group').first().click();
    const group = panel.locator('.group-box').first();
    await setRule(group.locator('.rule').first(), 'Priority', undefined, 'High');
    await group.locator('button:has-text("Add filter rule")').click();
    await setRule(group.locator('.rule').nth(1), 'Due', 'is empty');

    // The second row's connector sets the root's match; the group's own stays "and".
    await panel.locator('select[aria-label="Rows must match"]').first().selectOption({ label: 'Or' });
    await expect(group.locator('select[aria-label="Rows must match"]')).toHaveValue('and');
    await page.keyboard.press('Escape');
  });

  await test.step('two rows pass, under one Advanced filter chip', async () => {
    await expect(page.locator('.tr')).toHaveCount(2);
    await expect(page.locator('.chips .count')).toHaveText('2 of 4');
    await expect(page.locator('.chips .chip', { hasText: 'Advanced filter (3 rules)' })).toBeVisible();
  });

  await test.step('the same after a reload', async () => {
    // A view's settings are saved 400 ms after the last change.
    await page.waitForTimeout(600);
    await page.reload();
    await page.locator('.sidebar').waitFor();
    await page.click('.sidebar >> text=Chores');
    await page.click('.tab:has-text("All tasks")');
    await expect(page.locator('.tr')).toHaveCount(2);
    await expect(page.locator('.chips .chip', { hasText: 'Advanced filter (3 rules)' })).toBeVisible();
  });

  await test.step('a group three deep offers no further group', async () => {
    await page.locator('.chips .chip', { hasText: 'Advanced filter' }).click();
    const panel = page.locator('.popover .filters');
    const second = panel.locator('.group-box').first();
    await expect(second.locator('button.add-group')).toHaveCount(1);
    await second.locator('button.add-group').click();
    const third = second.locator('.group-box').first();
    await expect(third.locator('.rule')).toHaveCount(1);
    await expect(third.locator('button:has-text("Add filter rule")')).toBeVisible();
    await expect(third.locator('button.add-group')).toHaveCount(0);
    // Nor can a rule at that depth be turned into a group.
    await third.locator('.rule .more').first().click();
    await expect(page.locator('.menu .item:has-text("Duplicate")')).toBeVisible();
    await expect(page.locator('.menu .item:has-text("Turn into group")')).toHaveCount(0);
  });
});
