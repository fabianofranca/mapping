import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { createMarking, serialize } from '../../src/model';
import { SPEC_ID, addStyle, chipProject, specText } from '../model/styleFixtures';
import { enterEdit } from './helpers';

// Stage #4147, TS7: type styles in the app. A project with a style opens through "Open zip"; a marking is annotated
// from "Chip · Alert", a field is overridden, Reset and Detach follow, and each step is one undo entry.

async function openStyledProject(page: Page): Promise<void> {
  let project = chipProject();
  project = createMarking(project, {
    id: 'M2',
    containerId: null,
    name: 'Tag',
    rect: { x: 200, y: 0, width: 100, height: 50 },
  });
  project = addStyle(project, 'S1', { size: 'l', label: 'Hello' }, 'Alert');
  project = addStyle(project, 'S2', { size: 's' }, 'Calm');
  const zip = new JSZip();
  zip.file('mapping.json', serialize(project));
  zip.file(`specs/${SPEC_ID}.json`, specText());
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'styles.zip',
      mimeType: 'application/zip',
      buffer: await zip.generateAsync({ type: 'nodebuffer' }),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await enterEdit(page);
}

test('create from a style, override a field, reset, detach and undo', async ({
  page,
}) => {
  await openStyledProject(page);
  await page.getByRole('button', { name: 'Tag', exact: true }).first().click();

  // Creation: the picker lists the type and its styles; "Chip · Alert" creates with the style.
  await page.getByRole('button', { name: 'Add annotation…' }).first().click();
  await page.getByRole('menuitem', { name: 'Interface' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: /^Chip · Calm/ })).toBeVisible();
  await dialog.getByRole('button', { name: /^Chip · Alert/ }).click();

  const picker = page.getByRole('combobox', { name: /^Style of/ });
  await expect(picker.locator('option:checked')).toHaveText('Alert');
  await expect(page.getByText('Style: Alert · 0 changes')).toBeVisible();
  await expect(page.getByText('From style').first()).toBeVisible();

  // Override: choosing another size marks the field and counts one change.
  await page.getByRole('button', { name: 'm', exact: true }).click();
  await expect(page.getByText('Style: Alert · 1 change')).toBeVisible();
  await expect(page.getByText('Differs from the style')).toBeVisible();

  // The field's own reset follows the style again; Reset clears every change.
  await page.getByRole('button', { name: /^Reset .* to the style/ }).click();
  await expect(page.getByText('Style: Alert · 0 changes')).toBeVisible();
  await page.getByRole('button', { name: 'm', exact: true }).click();
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(page.getByText('Style: Alert · 0 changes')).toBeVisible();

  // Detach keeps the values and leaves the style; undo brings it back in one step.
  await page.getByRole('button', { name: 'Detach', exact: true }).click();
  await expect(picker.locator('option:checked')).toHaveText('None');
  await expect(page.getByText(/^Style: Alert/)).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(picker.locator('option:checked')).toHaveText('Alert');

  // Choosing "None" in the picker also detaches, and another style applies.
  await picker.selectOption({ label: 'Calm' });
  await expect(picker.locator('option:checked')).toHaveText('Calm');
  await picker.selectOption({ label: 'None' });
  await expect(picker.locator('option:checked')).toHaveText('None');
});
