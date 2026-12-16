// The side peek: database rows open in a panel over the right of the page
// area, the database stays put, and the modifiers send them elsewhere.
import type { Page } from '@playwright/test';
import { test, expect, open } from './fixtures';

test.use({ viewport: { width: 1360, height: 820 } });

const peekEl = (page: Page) => page.locator('.peek');
const tabsEl = (page: Page) => page.locator('.main-pane .strip [role=tab]');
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
  const crumb = page.locator('.main-pane .strip [role=tab][aria-selected=true]');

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
    await page.locator('.sidebar .db-row', { hasText: 'Homework' }).first().click();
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
    await page.mouse.click(600, 10);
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
    await expect(page.locator('.main-pane .strip [role=tab][aria-selected=true]')).toContainText('Homework');
  });

  await test.step('alt opens split', async () => {
    await clickOpen(page, 1, ['Alt']);
    await expect(page.locator('.side .strip [role=tab][aria-selected=true]')).toHaveText('Lab report');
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

test('board cards peek, step, and follow the view setting', async ({ page }) => {
  await open(page);
  await homework(page);
  await page.click('.tab:has-text("Board")');
  const card = (name: string) => page.locator('.card', { hasText: name }).first();
  const crumb = page.locator('.main-pane .strip [role=tab][aria-selected=true]');

  await test.step('board peeks', async () => {
    await card('Essay').click();
    await expect(peekEl(page).locator('h1.title')).toHaveText('Essay');
    await expect(crumb).toContainText('Homework');
  });

  await test.step('switch rows', async () => {
    await page.evaluate(() => {
      const el = document.querySelector('.peek');
      (window as any).__peekEl = el;
    });
    await card('Reading').click();
    await expect(peekEl(page).locator('h1.title')).toHaveText('Reading');
    expect(await page.evaluate(() => (window as any).__peekEl === document.querySelector('.peek'))).toBe(true);
  });

  await test.step('step', async () => {
    await card('Essay').click();
    await expect(page.locator('.peek-head .prev')).toBeDisabled();
    await page.click('.peek-head .next');
    await expect(peekEl(page).locator('h1.title')).toHaveText('Lab report');
    await page.keyboard.press('ControlOrMeta+Shift+KeyJ');
    await expect(peekEl(page).locator('h1.title')).toHaveText('Reading');
    await expect(page.locator('.peek-head .next')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(peekEl(page)).toHaveCount(0);
  });

  await test.step('setting', async () => {
    await page.click('.tools .icon-btn[aria-label="View settings"]');
    await page.locator('.db-pop').last().getByRole('radio', { name: 'Full page' }).click();
    await page.keyboard.press('Escape');
    // A view's settings are saved 400 ms after the last change.
    await page.waitForTimeout(600);
    await card('Essay').click();
    await expect(crumb).toContainText('Essay');
    await expect(peekEl(page)).toHaveCount(0);
    await page.reload();
    await page.waitForTimeout(800);
    await page.locator('.sidebar .db-row', { hasText: 'Homework' }).first().click();
    await page.click('.tab:has-text("Board")');
    await card('Reading').click();
    await expect(crumb).toContainText('Reading');
    await expect(peekEl(page)).toHaveCount(0);
  });
});

test('new cards and linked views peek too', async ({ page }) => {
  await open(page);
  await homework(page);

  await test.step('new card peeks', async () => {
    await page.click('.tab:has-text("Board")');
    await page.click('button.new');
    await expect(peekEl(page)).toBeVisible();
    await expect(peekEl(page).locator('h1.title')).toBeFocused();
    await page.keyboard.type('Quiz');
    await page.keyboard.press('Escape');
    await expect(page.locator('.card', { hasText: 'Quiz' })).toHaveCount(1);
  });

  await test.step('linked view peeks', async () => {
    await page.locator('[role=tree] .row', { hasText: 'Getting started' }).first().click();
    await page.click('.ProseMirror');
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/linked');
    await page.waitForTimeout(300);
    await page.keyboard.press('Enter');
    await page.click('.menu .item:has-text("Homework")');
    await page.locator('.database-block .tab:has-text("All tasks")').click();
    await page.locator('.database-block .td[data-r="0"]').first().hover();
    await page.locator('.database-block .td[data-r="0"] button.open:has-text("Open")').click();
    await expect(peekEl(page)).toBeVisible();
    await expect(page.locator('.main-pane .strip [role=tab][aria-selected=true]')).toContainText('Getting started');
  });
});

test('review fixes: fresh body, split while peeking, live order, archiving', async ({ page }) => {
  await open(page);
  await homework(page);
  const title = () => peekEl(page).locator('h1.title');

  await test.step('C1: reopening a row shows what was typed in it', async () => {
    await clickOpen(page, 0);
    await peekEl(page).locator('.ProseMirror').click();
    await page.keyboard.type('FRESH-EDIT');
    await page.waitForTimeout(1200);
    await page.keyboard.press('Escape');
    await expect(peekEl(page)).toHaveCount(0);
    await clickOpen(page, 0);
    await expect(peekEl(page).locator('.ProseMirror')).toContainText('FRESH-EDIT');
  });

  await test.step('I1: Alt+click while peeking closes the peek and opens split', async () => {
    await clickOpen(page, 1, ['Alt']);
    await expect(peekEl(page)).toHaveCount(0);
    await expect(page.locator('.side .strip [role=tab][aria-selected=true]')).toHaveText('Lab report');
    await page.click('.side button[aria-label="Close split view"]');
  });

  await page.click('.tab:has-text("Board")');
  const card = (name: string) => page.locator('.card', { hasText: name }).first();

  await test.step('I2: stepping follows the rows the view shows now', async () => {
    await card('Essay').click();
    await expect(title()).toHaveText('Essay');
    // The peek stays open on Essay while another row is archived.
    await card('Lab report').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Archive', exact: true }).last().click();
    await expect(page.locator('.card', { hasText: 'Lab report' })).toHaveCount(0);
    await expect(title()).toHaveText('Essay');
    await page.click('.peek-head .next');
    await expect(title()).toHaveText('Reading');
  });

  await test.step('I3: archiving the peeked row closes the peek', async () => {
    await card('Reading').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Archive', exact: true }).last().click();
    await expect(peekEl(page)).toHaveCount(0);
  });
});

test('opening the peek never scrolls the app sideways', async ({ page }) => {
  await open(page);
  await homework(page);
  await page.evaluate(() => {
    (window as any).__sx = 0;
    document.addEventListener('scroll', (e) => {
      const el = e.target as Element;
      (window as any).__sx = Math.max((window as any).__sx, Math.abs(el.scrollLeft ?? 0));
    }, true);
  });
  await clickOpen(page, 0);
  await expect(peekEl(page)).toBeVisible();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => (window as any).__sx)).toBe(0);
});
