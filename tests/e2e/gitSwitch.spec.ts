import { expect, test, type Page } from '@playwright/test';
import {
  buildSwitchFixture,
  copyRepoToDisk,
  gitOn,
  installGitFixture,
  removeDisk,
  type GitFixture,
} from './gitFixture';

// Stage #5063, BR4: the branch picker switches the repository's branch; the OPFS repository
// folder is copied back to disk, where the real `git` checks HEAD, the working tree and fsck.

let clean: GitFixture;
let dirty: GitFixture;
test.beforeAll(() => {
  clean = buildSwitchFixture(false);
  dirty = buildSwitchFixture(true);
});

async function openHistory(page: Page, repo: GitFixture, commits: number): Promise<void> {
  await installGitFixture(page, repo);
  await page.getByRole('button', { name: /Open folder/ }).click();
  await expect(page.getByRole('main', { name: 'Project canvas' })).toBeVisible();
  await page.locator('[data-strip-window="history"]').click();
  await page.getByRole('button', { name: 'Connect repository…' }).click();
  await expect(page.locator('[data-history-commits]')).toHaveAttribute(
    'data-history-commits',
    String(commits),
  );
}

interface DiskState {
  readonly head: string;
  readonly status: string[];
}

/** A copy of the repository on disk, checked by git: HEAD, the working tree and fsck. */
async function onDisk(page: Page): Promise<DiskState> {
  const dir = await copyRepoToDisk(page);
  try {
    gitOn(dir, 'fsck', '--strict');
    return {
      head: gitOn(dir, 'symbolic-ref', 'HEAD').trim(),
      status: gitOn(dir, 'status', '--porcelain')
        .split('\n')
        .filter((line) => line !== ''),
    };
  } finally {
    removeDisk(dir);
  }
}

async function switchTo(page: Page, name: string): Promise<void> {
  await page.locator('[data-history-branch] [data-branch-button]').click();
  await expect(page.locator('[data-branch-picker]')).toBeVisible();
  await page.locator(`[data-branch-row="refs/heads/${name}"]`).click();
}

const strip = (page: Page) => page.locator('[data-history-branch]');
const changesDialog = (page: Page) => page.locator('[data-switch-dialog="changes"]');

test('a clean switch to another local branch, then Back to the previous one', async ({
  page,
}) => {
  await openHistory(page, clean, 2);
  await expect(strip(page)).toHaveAttribute('data-history-branch', 'main');
  await switchTo(page, 'docs');
  await expect(strip(page)).toHaveAttribute('data-history-branch', 'docs');
  await expect(page.locator('[data-status-branch]')).toContainText('docs');
  await expect(page.locator('[data-switch-progress]')).toHaveCount(0);
  expect(await onDisk(page)).toEqual({ head: 'refs/heads/docs', status: [] });

  await expect(page.locator('[data-branch-notice]')).toBeVisible();
  const back = page.getByRole('status').getByRole('button', { name: /^Back to main/ });
  await expect(back).toBeVisible();
  await back.click();
  await expect(strip(page)).toHaveAttribute('data-history-branch', 'main');
  expect(await onDisk(page)).toEqual({ head: 'refs/heads/main', status: [] });
});

test('an uncommitted change in a file the target does not change is taken along', async ({
  page,
}) => {
  await openHistory(page, dirty, 2);
  await switchTo(page, 'docs');
  await expect(changesDialog(page)).toBeVisible();
  await changesDialog(page).locator('[data-switch-choice="take-along"]').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Switch', exact: true })
    .click();
  await expect(changesDialog(page)).toHaveCount(0);
  await expect(strip(page)).toHaveAttribute('data-history-branch', 'docs');
  // The change stays in the working tree, uncommitted, on the new branch.
  expect(await onDisk(page)).toEqual({
    head: 'refs/heads/docs',
    status: [' M projeto/mapping.json'],
  });
});

test('discarding the changes switches to a clean working tree', async ({ page }) => {
  await openHistory(page, dirty, 2);
  await switchTo(page, 'docs');
  await expect(changesDialog(page)).toBeVisible();
  await changesDialog(page).locator('[data-switch-choice="discard"]').click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Discard and switch', exact: true })
    .click();
  await expect(changesDialog(page)).toHaveCount(0);
  await expect(strip(page)).toHaveAttribute('data-history-branch', 'docs');
  expect(await onDisk(page)).toEqual({ head: 'refs/heads/docs', status: [] });
});
