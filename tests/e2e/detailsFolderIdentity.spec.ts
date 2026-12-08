import { expect, test, type Page } from '@playwright/test';
import { filesFromZip, openFolderProject } from './projectFolder';

// Details at 900 px with the project opened from a folder: the item header has the
// "Copy reference" button (it only exists with an origin folder) and no child exceeds the width of the
// panel, with no horizontal bar.

test.use({ viewport: { width: 900, height: 720 } });

const FOLDER = 'example-folder-e2e';

/** Unzips the example into an OPFS folder and makes it the folder chosen in "Open folder". */
async function openExampleFolder(page: Page): Promise<void> {
  await openFolderProject(page, {
    folder: FOLDER,
    files: await filesFromZip('examples/full-example.zip'),
  });
}

test('Details in review at 900 px without a horizontal bar with the project opened from a folder', async ({
  page,
}) => {
  await openExampleFolder(page);
  await page.keyboard.press('Control+Shift+Digit3');
  await page.keyboard.press('Control+Shift+Digit7');
  await page.keyboard.press('Control+Shift+Digit1');
  await page
    .getByRole('button', { name: 'Review: Profile screen and Sign up tweak' })
    .click();
  await expect(page.getByText('Read-only').first()).toBeVisible();
  await page
    .getByRole('group', { name: 'Canvas view' })
    .getByRole('button', { name: 'After', exact: true })
    .click();
  await page.locator('.tree-row', { hasText: 'Account details' }).first().click();
  await page.getByRole('button', { name: /^Show all fields/ }).click();
  await expect(
    page.getByRole('button', { name: 'Copy reference' }).first(),
  ).toBeVisible();

  // Nothing in the panel goes past its right edge, and the annotation name field is not
  // squeezed (the Copy reference button only exists with an origin folder).
  const m = await page.evaluate(() => {
    const b = document.querySelector('[data-window="details"] .tool-window-body')!;
    const p = document.querySelector('.panel-details')!;
    const pr = p.getBoundingClientRect();
    // A tooltip is fixed and hidden (out of flow): its long text, as in a library notice, is not the panel's width.
    const over = [...p.querySelectorAll<HTMLElement>('*')]
      .filter((e) => !e.closest('.tooltip'))
      .filter((e) => e.getBoundingClientRect().right > pr.right + 0.5)
      .map((e) => `${e.tagName}.${e.getAttribute('class')}`);
    const name = document.querySelector<HTMLElement>(
      '.annotation-header .annotation-name',
    );
    return {
      over,
      body: [b.scrollWidth, b.clientWidth],
      panel: [p.scrollWidth, p.clientWidth],
      nameWidth: name?.getBoundingClientRect().width ?? 0,
    };
  });
  expect(m.over).toEqual([]);
  expect(m.body[0]).toBeLessThanOrEqual(m.body[1]!);
  expect(m.panel[0]).toBeLessThanOrEqual(m.panel[1]!);
  expect(m.nameWidth).toBeGreaterThanOrEqual(90);
});
