import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import type { Page } from '@playwright/test';
import {
  addContainer,
  createMarking,
  removeMarking,
  renameMarking,
  serialize,
  type Project,
} from '../../src/model';
import { projectWithLayer } from '../support/projectWithLayer';
import { blocksPng } from './png';

// Stage #3219, GH4: a real git repository built in Node with `git`, and copied (`.git` included)
// into an OPFS folder, so the e2e opens a project that lives inside a repository. The repository
// folder is `repo/`; the project folder is `repo/projeto/`. Commits, oldest first:
//   C1 "First version": Door and Handle
//   C2 "Rename and delete": Door → Gate, Handle removed
//   C3 "Readme only": a README at the root (it does not touch the project folder)
//   C4 "Add banner": a Banner marking
// then `git gc` (objects packed with deltas). `workingProject()` is the open project's next
// state: Gate → Gate 2, written by the test, never committed (Uncommitted changes).

export const REPO_FOLDER = 'repo-e2e';
export const PROJECT_FOLDER = 'projeto';
const NOW = '2026-11-20T12:00:00.000Z';

export interface FixtureFile {
  readonly path: string;
  readonly base64: string;
}

export interface GitFixture {
  /** Every file of the repository, `.git` included, relative to the repository folder. */
  readonly files: readonly FixtureFile[];
  /** The hashes of C1 to C4, in that order. */
  readonly hashes: readonly string[];
  /** The project as the open folder holds it: C4's plus an uncommitted rename. */
  readonly working: string;
}

function baseProject(): Project {
  let p = projectWithLayer({
    id: '00000000-0000-4000-8000-000000003219',
    name: 'History',
    now: NOW,
    firstLayer: { id: 'L1', name: 'Components', color: '#1e88e5' },
  });
  p = addContainer(p, { id: 'I1', file: 'images/home.png', width: 800, height: 600 });
  p = createMarking(p, {
    id: 'M1',
    containerId: 'I1',
    name: 'Door',
    rect: { x: 10, y: 10, width: 300, height: 100 },
  });
  return createMarking(p, {
    id: 'M2',
    containerId: 'I1',
    name: 'Handle',
    rect: { x: 400, y: 10, width: 100, height: 100 },
  });
}

/** The project at each of the four commits and the uncommitted one. */
export function projectsOfFixture(): readonly Project[] {
  const c1 = baseProject();
  const c2 = removeMarking(renameMarking(c1, 'M1', 'Gate'), 'M2');
  const c4 = createMarking(c2, {
    id: 'M3',
    containerId: 'I1',
    name: 'Banner',
    rect: { x: 10, y: 300, width: 400, height: 100 },
  });
  return [c1, c2, c4, renameMarking(c4, 'M1', 'Gate 2')];
}

function walk(dir: string, root: string, out: FixtureFile[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, root, out);
    else {
      out.push({
        path: relative(root, full).split('\\').join('/'),
        base64: readFileSync(full).toString('base64'),
      });
    }
  }
}

/** Builds the repository in a temporary folder with the system `git`, and reads it back. */
export function buildGitFixture(): GitFixture {
  const root = mkdtempSync(join(tmpdir(), 'mapping-git-'));
  const project = join(root, PROJECT_FOLDER);
  mkdirSync(join(project, 'images'), { recursive: true });
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_SYSTEM: '/dev/null',
    GIT_AUTHOR_NAME: 'Ana',
    GIT_AUTHOR_EMAIL: 'ana@example.com',
    GIT_COMMITTER_NAME: 'Ana',
    GIT_COMMITTER_EMAIL: 'ana@example.com',
  };
  let tick = 0;
  const git = (...args: string[]): string => {
    const date = new Date(Date.parse(NOW) + tick * 60_000).toISOString();
    return execFileSync('git', args, {
      cwd: root,
      env: { ...env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      encoding: 'utf8',
    }).trim();
  };
  try {
    const [c1, c2, c4] = projectsOfFixture();
    git('init', '-q', '-b', 'main');
    writeFileSync(
      join(project, 'images', 'home.png'),
      blocksPng(800, 600, [240, 240, 240], []),
    );
    const hashes: string[] = [];
    const commit = (message: string): void => {
      tick++;
      git('add', '-A');
      git('commit', '-q', '-m', message);
      hashes.push(git('rev-parse', 'HEAD'));
    };
    writeFileSync(join(project, 'mapping.json'), serialize(c1 as Project));
    commit('First version');
    writeFileSync(join(project, 'mapping.json'), serialize(c2 as Project));
    commit('Rename and delete');
    writeFileSync(join(root, 'README.md'), '# Readme\n');
    commit('Readme only');
    writeFileSync(join(project, 'mapping.json'), serialize(c4 as Project));
    commit('Add banner');
    git('gc', '-q');
    const files: FixtureFile[] = [];
    walk(root, root, files);
    const working = serialize(projectsOfFixture()[3] as Project);
    return { files, hashes, working };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * Opens the app and copies the repository into the OPFS folder `REPO_FOLDER`, with the folder
 * pickers returning, in turn: the project folder (Open folder), then the repository folder
 * (Connect repository…). The uncommitted state replaces `projeto/mapping.json`.
 */
export async function installGitFixture(page: Page, fixture: GitFixture): Promise<void> {
  await page.addInitScript(
    ([repo, projectName]) => {
      let picks = 0;
      Reflect.set(window, 'showDirectoryPicker', async () => {
        const root = await navigator.storage.getDirectory();
        const top = await root.getDirectoryHandle(repo as string);
        picks++;
        return picks % 2 === 1 ? top.getDirectoryHandle(projectName as string) : top;
      });
    },
    [REPO_FOLDER, PROJECT_FOLDER],
  );
  await page.goto('/');
  await page.evaluate(
    async ([repo, projectName, files, working]) => {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(repo as string, { recursive: true }).catch(() => undefined);
      const top = await root.getDirectoryHandle(repo as string, { create: true });
      for (const file of files as readonly FixtureFile[]) {
        let dir = top;
        const parts = file.path.split('/');
        const name = parts.pop() as string;
        for (const part of parts)
          dir = await dir.getDirectoryHandle(part, { create: true });
        const handle = await dir.getFileHandle(name, { create: true });
        const writable = await handle.createWritable();
        await writable.write(Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0)));
        await writable.close();
      }
      const project = await top.getDirectoryHandle(projectName as string);
      const handle = await project.getFileHandle('mapping.json', { create: true });
      const writable = await handle.createWritable();
      await writable.write(working as string);
      await writable.close();
    },
    [REPO_FOLDER, PROJECT_FOLDER, fixture.files, fixture.working] as const,
  );
}
