import { expect, test, type Page } from '@playwright/test';
import {
  PROJECT_FOLDER,
  REPO_FOLDER,
  buildGitFixture,
  buildMergeFixture,
  copyRepoToDisk,
  gitOn,
  installGitFixture,
  removeDisk,
  type GitFixture,
} from './gitFixture';

// Stage #4763, GW5: the app writes `.git` (a branch, a commit, a merge and its discard) and the
// repository folder in OPFS is copied back to disk, where the real `git` checks it: `git fsck
// --strict`, `git status --porcelain=v2` and `git log --graph`.

let plain: GitFixture;
let merge: GitFixture;
test.beforeAll(() => {
  plain = buildGitFixture();
  merge = buildMergeFixture();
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

async function diskMapping(page: Page): Promise<string> {
  return page.evaluate(
    async ([repo, project]) => {
      const root = await navigator.storage.getDirectory();
      const top = await root.getDirectoryHandle(repo as string);
      const dir = await top.getDirectoryHandle(project as string);
      return (await (await dir.getFileHandle('mapping.json')).getFile()).text();
    },
    [REPO_FOLDER, PROJECT_FOLDER],
  );
}

/** A copy of the repository on disk, checked by git: consistent objects, no merge files. */
async function onDisk<T>(page: Page, check: (dir: string) => T): Promise<T> {
  const dir = await copyRepoToDisk(page);
  try {
    return check(dir);
  } finally {
    removeDisk(dir);
  }
}

const dialog = (page: Page) => page.getByRole('dialog');

async function fillCommitDialog(page: Page, message: string): Promise<void> {
  const box = dialog(page);
  await box.locator('[data-commit-message]').fill(message);
  await box.getByRole('textbox', { name: 'Name', exact: true }).fill('Ana');
  await box.getByRole('textbox', { name: 'Email', exact: true }).fill('ana@example.com');
  await box.getByRole('button', { name: 'Commit', exact: true }).click();
}

const unmerged = (dir: string): string => gitOn(dir, 'ls-files', '-u');

test('New branch from the History strip writes a branch git understands', async ({
  page,
}) => {
  await openHistory(page, plain, 3);
  const strip = page.locator('[data-history-branch]');
  await expect(strip).toHaveAttribute('data-history-branch', 'main');
  await page.getByRole('button', { name: 'New branch…' }).click();
  await dialog(page)
    .getByRole('textbox', { name: 'Name', exact: true })
    .fill('feature/x');
  await dialog(page).getByRole('button', { name: 'Create branch' }).click();
  await expect(strip).toHaveAttribute('data-history-branch', 'feature/x');
  await expect(dialog(page)).toHaveCount(0);
  await onDisk(page, (dir) => {
    expect(gitOn(dir, 'branch', '--show-current').trim()).toBe('feature/x');
    expect(gitOn(dir, 'rev-parse', 'feature/x').trim()).toBe(
      gitOn(dir, 'rev-parse', 'main').trim(),
    );
    gitOn(dir, 'fsck', '--strict');
    expect(gitOn(dir, 'status', '--porcelain=v2', '--branch')).toContain(
      '# branch.head feature/x',
    );
  });
});

test('a plain commit of the uncommitted changes passes fsck and leaves a clean tree', async ({
  page,
}) => {
  await openHistory(page, plain, 3);
  await page.locator('[data-commit-open]').click();
  await expect(page.locator('[data-commit-dialog]')).toBeVisible();
  await expect(page.locator('[data-commit-file="projeto/mapping.json"]')).toBeVisible();
  await fillCommitDialog(page, 'Rename the gate');
  await expect(dialog(page)).toHaveCount(0);
  await expect(
    page.locator('[data-history-row]').filter({ hasText: 'Rename the gate' }),
  ).toHaveCount(1);
  await onDisk(page, (dir) => {
    gitOn(dir, 'fsck', '--strict');
    expect(gitOn(dir, 'log', '-1', '--format=%s|%an|%P')).toMatch(
      /^Rename the gate\|Ana\|[0-9a-f]{40}\n$/,
    );
    const status = gitOn(dir, 'status', '--porcelain=v2');
    expect(status.split('\n').filter((l) => !l.startsWith('#') && l !== '')).toEqual([]);
    expect(gitOn(dir, 'log', '--graph', '--format=%s')).toContain('Rename the gate');
  });
});

async function prepareMerge(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Merge branch…' }).click();
  await dialog(page).locator('[data-merge-branch="feature"]').click();
  await expect(dialog(page).locator('[data-merge-preview]')).toHaveAttribute(
    'data-merge-status',
    'ready',
  );
  await expect(dialog(page).locator('[data-merge-preview]')).toHaveAttribute(
    'data-merge-conflicts',
    '1',
  );
  await dialog(page).locator('[data-merge-prepare]').click();
}

test('a merge with one conflict: prepare, decide, apply and commit', async ({ page }) => {
  await openHistory(page, merge, 2);
  await prepareMerge(page);
  await expect(page.locator('[data-review-view]')).toBeVisible();

  // Mid-merge, git itself reads the repository: one unmerged path, MERGE_HEAD, no-ff.
  await onDisk(page, (dir) => {
    expect(gitOn(dir, 'status')).toContain('You have unmerged paths');
    const stages = unmerged(dir)
      .split('\n')
      .filter((l) => l !== '');
    expect(stages).toHaveLength(3);
    expect(stages.every((l) => l.endsWith('projeto/mapping.json'))).toBe(true);
    expect(gitOn(dir, 'rev-parse', '-q', '--verify', 'MERGE_HEAD').trim()).toBe(
      gitOn(dir, 'rev-parse', 'feature').trim(),
    );
  });

  const apply = page.locator('[data-review-apply-commit]');
  await expect(apply).toBeDisabled();
  await page
    .getByRole('button', { name: /^All theirs/ })
    .first()
    .click();
  await expect(apply).toBeEnabled();
  await apply.click();
  await expect(page.locator('[data-commit-merge]')).toBeVisible();
  await expect(page.locator('[data-commit-parent]')).toHaveCount(2);
  await fillCommitDialog(page, 'Merge feature into main');
  await expect(dialog(page)).toHaveCount(0);

  await onDisk(page, (dir) => {
    gitOn(dir, 'fsck', '--strict');
    const parents = gitOn(dir, 'log', '-1', '--format=%P').trim().split(' ');
    expect(parents).toEqual([
      gitOn(dir, 'rev-parse', 'HEAD^1').trim(),
      gitOn(dir, 'rev-parse', 'feature').trim(),
    ]);
    const graph = gitOn(dir, 'log', '--graph', '--format=%s');
    expect(graph).toContain('Merge feature into main');
    expect(graph).toMatch(/^\*\s+\|\\|^\*\s+Merge/m);
    const status = gitOn(dir, 'status', '--porcelain=v2');
    expect(status.split('\n').filter((l) => !l.startsWith('#') && l !== '')).toEqual([]);
    expect(unmerged(dir)).toBe('');
    for (const name of ['MERGE_HEAD', 'MERGE_MSG', 'MERGE_MODE'])
      expect(() => gitOn(dir, 'rev-parse', '-q', '--verify', name)).toThrow();
    // Theirs was taken for the conflict, and Window came in.
    const doc = gitOn(dir, 'show', 'HEAD:projeto/mapping.json');
    expect(doc).toContain('Entrance');
    expect(doc).toContain('Window');
    // Concluding removed the merge proposal before the commit: it never enters the repository (RV9, D10).
    expect(gitOn(dir, 'ls-tree', '-r', '--name-only', 'HEAD')).not.toContain(
      'proposals/',
    );
  });
  await expect(page.locator('[data-merge-in-progress]')).toHaveCount(0);
});

test('Discard merge brings the project back to HEAD', async ({ page }) => {
  await openHistory(page, merge, 2);
  const headDoc = (await diskMapping(page)).replace(/"revision":\s*\d+/, '"revision": 0');
  const history = page.locator('[data-strip-window="history"]');
  await expect(history).toHaveAttribute('aria-pressed', 'true');
  await prepareMerge(page);
  await expect(page.locator('[data-review-view]')).toBeVisible();
  // The merge review closes the bottom panel (#5731).
  await expect(history).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-window="proposals"]')).toHaveCount(0);
  // Leaving the review brings History back: it shows the merge in progress.
  await page.getByRole('button', { name: 'Exit review' }).click();
  await expect(history).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-merge-in-progress]')).toBeVisible();
  await expect(page.locator('[data-merge-notice="own"]')).toBeVisible();
  await page.locator('[data-merge-discard]').click();
  await page.locator('[data-merge-discard-confirm]').click();
  await expect(page.locator('[data-merge-in-progress]')).toHaveCount(0);
  await expect(page.locator('[data-merge-notice]')).toHaveCount(0);
  await expect(history).toHaveAttribute('aria-pressed', 'true');
  await onDisk(page, (dir) => {
    gitOn(dir, 'fsck', '--strict');
    // Discard writes `mapping.json` from HEAD's blob byte for byte (the session is suspended and the
    // project reopens): the status and the diff against HEAD are empty, `revision` included.
    const status = gitOn(dir, 'status', '--porcelain=v2');
    expect(status.split('\n').filter((l) => !l.startsWith('#') && l !== '')).toEqual([]);
    expect(gitOn(dir, 'diff', 'HEAD', '--', 'projeto/mapping.json')).toBe('');
    expect(unmerged(dir)).toBe('');
    expect(() => gitOn(dir, 'rev-parse', '-q', '--verify', 'MERGE_HEAD')).toThrow();
    expect(gitOn(dir, 'log', '--format=%s', '-1')).toBe('Gate\n');
    const now = gitOn(dir, 'show', 'HEAD:projeto/mapping.json');
    expect(now.replace(/"revision":\s*\d+/, '"revision": 0')).toBe(headDoc);
  });
  const after = (await diskMapping(page)).replace(/"revision":\s*\d+/, '"revision": 0');
  expect(after).toBe(headDoc);
});
