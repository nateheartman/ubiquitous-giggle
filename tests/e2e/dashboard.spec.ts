// Dashboards: built-in databases as linked views on a page. A new row from a
// filtered view takes values only from the filter's "certain" rules (the ones
// every row must pass), so "A AND B" fills both and "A OR B" fills neither.
import type { Page } from '@playwright/test';
import { test, expect, open } from './fixtures';

/** Makes a plain page and opens it. */
async function newPage(page: Page) {
  await page.click('.section-head:has-text("Resources") .section-add', { force: true });
  await page.getByRole('menuitem', { name: 'New page' }).click();
  await page.waitForTimeout(500);
  await page.keyboard.type('Dashboard');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
}

/** Puts a linked view of `database` at the end of the open page. */
async function linkView(page: Page, database: string, tab = 'Board') {
  await page.click('.ProseMirror');
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/linked');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await page.click(`.menu .item:has-text("${database}")`);
  await expect(page.locator('.database-block .dbv')).toHaveCount(1);
  await page.locator(`.database-block .tab:has-text("${tab}")`).first().click();
}

/** Adds rows to the built-in database `role` through the app's own module; returns nothing. */
async function addRows(page: Page, role: string, titles: string[]) {
  await page.evaluate(
    async ([role, titles]) => {
      // @ts-expect-error served by the dev server, and the same module instance the app uses
      const { databases } = await import('/src/lib/databases.svelte.ts');
      for (const title of titles) await databases.addRow(`builtin-${role}`, { title, automate: false });
    },
    [role, titles] as const,
  );
}

/** Points the rule at a property, a test and, for choices, one value. */
async function setRule(rule: ReturnType<Page['locator']>, prop: string, op?: string, choice?: string) {
  await rule.locator('select[aria-label="Property"]').selectOption({ label: prop });
  if (op) await rule.locator('select[aria-label="Test"]').selectOption({ label: op });
  if (choice) await rule.locator('xpath=following-sibling::div[contains(@class,"value")][1]').locator('.choice', { hasText: choice }).click();
}

/** Adds one rule per `[prop, choice]` to the open linked block's filter, joined by `match`. */
async function filterBlock(page: Page, match: 'And' | 'Or', rules: [string, string][]) {
  await page.locator('.database-block .icon-btn[aria-label="Filter"]').click();
  const panel = page.locator('.popover .filters');
  for (const [i, [prop, choice]] of rules.entries()) {
    await panel.locator('button:has-text("Add filter rule")').first().click();
    await setRule(panel.locator('.rule').nth(i), prop, undefined, choice);
  }
  if (rules.length > 1) await panel.locator('select[aria-label="Rows must match"]').first().selectOption({ label: match });
  await page.keyboard.press('Escape');
}

/** Makes a task from the linked block's New button: it opens in the side peek, whose Project and Priority are read, and then the peek is closed. */
async function newTask(page: Page, title: string) {
  await page.locator('.database-block button.new').click();
  await expect(page.locator('.peek h1.title')).toBeVisible();
  await page.keyboard.type(title);
  await page.waitForTimeout(300);
  const field = (name: string) => page.locator('.peek .props .prop', { has: page.locator('.name', { hasText: name }) }).locator('.value');
  const got = { project: (await field('Project').innerText()).trim(), priority: (await field('Priority').innerText()).trim() };
  await page.locator('.peek-head .close').click();
  await expect(page.locator('.peek')).toHaveCount(0);
  await expect(page.locator('.database-block')).toBeVisible();
  return got;
}

test('a Tasks view filtered "Project is Alpha AND Priority is High" makes tasks of both; an OR sets neither', async ({ page }) => {
  await open(page);
  await addRows(page, 'projects', ['Alpha', 'Beta']);
  await newPage(page);
  await linkView(page, 'Tasks');

  await test.step('AND: the new task takes the project and the priority', async () => {
    await filterBlock(page, 'And', [['Project', 'Alpha'], ['Priority', 'High']]);
    expect(await newTask(page, 'And task')).toEqual({ project: 'Alpha', priority: 'High' });
  });

  await test.step('OR: the new task takes neither', async () => {
    await page.locator('.database-block .chips .chip').first().click();
    await page.locator('.popover .filters select[aria-label="Rows must match"]').first().selectOption({ label: 'Or' });
    await page.keyboard.press('Escape');
    expect(await newTask(page, 'Or task')).toEqual({ project: 'Empty', priority: 'Empty' });
  });
});

/** The page titled `title`: its tags and the title of the Area it's filed under. */
async function pageOf(page: Page, title: string) {
  return page.evaluate(async (title) => {
    // @ts-expect-error served by the dev server, and the same module instance the app uses
    const { store } = await import('/src/lib/store.svelte.ts');
    const p = [...store.byId.values()].find((x: { title: string; deletedAt?: number }) => x.title === title && !x.deletedAt) as { tags?: string[]; areaId?: string | null } | undefined;
    return p ? { tags: [...(p.tags ?? [])], area: p.areaId ? (store.byId.get(p.areaId)?.title ?? null) : null } : null;
  }, title);
}

test('a Notes view filtered "Tags has exam" makes notes with that tag', async ({ page }) => {
  await open(page);
  await newPage(page);
  await linkView(page, 'Notes', 'All notes');

  await filterBlock(page, 'And', [['Tags', 'exam']]);
  await page.locator('.database-block button.new').click();
  await page.waitForTimeout(300);
  await page.keyboard.type('Tagged note');
  await page.keyboard.press('Enter');
  await expect(page.locator('.database-block')).toContainText('Tagged note');
  await expect.poll(() => pageOf(page, 'Tagged note')).toEqual({ tags: ['exam'], area: null });
});

test('a Tasks view filtered "Area is Health" files new tasks under that area', async ({ page }) => {
  await open(page);
  await addRows(page, 'areas', ['Health']);
  await newPage(page);
  await linkView(page, 'Tasks', 'Board');
  await filterBlock(page, 'And', [['Area', 'Health']]);
  await page.locator('.database-block button.new').click();
  // The new task opens in the side peek, its title ready to type in.
  await expect(page.locator('.peek h1.title')).toBeFocused();
  await page.keyboard.type('Run');
  await page.waitForTimeout(400);
  await expect.poll(() => pageOf(page, 'Run')).toEqual({ tags: [], area: 'Health' });
});
