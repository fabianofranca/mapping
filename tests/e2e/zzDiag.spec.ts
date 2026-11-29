import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
test.use({ viewport: { width: 900, height: 720 } });
test('zz diag: measurer in CI', async ({ page }) => {
  await page.goto('/');
  await page
    .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
    .setInputFiles({
      name: 'full-example.zip',
      mimeType: 'application/zip',
      buffer: readFileSync('examples/full-example.zip'),
    });
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page.waitForTimeout(2000);
  const info = await page.evaluate(async () => {
    const fonts = [...document.fonts].map((f) => `${f.family}/${f.weight}/${f.status}`);
    const ctx = document.createElement('canvas').getContext('2d')!;
    const out: string[] = [];
    for (const w of ['400', '500'])
      for (const txt of ['Bluetooth', 'Mobile data', 'Order again', 'Wi-Fi']) {
        ctx.font = `${w} 14px Roboto`;
        out.push(`${w} ${txt}=${ctx.measureText(txt).width.toFixed(3)}`);
      }
    return { fonts, out };
  });
  expect('DIAG>> ' + JSON.stringify(info)).toBe('');
});
