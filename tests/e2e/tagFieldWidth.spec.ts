import { expect, test, type Page } from '@playwright/test';
import { createProject, enterEdit } from './helpers';

// The tag field of Details ends where the other fields do (decision 44 of #5789, #5792), with zero, one and six
// tags, and the panel never scrolls sideways.

async function addNote(page: Page): Promise<void> {
  const host = page.locator('.canvas-host');
  const before = Number((await host.getAttribute('data-components')) ?? 0);
  await page.keyboard.press('Control+Shift+9');
  await page.getByRole('tab', { name: 'Palette' }).click();
  await page.getByRole('button', { name: 'Add to canvas: Note', exact: true }).click();
  await expect(host).toHaveAttribute('data-components', String(before + 1));
}

/** The right edges of the tag input, of the field above it and the panel's horizontal overflow. */
async function edges(page: Page) {
  return page.getByRole('region', { name: 'Details' }).evaluate((details) => {
    const tags = details.querySelector('.tag-field')!;
    const column = tags.closest('.props-value')!;
    const above = [...details.querySelectorAll('.props-value')].filter(
      (v) =>
        v !== column &&
        column.compareDocumentPosition(v) & Node.DOCUMENT_POSITION_PRECEDING,
    );
    const control = above.at(-1)!.querySelector('input, textarea, select')!;
    const right = (el: Element) => el.getBoundingClientRect().right;
    const overflow = [details, ...details.querySelectorAll('*')]
      .filter(
        (el) =>
          ['auto', 'scroll'].includes(getComputedStyle(el).overflowY) &&
          el.scrollWidth > el.clientWidth,
      )
      .map((el) => `${el.className}: ${el.scrollWidth} > ${el.clientWidth}`);
    return {
      input: right(tags.querySelector('.tag-input .input')!),
      field: right(tags),
      above: right(control),
      overflow,
    };
  });
}

for (const width of [1280, 900]) {
  test.describe(`at ${width}x720`, () => {
    test.use({ viewport: { width, height: 720 } });

    test('the tag field ends where the field above it does', async ({ page }) => {
      await createProject(page, 'Tag width');
      await enterEdit(page);
      await addNote(page);
      const details = page.getByRole('region', { name: 'Details' });
      if (!(await details.isVisible())) await page.keyboard.press('Control+Shift+3');
      const input = page.getByRole('combobox', { name: 'Tags' });
      await input.scrollIntoViewIfNeeded();
      let count = 0;
      for (const total of [0, 1, 6]) {
        for (; count < total; count++) {
          await input.fill(`tag number ${count + 1}`);
          await input.press('Enter');
          await expect(page.locator('.tag-chip')).toHaveCount(count + 1);
        }
        await input.press('Escape');
        const found = await edges(page);
        expect(Math.abs(found.input - found.above)).toBeLessThanOrEqual(1);
        expect(found.field).toBeLessThanOrEqual(found.above + 1);
        expect(found.overflow).toEqual([]);
      }
    });
  });
}
