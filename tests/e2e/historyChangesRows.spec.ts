import { expect, test, type Page } from '@playwright/test';
import { buildRenameFixture, installGitFixture, type GitFixture } from './gitFixture';

// Finding 1.2 of #5229 (fix phase CL2, R132.3): in the History Changes window the container row opens
// its Before / After in place and a second click on it closes it; the marking row selects the marking.

let fixture: GitFixture;
test.beforeAll(() => {
  fixture = buildRenameFixture();
});

const changesWindow = (page: Page) => page.locator('[data-window="changes"]:visible');
const host = (page: Page) => page.locator('.canvas-host[data-review-view]');

async function openCommit(page: Page): Promise<void> {
  await installGitFixture(page, fixture);
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page.locator('[data-strip-window="history"]').click();
  await page.getByRole('button', { name: 'Connect repository…' }).click();
  await expect(page.locator('[data-history-commits]')).toHaveAttribute(
    'data-history-commits',
    '2',
  );
  await page
    .locator('[data-history-row]')
    .filter({ hasText: 'Rename both' })
    .locator('[data-history-key]')
    .click();
  await expect(changesWindow(page)).toBeVisible();
}

test('the container row toggles in place on every click and the marking row selects the marking', async ({
  page,
}) => {
  await openCommit(page);
  const container = changesWindow(page)
    .locator('[data-change][data-entry-kind="changed"]')
    .filter({ hasText: 'Sign in' })
    .first();
  await expect(container).toBeVisible();
  // Playwright clicks the middle of the element: once it is open that is inside its inline panel.
  await container.click();
  await expect(container).toHaveAttribute('data-open', 'true');
  await expect(container.locator('.changes-row-inline')).toBeVisible();
  await container.click();
  await expect(container).not.toHaveAttribute('data-open', 'true');
  await expect(container.locator('.changes-row-inline')).toHaveCount(0);
  await container.click();
  await expect(container).toHaveAttribute('data-open', 'true');
  await container.click();
  await expect(container).not.toHaveAttribute('data-open', 'true');
  // The marking row also selects while the container's panel is open.
  await container.click();
  await expect(container).toHaveAttribute('data-open', 'true');

  const marking = changesWindow(page)
    .locator('[data-change]')
    .filter({ hasText: 'Email address' })
    .first();
  await marking.click();
  await expect(host(page)).toHaveAttribute('data-selection', 'marking M1');
  await expect(marking).toHaveAttribute('aria-selected', 'true');
});
