import { expect, test, type Page } from '@playwright/test';
import { report } from '../../scripts/testing/cloud.mjs';
import { createProject, drawMarking, canvasPoint, addImage } from './helpers';

// Stage #5758, B1: Copy in Settings › About carries the errors of the session.

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

const reject = (page: Page) =>
  page.evaluate(() => {
    void Promise.reject(new Error('loose promise in "Zebrafish"'));
  });

async function raisesAndCopies(page: Page): Promise<string> {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const about = page.getByRole('region', { name: 'About' });
  await expect(about.getByText('Errors in this session: 0')).toBeVisible();
  await reject(page);
  await expect(about.getByText('Errors in this session: 1')).toBeVisible();
  await about.getByRole('button', { name: 'Copy' }).click();
  await expect(about.getByRole('status')).toHaveText('Copied.');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('errors: 1');
  expect(text).toContain('[window] loose promise in "<text>"');
  expect(text).not.toContain('Zebrafish');
  return text;
}

test('a rejected promise is counted and copied, on the home screen', async ({ page }) => {
  await page.goto('/');
  const text = await raisesAndCopies(page);
  expect(text).toContain('storage: -');
});

test('a rejected promise is counted and copied, inside a project', async ({ page }) => {
  await createProject(page, 'Numbat');
  const text = await raisesAndCopies(page);
  expect(text).toContain('containers: 0, markings: 0, annotations: 0');
  expect(text).not.toContain('Numbat');
});

// CL1.21: the tester helper `report(page)` of scripts/testing/cloud.mjs.
test('report(page) works with a marking named Settings and with Settings already open', async ({
  page,
}) => {
  await createProject(page, 'Numbat');
  await addImage(page);
  await drawMarking(page, await canvasPoint(page));
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Settings');
  await page.keyboard.press('Enter');
  const tree = page.getByRole('region', { name: 'Marking tree' });
  if (!(await tree.isVisible())) await page.keyboard.press('Control+Shift+1');
  await expect(tree.getByRole('button', { name: 'Settings', exact: true })).toBeVisible();

  expect(await report(page)).toContain('markings: 1');

  await page.keyboard.press('Control+,');
  await expect(page.getByRole('region', { name: 'About' })).toBeVisible();
  expect(await report(page)).toContain('markings: 1');
  await expect(page.getByRole('region', { name: 'About' })).toBeHidden();
});
