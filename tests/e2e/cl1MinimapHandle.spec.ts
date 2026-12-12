import { expect, test } from '@playwright/test';
import JSZip from 'jszip';
import { createMarking, emptyProjectLike, serialize } from './cl1MinimapFixture';
import { enterEdit } from './helpers';

// CL1 fix round 1 of #5100 (finding 1.4): after Shift+2 (frame the selection) at 900 × 720 the minimap covered the
// selection's south-east resize handle. The frame now leaves the minimap's strip free.

for (const [width, height] of [
  [900, 720],
  [1280, 720],
] as const) {
  test(`the SE handle of a framed selection is not under the minimap at ${width} × ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    let project = emptyProjectLike();
    project = createMarking(project, {
      id: 'M1',
      containerId: null,
      name: 'Sized',
      rect: { x: 0, y: 0, width: 1000, height: 800 },
    });
    const zip = new JSZip();
    zip.file('mapping.json', serialize(project));
    await page.goto('/');
    await page
      .locator('input[type=file][accept^=".zip"]:not([data-library-zip])')
      .setInputFiles({
        name: 'sized.zip',
        mimeType: 'application/zip',
        buffer: await zip.generateAsync({ type: 'nodebuffer' }),
      });
    await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
    await enterEdit(page);
    const tree = page.getByRole('list', { name: 'Marking tree' });
    if (!(await tree.isVisible())) await page.keyboard.press('Control+Shift+Digit2');
    await tree.getByRole('button', { name: 'Sized', exact: true }).first().click();
    await page.keyboard.press('Shift+2');
    const host = page.locator('.canvas-host');
    await expect(host).toHaveAttribute('data-selection-box', /.+/);
    const hit = await host.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const [l, t, w, h] = (el.getAttribute('data-selection-box') ?? '')
        .split(' ')
        .map(Number);
      const hitEl = document.elementFromPoint(
        box.x + (l ?? 0) + (w ?? 0),
        box.y + (t ?? 0) + (h ?? 0),
      );
      return {
        tag: hitEl?.tagName,
        cls: hitEl?.className,
        inMinimap: !!hitEl?.closest('.minimap'),
      };
    });
    expect(hit.inMinimap, JSON.stringify(hit)).toBe(false);
  });
}
