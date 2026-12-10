// The side peek: database rows open in a panel over the right of the page
// area, the database stays put, and the modifiers send them elsewhere.
import type { Page } from '@playwright/test';
import { test, expect, open } from './fixtures';

test.use({ viewport: { width: 1360, height: 820 } });

const peekEl = (page: Page) => page.locator('.peek');
const tabsEl = (page: Page) => page.locator('.titlebar [role=tab]');
const openBtn = (page: Page, r: number) => page.locator(`.td[data-r="${r}"] button.open:has-text("Open")`);

/** Makes a Tasks-template database with three rows, shown as a table. */
async function homework(page: Page) {
  await page.click('.section-head:has-text("Resources") .section-add', { force: true });
  await page.getByRole('menuitem', { name: 'New database' }).click();
  await page.click('.tile:has-text("Tasks")');
  await page.waitForTimeout(500);
  await page.keyboard.type('Homework');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  await page.click('.tab:has-text("All tasks")');
  for (const name of ['Essay', 'Lab report', 'Reading']) {
    await page.click('button.new');
    await page.waitForTimeout(300);
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
  }
  await page.keyboard.press('Escape');
  await expect(page.locator('.tr')).toHaveCount(3);
}

/** Opens row `r` from its title cell's Open button (it shows on hover). */
async function clickOpen(page: Page, r: number, modifiers: ('Shift' | 'Alt' | 'ControlOrMeta')[] = []) {
  await page.locator(`.td[data-r="${r}"]`).first().hover();
  await openBtn(page, r).click({ modifiers });
}

test('table rows open in the side peek', async ({ page }) => {
  await open(page);
  await homework(page);
  const crumb = page.locator('.titlebar .crumb.current');

  await test.step('click opens peek', async () => {
    await clickOpen(page, 0);
    await expect(peekEl(page)).toBeVisible();
    await expect(peekEl(page).locator('h1.title')).toHaveText('Essay');
    await expect(crumb).toContainText('Homework');
  });

  await test.step('expand', async () => {
    await page.click('.peek-head .expand');
    await expect(peekEl(page)).toHaveCount(0);
    await expect(crumb).toContainText('Essay');
    await page.click('.sidebar .db-row:has-text("Homework"), [role=tree] .row:has-text("Homework")');
    await expect(crumb).toContainText('Homework');
  });

  await test.step('esc closes', async () => {
    await clickOpen(page, 0);
    await expect(peekEl(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(peekEl(page)).toHaveCount(0);
    await expect(openBtn(page, 0)).toBeFocused();
  });

  await test.step('esc layering', async () => {
    await clickOpen(page, 0);
    await peekEl(page).locator('.ProseMirror').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    await expect(page.locator('.suggest')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.suggest')).toHaveCount(0);
    await expect(peekEl(page)).toBeVisible();
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Escape');
    await expect(peekEl(page)).toHaveCount(0);
  });

  await test.step('click outside closes', async () => {
    await clickOpen(page, 1);
    await expect(peekEl(page).locator('h1.title')).toHaveText('Lab report');
    await page.locator('.titlebar').click({ position: { x: 600, y: 10 } });
    await expect(peekEl(page)).toHaveCount(0);
  });

  await test.step('clicking another row switches the peek', async () => {
    await clickOpen(page, 0);
    await clickOpen(page, 2);
    await expect(peekEl(page)).toHaveCount(1);
    await expect(peekEl(page).locator('h1.title')).toHaveText('Reading');
    await page.click('.peek-head .prev');
    await expect(peekEl(page).locator('h1.title')).toHaveText('Lab report');
    await page.keyboard.press('Escape');
  });

  await test.step('shift opens a tab', async () => {
    // The tab strip only shows once there are two tabs.
    const before = Math.max(1, await tabsEl(page).count());
    await clickOpen(page, 0, ['Shift']);
    await expect(tabsEl(page)).toHaveCount(before + 1);
    await expect(peekEl(page)).toHaveCount(0);
    await expect(page.locator('.titlebar [role=tab][aria-selected=true]')).toContainText('Homework');
  });

  await test.step('alt opens split', async () => {
    await clickOpen(page, 1, ['Alt']);
    await expect(page.locator('.side .pane-head .name')).toHaveText('Lab report');
    await expect(peekEl(page)).toHaveCount(0);
  });

  await test.step('duplicate', async () => {
    await clickOpen(page, 1);
    await expect(peekEl(page).locator('.dup')).toBeVisible();
    await expect(peekEl(page).locator('.ProseMirror')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.click('.side button[aria-label="Close split view"]');
  });

  await test.step('shift on cells still selects', async () => {
    const before = await tabsEl(page).count();
    await page.locator('.td[data-r="0"][data-c="0"]').click();
    await page.locator('.td[data-r="2"][data-c="0"]').click({ modifiers: ['Shift'] });
    await expect(page.locator('.td.in-range').first()).toBeVisible();
    await expect(tabsEl(page)).toHaveCount(before);
  });
});
