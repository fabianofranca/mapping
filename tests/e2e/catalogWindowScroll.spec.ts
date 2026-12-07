import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  createProject,
  enterEdit,
  projectAction,
  PACKAGE_CHECK_TIMEOUT,
} from './helpers';

// Catalog window (#4351, CP1): the wheel over the component list scrolls the list itself, not the
// window body, so the tabs, the Library selector and the search box stay in view.

test.use({ viewport: { width: 1280, height: 720 } });

async function openCatalogWindow(page: Page): Promise<void> {
  await createProject(page, 'Scroll');
  await enterEdit(page);
  await projectAction(page, 'Specializations');
  await page.locator('input[type=file][accept=".zip,application/zip"]').setInputFiles({
    name: 'material3.zip',
    mimeType: 'application/zip',
    buffer: readFileSync('examples/material3-compose.zip'),
  });
  const confirm = page.getByRole('button', { name: 'Apply', exact: true });
  await expect(confirm).toBeEnabled({ timeout: PACKAGE_CHECK_TIMEOUT });
  await confirm.click();
  await expect(page.getByRole('status').filter({ hasText: 'applied' })).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close', exact: true })
    .click();
  await page.keyboard.press('Control+Shift+9');
  await page
    .locator('.catalog-window select')
    .selectOption({ label: 'Material 3 (Compose)' });
}

const inView = async (page: Page, selector: string): Promise<boolean> =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight;
    });

test('Components tab: the wheel scrolls the list, the rest of the window stays in view', async ({
  page,
}) => {
  await page.goto('/');
  await openCatalogWindow(page);
  const list = page.locator('.catalog-window .catalog-list-scroll');
  const entry = list.locator('button[data-type-id]').first();
  await expect(entry).toBeVisible();
  await entry.hover();
  await page.mouse.wheel(0, 400);
  await expect
    .poll(() => list.evaluate((el) => el.scrollTop), { timeout: 5000 })
    .toBeGreaterThan(0);
  const body = page.locator('.tool-window[data-window="catalog"] .tool-window-body');
  expect(await body.evaluate((el) => el.scrollTop)).toBe(0);
  expect(await inView(page, '.catalog-window [role="tablist"]')).toBe(true);
  expect(await inView(page, '.catalog-window select')).toBe(true);
});

test('Palette tab: the wheel scrolls the palette and the tabs stay in view', async ({
  page,
}) => {
  await page.goto('/');
  await openCatalogWindow(page);
  await page.getByRole('tab', { name: 'Palette' }).click();
  const panel = page.locator('.catalog-window [role="tabpanel"]');
  await expect(panel).toBeVisible();
  const overflows = await panel.evaluate((el) => el.scrollHeight > el.clientHeight);
  test.skip(!overflows, 'the palette fits the window at this size');
  await panel.hover();
  await page.mouse.wheel(0, 400);
  await expect
    .poll(() => panel.evaluate((el) => el.scrollTop), { timeout: 5000 })
    .toBeGreaterThan(0);
  expect(await inView(page, '.catalog-window [role="tablist"]')).toBe(true);
});
