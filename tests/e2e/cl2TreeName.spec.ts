import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// CL2 (R70.11.1 of #3350): at 900×720, with Tree, Proposals and Details open, the nested marking name in
// the real Tree was cut (scrollWidth > clientWidth) after CL1's CSS change, which only a replica measured.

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
        scroll: el.scrollWidth,
        client: el.clientWidth,
        ellipsis: getComputedStyle(el).textOverflow,
      })),
    );
    expect(probe.length).toBeGreaterThan(20);
    // R70.11: a name shows in full or with an ellipsis that leaves it readable (at least the item's floor).
    const cut = probe.filter(
      (p) => p.scroll > p.client && (p.ellipsis !== 'ellipsis' || p.client < 48),
    );
    expect(cut).toEqual([]);
    // The short names of the example (up to 8 characters) are never cut.
    const short = probe.filter((p) => (p.text ?? '').length <= 8 && p.scroll > p.client);
    expect(short).toEqual([]);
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
