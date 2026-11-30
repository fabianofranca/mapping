import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// CL2 (R70.11.1 of #3350): at 900×720, with Tree, Proposals and Details open, the nested marking name in
// the real Tree was cut (scrollWidth > clientWidth) after CL1's CSS change, which only a replica measured.

// `scrollWidth` and `clientWidth` are rounded on their own: a name that fits can read 1 px over (CI's wider font).
const ROUNDING = 1;

test.use({ viewport: { width: 900, height: 720 } });

for (const theme of ['light', 'dark'] as const) {
  test(`${theme}: no Tree name is cut at 900×720 with the real layout`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme });
    await openExample(page);
    const probe = await page.locator('.tree-label').evaluateAll((els) =>
      els.map((el) => ({
        text: el.textContent,
        depth: Number(
          el.closest<HTMLElement>('.tree-row')?.style.getPropertyValue('--depth') ?? 0,
        ),
        scroll: el.scrollWidth,
        client: el.clientWidth,
        ellipsis: getComputedStyle(el).textOverflow,
      })),
    );
    expect(probe.length).toBeGreaterThan(20);
    // R70.11: a name shows in full or with an ellipsis, up to the Tree's name cap; none is cut by its item.
    const cut = probe.filter(
      (p) => p.scroll - p.client > ROUNDING && p.ellipsis !== 'ellipsis',
    );
    expect(cut).toEqual([]);
    // The short names (up to 8 characters) down to depth 2, like R70's `Second` in H > S, are never cut.
    const shallow = probe.filter(
      (p) => (p.text ?? '').length <= 8 && p.depth <= 2 && p.scroll - p.client > ROUNDING,
    );
    expect(shallow).toEqual([]);
  });
}

async function openExample(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem(
      'mapping.toolWindows',
      JSON.stringify({ open: ['tree', 'proposals', 'details'] }),
    );
  });
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'full-example.zip',
      mimeType: 'application/zip',
      buffer: readFileSync('examples/full-example.zip'),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
}
