import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { createPage, serialize } from '../../src/model';
import { fixtureFiles, fixtureProject } from './proposalFixture';

// Stage #4341 (PN1): the Page menu filters the pages as you type (30 pages, at 900×720).

test.use({ viewport: { width: 900, height: 720 } });

const PAGES = 30;
const num = (n: number) => String(n).padStart(2, '0');

async function zipWithManyPages(): Promise<Buffer> {
  const files = fixtureFiles();
  let project = fixtureProject();
  for (let i = 1; i <= PAGES; i++) {
    project = createPage(project, { id: `PGX${i}`, name: `Page ${num(i)}` });
  }
  project = createPage(project, { id: 'PGCAFE', name: 'Caf\u00e9' });
  files.set('mapping.json', serialize(project));
  const zip = new JSZip();
  for (const [path, content] of files) zip.file(path, content);
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function openProject(page: Page) {
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'store.zip',
      mimeType: 'application/zip',
      buffer: await zipWithManyPages(),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
}

test('typing from a row narrows the list, Enter opens the page, Esc clears then closes', async ({
  page,
}) => {
  await openProject(page);
  const trigger = page.getByRole('button', { name: /^Page:/ });
  await trigger.click();
  const list = page.getByRole('listbox', { name: 'Pages' });
  const field = page.getByRole('searchbox', { name: 'Filter pages' });
  await expect(field).toBeVisible();
  await expect(list.locator('[role=option][aria-selected=true]')).toBeFocused();

  await page.keyboard.type('cafe');
  await expect(field).toHaveValue('cafe');
  await expect(list.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(list).toHaveCount(0);
  await expect(page.locator('[data-page="PGCAFE"]').first()).toBeAttached();

  await trigger.click();
  await page.keyboard.type('page 25');
  await expect(list.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(field).toHaveValue('');
  await expect(list).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(list).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Page:/ })).toBeFocused();
});

test('the field and the actions stay in view while the filtered list scrolls', async ({
  page,
}) => {
  await openProject(page);
  await page.getByRole('button', { name: /^Page:/ }).click();
  const list = page.getByRole('listbox', { name: 'Pages' });
  await page.keyboard.type('page');
  await expect(list.getByRole('option')).toHaveCount(PAGES + 1); // the 30 pages and the fixture's own
  expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await list.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(page.getByRole('searchbox', { name: 'Filter pages' })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'New page…' })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Manage pages…' })).toBeInViewport();

  await page.keyboard.type('zzz');
  await expect(page.getByRole('status')).toContainText('No page matches');
  await expect(page.getByRole('button', { name: 'Manage pages…' })).toBeInViewport();
});
