import { enterEdit } from './helpers';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Main bar names in Edit (stage #3181, CL1): the project, perspective and page triggers keep a readable share of
// the bar next to the Edit group, with no overlap and no overflow.

const SHOTS = process.env.LAYOUT_SHOTS ?? '';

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
  await enterEdit(page);
}

// The text of each name trigger: how much of it shows (clientWidth against scrollWidth).
// `minShare`: the fraction of the text that must show (1 = whole; a narrower window accepts a trimmed name, since
// the share depends on the machine's font).
async function truncated(page: Page, minShare: number): Promise<string[]> {
  return page.evaluate((share) => {
    const names = document.querySelectorAll<HTMLElement>(
      '.main-bar .menu-trigger-text, .main-bar .page-trigger-name',
    );
    return [...names]
      .filter((el) => el.clientWidth < el.scrollWidth * share - 1)
      .map((el) => `${el.textContent} (${el.clientWidth} of ${el.scrollWidth})`);
  }, minShare);
}

for (const scheme of ['light', 'dark'] as const) {
  for (const size of [
    { width: 1280, height: 720 },
    { width: 900, height: 720 },
  ]) {
    test(`names in the main bar are readable in Edit at ${size.width}×${size.height} (${scheme})`, async ({
      page,
    }) => {
      await page.setViewportSize(size);
      await page.emulateMedia({ colorScheme: scheme });
      await openExample(page);
      const bar = page.locator('.main-bar');
      if (SHOTS)
        await bar.screenshot({
          path: `${SHOTS}/mainbar-${size.width}-${scheme}.png`,
        });
      expect(await truncated(page, size.width >= 1280 ? 1 : 0.85)).toEqual([]);
      const overflow = await bar.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }
}
