import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { largeLibrary } from '../support/largeLibrary';
import {
  createProject,
  enterEdit,
  PACKAGE_CHECK_TIMEOUT,
  projectAction,
} from './helpers';

// The list's component buttons: the "Design rules" entry (`design:`) is not a component.
const COMPONENT_BUTTONS = 'button[data-type-id]:not([data-type-id="design:"])';

// Stage #4339 (the Catalog on a large library), phase CK3: the list shows before any drawing proof,
// the validation line says the proofs are running until they finish, and the page opens meanwhile.
// The CPU is throttled 4× by CDP so the proofs outlast the clicks; there are no timing asserts, only
// the order of states (`data-validating`) and the line's text.

const COMPONENTS = 80;
const CHECKING = 'Checking the drawings…';
/** The proofs of the large library, throttled, finish well inside this. */
const PROOFS_TIMEOUT = 120_000;

async function largeLibraryZip(): Promise<Buffer> {
  const zip = new JSZip();
  for (const file of largeLibrary()) zip.file(file.path, file.text ?? '');
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function throttleCpu(page: Page, rate: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
}

test('Open library (home screen): the list shows while the drawings are checked, then the final line', async ({
  page,
}) => {
  await page.goto('/');
  await throttleCpu(page, 4);
  await page.locator('input[data-library-zip]').setInputFiles({
    name: 'large-library.zip',
    mimeType: 'application/zip',
    buffer: await largeLibraryZip(),
  });

  const screen = page.getByRole('main', { name: 'Library catalog' });
  const validation = screen.getByRole('region', { name: 'Package validation' });
  const list = screen.getByRole('navigation', { name: 'Components' });
  // The list is there before the proofs end, and the line says they are running.
  await expect(list.locator(COMPONENT_BUTTONS)).toHaveCount(COMPONENTS);
  await expect(validation).toHaveAttribute('data-validating', 'true');
  await expect(validation.getByRole('status')).toHaveText(CHECKING);
  await expect(validation).not.toContainText('Valid package');

  // A component's page opens while the proofs are still running.
  await list.locator('button[data-type-id="label-01"]').click();
  await expect(screen.getByRole('article', { name: 'Label 01' })).toBeVisible();
  await expect(validation).toHaveAttribute('data-validating', 'true');

  // Then the proofs end and the line is the final one.
  await expect(validation).toHaveAttribute('data-validating', 'false', {
    timeout: PROOFS_TIMEOUT,
  });
  await expect(validation.getByRole('status')).toHaveCount(0);
  await expect(validation).not.toContainText(CHECKING);
  await expect(validation).toContainText(/Valid package|error\(s\) and \d+ warning\(s\)/);
});

test('inside a project: the Catalog window lists at once, a page opens while checking, then the final line', async ({
  page,
}) => {
  await createProject(page, 'Large');
  await enterEdit(page);

  // Apply the package (an explicit action that validates it whole, at normal speed).
  await projectAction(page, 'Specializations');
  await page.locator('input[type=file][accept=".zip,application/zip"]').setInputFiles({
    name: 'large-library.zip',
    mimeType: 'application/zip',
    buffer: await largeLibraryZip(),
  });
  const confirm = page.getByRole('button', { name: 'Apply', exact: true });
  await expect(confirm).toBeEnabled({ timeout: PACKAGE_CHECK_TIMEOUT });
  await confirm.click();
  await expect(page.getByRole('status').filter({ hasText: 'applied' })).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Close', exact: true })
    .click();

  // From here the CPU is slow, so the proofs of the shown library outlast the clicks.
  await throttleCpu(page, 4);
  await page.keyboard.press('Control+Shift+9');
  await page.locator('.catalog-window select').selectOption({ label: 'Large library' });
  const validation = page.locator('.catalog-window .catalog-validation');
  const entry = page.locator('.catalog-window button[data-type-id="label-01"]');
  await expect(entry).toBeVisible();
  await expect(validation).toHaveAttribute('data-validating', 'true');
  await expect(validation.getByRole('status')).toHaveText(CHECKING);

  // The page opens in the dialog while it is still checking.
  await entry.click();
  const pageDialog = page.getByRole('dialog', { name: 'Label 01' });
  await expect(pageDialog).toBeVisible();
  await expect(validation).toHaveAttribute('data-validating', 'true');
  await pageDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(pageDialog).toBeHidden();

  // The final line arrives.
  await expect(validation).toHaveAttribute('data-validating', 'false', {
    timeout: PROOFS_TIMEOUT,
  });
  await expect(validation.getByRole('status')).toHaveCount(0);
  await expect(validation).toContainText(/Valid package|error\(s\) and \d+ warning\(s\)/);
});
