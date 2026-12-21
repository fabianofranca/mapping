import { expect, test, type Page } from '@playwright/test';
import {
  buildGitFixture,
  buildPagesFixture,
  installGitFixture,
  REPO_FOLDER,
  type GitFixture,
} from './gitFixture';

// Finding 1.3 of #4338 (fix phase CL1): closing a History view whose commit has images must not
// draw a closed bitmap (`drawImage` on a detached image source, a `pageerror` in Konva's scene).

let fixture: GitFixture;
let pages: GitFixture;
test.beforeAll(() => {
  fixture = buildGitFixture();
  pages = buildPagesFixture();
});

const frames = (page: Page, count: number) =>
  page.evaluate(async (n) => {
    for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r));
  }, count);

test('Back to the project after a commit with images raises no page error', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await installGitFixture(page, fixture);
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page.locator('[data-strip-window="history"]').click();
  await page.getByRole('button', { name: 'Connect repository…' }).click();
  await expect(page.locator('[data-history-commits]')).toHaveAttribute(
    'data-history-commits',
    '3',
  );
  for (let round = 0; round < 6; round++) {
    await page
      .locator('[data-history-row]')
      .filter({ hasText: round % 2 ? 'First version' : 'Add banner' })
      .locator('[data-history-key]')
      .click();
    await expect(page.locator('[data-history-view]').first()).toHaveAttribute(
      'data-history-view',
      'snapshot',
    );
    if (round > 0) await frames(page, round === 1 ? 1 : 3);
    await page.getByRole('button', { name: 'Back to the project' }).click();
    await expect(page.locator('[data-history-view]')).toHaveCount(0);
    await frames(page, 10);
  }
  expect(errors).toEqual([]);
});

// Finding 1.5 of #5290 (fix phase CL1): the same, when a read error closes the open snapshot (Refresh
// with the repository's pack gone): the view goes away on its own, not through "Back to the project".
for (const subject of ['First version', 'Second page', 'Rename banner']) {
  test(`a read error that closes the "${subject}" snapshot raises no page error`, async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      // The read error itself is reported once, by design (`reportError`); only a canvas error counts.
      if (message.type() === 'error' && !message.text().includes('[history.refresh]'))
        errors.push(message.text());
    });
    await installGitFixture(page, pages);
    await page.getByRole('button', { name: /Open folder/ }).click();
    await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
    await page.locator('[data-strip-window="history"]').click();
    await page.getByRole('button', { name: 'Connect repository…' }).click();
    await expect(page.locator('[data-history-commits]')).toHaveAttribute(
      'data-history-commits',
      '3',
    );
    await page
      .locator('[data-history-row]')
      .filter({ hasText: subject })
      .locator('[data-history-key]')
      .click();
    await expect(page.locator('[data-history-view]').first()).toHaveAttribute(
      'data-history-view',
      'snapshot',
    );
    await frames(page, 3);
    await page.evaluate(async (repo) => {
      const root = await navigator.storage.getDirectory();
      const top = await root.getDirectoryHandle(repo);
      const git = await top.getDirectoryHandle('.git');
      const objects = await git.getDirectoryHandle('objects');
      const pack = await objects.getDirectoryHandle('pack');
      for await (const [name] of (
        pack as unknown as { entries(): AsyncIterable<[string, unknown]> }
      ).entries())
        if (name.endsWith('.pack')) await pack.removeEntry(name);
    }, REPO_FOLDER);
    await page.locator('[data-history-refresh]').click();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(page.locator('[data-history-view]')).toHaveCount(0);
    await frames(page, 10);
    expect(errors).toEqual([]);
  });
}
