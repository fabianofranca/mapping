import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { addTypedAnnotation, createMarking, serialize } from '../../src/model';
import { LAYER, SPEC_ID, addStyle, chipProject, specText } from '../model/styleFixtures';
import { enterEdit } from './helpers';

// Stage #4147, TS7: type styles in the app. A project with a style opens through "Open zip"; a marking is annotated
// from "Chip · Alert", a field is overridden, Reset and Detach follow, and each step is one undo entry.

async function openStyledProject(page: Page, annotated = false): Promise<void> {
  let project = chipProject();
  project = createMarking(project, {
    id: 'M2',
    containerId: null,
    name: 'Tag',
    rect: { x: 200, y: 0, width: 100, height: 50 },
  });
  project = addStyle(project, 'S1', { size: 'l', label: 'Hello' }, 'Alert');
  project = addStyle(project, 'S2', { size: 's' }, 'Calm');
  if (annotated) {
    // Two annotations of the marking "Tag" that use the style Alert.
    for (const id of ['A1', 'A2']) {
      project = addTypedAnnotation(project, {
        id,
        markingId: 'M2',
        layerId: LAYER,
        type: { specId: SPEC_ID, typeId: 'chip' },
        style: 'S1',
      });
    }
  }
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

const BOLT = '<svg viewBox="0 0 24 24"><path d="M13 2 3 14h9l-1 8 10-12h-9z"/></svg>';

// Stage #4147, TS8: the configuration window. "Configure styles…" opens it on the type; editing the style changes
// every annotation that uses it; deleting it keeps their look; an imported SVG becomes an icon the field can pick.
test('the configuration window: edit and delete a style, import an SVG icon', async ({
  page,
}) => {
  await openStyledProject(page, true);
  await page.getByRole('button', { name: 'Tag', exact: true }).first().click();

  const pickers = page.getByRole('combobox', { name: /^Style of/ });
  await expect(pickers).toHaveCount(2);
  await pickers.first().selectOption({ label: 'Configure styles…' });
  const window = page.getByRole('dialog', { name: 'Configure Styles' });
  await expect(window.getByRole('combobox', { name: 'Type' })).toHaveValue('chip');
  await expect(window.getByText('2 markings').first()).toBeVisible();

  // Editing the value changes both users: they follow, so each shows the new size once the window closes.
  await window
    .getByRole('group', { name: 'size' })
    .getByRole('button', { name: 'm', exact: true })
    .click();
  await window.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(
    page
      .getByRole('group', { name: 'size' })
      .getByRole('button', { name: 'm', exact: true }),
  ).toHaveCount(2);

  // A new style, then Delete: the confirmation counts the users and they keep the look.
  await pickers.first().selectOption({ label: 'Configure styles…' });
  await window.getByRole('button', { name: /^Alert/ }).click();
  await window.getByRole('button', { name: 'Delete', exact: true }).click();
  const confirm = page.getByRole('alertdialog');
  await expect(confirm.getByText(/2 markings use it/)).toBeVisible();
  await confirm.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(window.getByRole('button', { name: /^Alert/ })).toHaveCount(0);

  // Icons: a pack from an SVG file.
  await window.getByRole('tab', { name: 'Icons' }).click();
  await window.getByRole('textbox', { name: 'New pack name' }).fill('Brand');
  await window.getByLabel('Import SVG files into a new pack').setInputFiles({
    name: 'bolt.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from(BOLT),
  });
  await expect(window.getByText('brand:bolt')).toBeVisible();
  await window.getByRole('button', { name: 'Close', exact: true }).click();

  // The icon field of the annotation can pick it (the pack's section lists it).
  await page
    .getByRole('button', { name: /^glyph: /, exact: false })
    .first()
    .click();
  await page.getByRole('option', { name: 'brand:bolt', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'glyph: brand:bolt' }).first(),
  ).toBeVisible();
});
