import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import {
  PACKAGE_CHECK_TIMEOUT,
  createProject,
  enterEdit,
  exportMapping,
  openLibraryZip,
  projectAction,
} from './helpers';

// Stage #3658, A5: the screen patterns in the Catalog, against the built app and the distributed Material 3
// (Compose) package (`examples/material3-compose.zip`: the six patterns, no state).

test.use({ viewport: { width: 1280, height: 860 } });

const M3_ZIP = 'examples/material3-compose.zip';
const PATTERNS = [
  'List-detail',
  'Supporting pane',
  'Feed',
  'List (compact)',
  'Detail (compact)',
  'Supporting pane (compact)',
];

test('home Catalog: the "Screen patterns" group lists the six patterns and a page shows its drawing', async ({
  page,
}) => {
  await page.goto('/');
  const screen = await openLibraryZip(page, 'material3.zip', readFileSync(M3_ZIP));

  const list = screen.getByRole('navigation', { name: 'Components' });
  const group = list.getByRole('region', { name: 'Screen patterns' });
  await expect(group).toBeVisible();
  for (const name of PATTERNS) {
    await expect(group.getByRole('button', { name, exact: true })).toBeVisible();
  }

  await group.getByRole('button', { name: 'Feed' }).click();
  const article = screen.getByRole('article', { name: 'Feed' });
  await expect(article).toBeVisible();
  await expect(article.getByRole('region', { name: 'Drawing' })).toBeVisible();
  // The home Catalog only shows: there is no project to create the screen in.
  await expect(article.getByRole('button', { name: 'New screen' })).toHaveCount(0);
});

async function applyMaterial3(page: Page): Promise<void> {
  await projectAction(page, 'Specializations');
  await page.locator('input[type=file][accept=".zip,application/zip"]').setInputFiles({
    name: 'material3.zip',
    mimeType: 'application/zip',
    buffer: readFileSync(M3_ZIP),
  });
  const confirm = page.getByRole('button', { name: 'Apply', exact: true });
  await expect(confirm).toBeEnabled({ timeout: PACKAGE_CHECK_TIMEOUT });
  await confirm.click();
  await expect(page.getByRole('status').filter({ hasText: 'applied' })).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close', exact: true })
    .click();
}

test('editor Catalog: "New screen" from Feed with the Phone size creates the container and one undo removes it', async ({
  page,
}) => {
  await createProject(page, 'Patterns');
  await enterEdit(page);
  await applyMaterial3(page);
  const before = (await exportMapping(page)).mapping.containers.length;
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.keyboard.press('Control+Shift+9');
  const win = page.locator('.catalog-window');
  await win.locator('select').selectOption({ label: 'Material 3 (Compose)' });
  const group = win.getByRole('region', { name: 'Screen patterns' });
  await expect(group).toBeVisible();
  for (const name of PATTERNS) {
    await expect(group.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await group.getByRole('button', { name: 'Feed' }).click();
  await expect(win.getByRole('article', { name: 'Feed' })).toBeVisible();
  await win.getByRole('button', { name: 'New screen' }).click();

  const dialog = page.getByRole('dialog', { name: 'New screen from a pattern' });
  await expect(dialog).toBeVisible();
  const preset = dialog.getByLabel('Preset size');
  const phone = await preset
    .locator('option', { hasText: /^Phone/ })
    .first()
    .getAttribute('value');
  await preset.selectOption(phone);
  await dialog.getByRole('button', { name: 'Create screen' }).click();
  await expect(dialog).toHaveCount(0);

  const after = (await exportMapping(page)).mapping;
  expect(after.containers.length).toBe(before + 1);
  const created = after.containers[after.containers.length - 1]!;
  expect([created.width, created.height]).toEqual([360, 800]);
  expect(after.markings.some((m) => m.containerId === created.id)).toBe(true);

  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+Z');
  await expect
    .poll(async () => (await exportMapping(page)).mapping.containers.length)
    .toBe(before);
});
