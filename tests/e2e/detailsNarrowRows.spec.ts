import { expect, test, type Locator, type Page } from '@playwright/test';
import { createProject, enterEdit } from './helpers';

// Details of a library type at 900 × 720: the Style row's summary takes the panel's whole width, and a field label
// ("Alignment") never breaks in the middle of a word.

test.use({ viewport: { width: 900, height: 720 } });

const details = (page: Page) => page.getByRole('region', { name: 'Details' });

async function add(page: Page, type: string): Promise<void> {
  await createProject(page, 'Narrow');
  await enterEdit(page);
  await page.keyboard.press('Control+Shift+9');
  await page.getByRole('tab', { name: 'Palette' }).click();
  await page.getByRole('button', { name: `Add to canvas: ${type}`, exact: true }).click();
  if (!(await details(page).isVisible())) await page.keyboard.press('Control+Shift+3');
}

/** How many lines the element's text is drawn on. */
const lines = (of: Locator) =>
  of.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
  });

test('the Style summary reads on one line and Reset and Detach share a line', async ({
  page,
}) => {
  await add(page, 'Note');
  await page.getByRole('button', { name: 'Specializations', exact: true }).click();
  await page
    .getByRole('button', { name: /Configure/ })
    .first()
    .click();
  await page.getByRole('tab', { name: 'Styles' }).click();
  await page.getByRole('button', { name: 'New style' }).click();
  const name = page.getByRole('textbox', { name: 'Name' });
  await name.fill('Spec sheet');
  await name.press('Enter');
  await page.getByRole('button', { name: 'Close', exact: true }).last().click();
  await details(page)
    .getByRole('combobox', { name: /^Style/ })
    .selectOption({ label: 'Spec sheet' });

  // The select reads its style whole also with a classic scrollbar (about 15px off the panel), which headless hides.
  const room = await details(page)
    .getByRole('combobox', { name: /^Style/ })
    .evaluate((e) => {
      const select = e as HTMLSelectElement;
      const style = getComputedStyle(select);
      const context = document.createElement('canvas').getContext('2d')!;
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      return (
        select.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight) -
        context.measureText(select.selectedOptions[0]!.text).width
      );
    });
  expect(room).toBeGreaterThanOrEqual(20);

  const summary = details(page).locator('.style-summary');
  expect(await lines(summary.locator('span.muted'))).toBe(1);
  const reset = await summary.getByRole('button', { name: 'Reset' }).boundingBox();
  const detach = await summary.getByRole('button', { name: 'Detach' }).boundingBox();
  expect(reset?.y).toBe(detach?.y);
});

test('the Alignment label of a Text stays in one piece', async ({ page }) => {
  await add(page, 'Text');
  const label = details(page).locator('.props-label', { hasText: /^Alignment$/ });
  expect(await lines(label)).toBe(1);
});
