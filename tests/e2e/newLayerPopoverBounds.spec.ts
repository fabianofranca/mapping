import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// CL1 (1.2 / 2.5): the "New layer…" form opened from the + of Details grows the popover; it must
// stay inside the window so **Create** is clickable, with the palette open too. 2.3: Details on the
// Row "Filters" gets no horizontal bar at 900 × 720 (the Vertical alignment control shrinks).

async function openExample(page: Page): Promise<void> {
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'full-example.zip',
      mimeType: 'application/zip',
      buffer: readFileSync('examples/full-example.zip'),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page.keyboard.press('Control+Shift+Digit3');
}

const select = (page: Page, name: string) =>
  page
    .getByRole('list', { name: 'Marking tree' })
    .getByRole('button', { name, exact: true })
    .click();

for (const size of [
  { width: 1591, height: 720 },
  { width: 1600, height: 720 },
  { width: 900, height: 720 },
]) {
  test(`the New layer… form and its palette stay inside a ${size.width}px window`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await openExample(page);
    await select(page, 'Form');
    await page.getByRole('button', { name: 'Add annotation' }).first().click();
    await page.getByRole('menuitem', { name: 'New layer…' }).click();
    await page.getByRole('button', { name: 'Color of the new layer' }).click();
    const inside = await page.evaluate(() => {
      const box = (el: Element | null) => el?.getBoundingClientRect();
      const popover = box(document.querySelector('.popover'));
      const create = [...document.querySelectorAll('.popover button')].find(
        (b) => b.textContent?.trim() === 'Create',
      );
      return {
        popoverRight: popover?.right ?? 0,
        popoverLeft: popover?.left ?? 0,
        createRight: box(create ?? null)?.right ?? 0,
        width: window.innerWidth,
      };
    });
    expect(inside.popoverLeft).toBeGreaterThanOrEqual(0);
    expect(inside.popoverRight).toBeLessThanOrEqual(inside.width);
    expect(inside.createRight).toBeLessThanOrEqual(inside.width);
    await page.getByRole('textbox', { name: 'Layer name' }).fill('Questions2');
    await page
      .getByRole('button', { name: 'Create', exact: true })
      .click({ timeout: 3000 });
    await expect(page.locator('.layer-group[data-layer]').last()).toContainText(
      'Questions2',
    );
  });
}

test('Details on the Row Filters has no horizontal bar at 900 × 720 (2.3)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 720 });
  await openExample(page);
  await select(page, 'Filters');
  const bars = await page.evaluate(() =>
    ['.tool-window-body', '.tab-panel'].map((selector) => {
      const el = document.querySelector<HTMLElement>(selector);
      return { selector, scroll: el?.scrollWidth ?? 0, client: el?.clientWidth ?? 0 };
    }),
  );
  for (const bar of bars)
    expect(bar.scroll, bar.selector).toBeLessThanOrEqual(bar.client);
});
