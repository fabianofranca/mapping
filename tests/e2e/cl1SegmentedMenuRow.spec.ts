import { expect, test } from '@playwright/test';
import JSZip from 'jszip';
import { readFileSync } from 'node:fs';
import {
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  parseSpecText,
  serialize,
} from '../../src/model';
import { emptyProject } from '../model/fixtures';
import { enterEdit } from './helpers';

// CL1 fix round 1 of #5100 (finding 1.3): the Variant option "htmlTagged" of a Decorated text (field-display
// fixture) was cut to "html…" in Details at 900 × 720. Every option of the Variant control stays whole.

const SPEC_TEXT = readFileSync(
  'tests/fixtures/field-display/field-display.spec.json',
  'utf8',
);

for (const scheme of ['light', 'dark'] as const) {
  for (const width of [900, 1280]) {
    test(`the Variant options are not cut in Details at ${width} × 720 (${scheme})`, async ({
      page,
    }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 720 });
      const parsed = parseSpecText(SPEC_TEXT);
      if (!parsed.ok) throw new Error('the field-display spec does not parse');
      let project = applySpecialization(emptyProject(), parsed.spec, {
        newId: () => 'LDT',
      });
      project = createMarking(project, {
        id: 'M1',
        containerId: null,
        name: 'DT',
        rect: { x: 0, y: 0, width: 100, height: 50 },
      });
      project = addTypedAnnotation(project, {
        id: 'A1',
        markingId: 'M1',
        layerId: 'LDT',
        type: { specId: 'field-display', typeId: 'decorated-text' },
      });
      const zip = new JSZip();
      zip.file('mapping.json', serialize(project));
      zip.file('specs/field-display.json', SPEC_TEXT);
      await page.goto('/');
      await page
        .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
        .setInputFiles({
          name: 'dt.zip',
          mimeType: 'application/zip',
          buffer: await zip.generateAsync({ type: 'nodebuffer' }),
        });
      await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
      await enterEdit(page);
      const tree = page.getByRole('list', { name: 'Marking tree' });
      if (!(await tree.isVisible())) await page.keyboard.press('Control+Shift+Digit2');
      await tree.getByRole('button', { name: 'DT', exact: true }).first().click();
      const option = page.getByRole('button', { name: 'htmlTagged', exact: true });
      if (!(await option.isVisible())) await page.keyboard.press('Control+Shift+Digit3');
      await expect(option).toBeVisible();
      const texts = await option
        .locator('xpath=ancestor::*[contains(@class,"segmented")][1]')
        .locator('.segmented-text')
        .evaluateAll((all) =>
          all.map((x) => ({
            text: x.textContent,
            sw: x.scrollWidth,
            cw: x.clientWidth,
          })),
        );
      for (const item of texts)
        expect(item.sw, item.text ?? '').toBeLessThanOrEqual(item.cw);
    });
  }
}
