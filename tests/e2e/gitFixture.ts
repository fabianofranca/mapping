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
  createPage,
  deletePage,
  moveRootsToPage,
  removeMarking,
  renameContainer,
  renameLayer,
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
  /** The same repository one commit and one `git gc` later (stage #3742); see `replaceGitFolder`. */
  readonly later?: GitFixture;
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

/** A commit of a fixture: its message and the project it holds (the README one holds none). */
interface CommitStep {
  readonly message: string;
  readonly project: Project | null;
}

/** Builds a repository in a temporary folder with the system `git`, and reads it back. */
function buildRepo(
  steps: readonly CommitStep[],
  working: Project,
  laterSteps: readonly CommitStep[] = [],
): GitFixture {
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
    git('init', '-q', '-b', 'main');
    writeFileSync(
      join(project, 'images', 'home.png'),
      blocksPng(800, 600, [240, 240, 240], []),
    );
    writeFileSync(
      join(project, 'images', 'other.png'),
      blocksPng(600, 400, [230, 236, 245], []),
    );
    writeFileSync(
      join(project, 'images', 'third.png'),
      blocksPng(600, 400, [236, 240, 230], []),
    );
    const hashes: string[] = [];
    const commitAll = (list: readonly CommitStep[]): void => {
      for (const step of list) {
        if (step.project)
          writeFileSync(join(project, 'mapping.json'), serialize(step.project));
        else writeFileSync(join(root, 'README.md'), '# Readme\n');
        tick++;
        git('add', '-A');
        git('commit', '-q', '-m', step.message);
        hashes.push(git('rev-parse', 'HEAD'));
      }
      git('gc', '-q');
    };
    commitAll(steps);
    const files: FixtureFile[] = [];
    walk(root, root, files);
    const first: GitFixture = { files, hashes: [...hashes], working: serialize(working) };
    if (laterSteps.length === 0) return first;
    // The same repository again: more commits on top, then another `git gc` (packs and refs change).
    commitAll(laterSteps);
    const laterFiles: FixtureFile[] = [];
    walk(root, root, laterFiles);
    return {
      ...first,
      later: { files: laterFiles, hashes, working: serialize(working) },
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

export function buildGitFixture(): GitFixture {
  const [c1, c2, c4, working] = projectsOfFixture() as [
    Project,
    Project,
    Project,
    Project,
  ];
  return buildRepo(
    [
      { message: 'First version', project: c1 },
      { message: 'Rename and delete', project: c2 },
      { message: 'Readme only', project: null },
      { message: 'Add banner', project: c4 },
    ],
    working,
  );
}

/**
 * The same repository shape with two pages (stage #3902, HK2). Commits, oldest first:
 *   P1 "First version": one page with Door
 *   P2 "Second page": a page `Second` with its own image and a `Banner` marking
 *   P3 "Rename banner": Banner → Banner 2
 * The open project is P3 as committed (no uncommitted change).
 */
export function projectsOfPagesFixture(): readonly Project[] {
  const p1 = baseProject();
  let p2 = createPage(p1, { id: 'PG2', name: 'Second' });
  p2 = addContainer(p2, {
    id: 'I2',
    file: 'images/other.png',
    width: 600,
    height: 400,
    pageId: 'PG2',
  });
  p2 = createMarking(p2, {
    id: 'M3',
    containerId: 'I2',
    name: 'Banner',
    rect: { x: 50, y: 50, width: 500, height: 300 },
  });
  return [p1, p2, renameMarking(p2, 'M3', 'Banner 2')];
}

export function buildPagesFixture(): GitFixture {
  const [p1, p2, p3] = projectsOfPagesFixture() as [Project, Project, Project];
  return buildRepo(
    [
      { message: 'First version', project: p1 },
      { message: 'Second page', project: p2 },
      { message: 'Rename banner', project: p3 },
    ],
    p3,
  );
}

/**
 * The pages repository with a later state (stage #3742, HR2): the same three commits, and
 * `.later` is the same repository after "Rename banner again" (Banner 2 → Banner 3) and another
 * `git gc`, so its packs and refs differ. Both states come from one repository (the commits keep
 * their hashes); `replaceGitFolder` copies the later `.git` over the open one.
 */
export function buildPagesFixtureWithLater(): GitFixture {
  const [p1, p2, p3] = projectsOfPagesFixture() as [Project, Project, Project];
  return buildRepo(
    [
      { message: 'First version', project: p1 },
      { message: 'Second page', project: p2 },
      { message: 'Rename banner', project: p3 },
    ],
    p3,
    [{ message: 'Rename banner again', project: renameMarking(p3, 'M3', 'Banner 3') }],
  );
}

/**
 * Replaces the `.git` of the repository folder in OPFS with the fixture's, while the app has the
 * repository open: what a commit and a `git gc` made in a shell do on disk. The project folder
 * and the working files are not touched.
 */
export async function replaceGitFolder(page: Page, fixture: GitFixture): Promise<void> {
  const files = fixture.files.filter((file) => file.path.startsWith('.git/'));
  await page.evaluate(
    async ([repo, list]) => {
      const root = await navigator.storage.getDirectory();
      const top = await root.getDirectoryHandle(repo as string);
      await top.removeEntry('.git', { recursive: true });
      for (const file of list as readonly FixtureFile[]) {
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
    },
    [REPO_FOLDER, files] as const,
  );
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

/**
 * Three pages (stage #4338, HC4). Commits, oldest first:
 *   H1 "Three pages": Page 1 (Door), Second (Banner, container I2) and Third (Footer, container I3)
 *   H2 "Change two pages": Door → Gate on Page 1, and I2 (with Banner) moves from Second to Page 1
 *   H3 "Delete a page": Third is deleted, and the layer Components is renamed to Parts
 * The open project is H3 as committed (no uncommitted change).
 */
export function projectsOfChangesFixture(): readonly Project[] {
  let h1 = createPage(baseProject(), { id: 'PG2', name: 'Second' });
  h1 = createPage(h1, { id: 'PG3', name: 'Third' });
  h1 = addContainer(h1, {
    id: 'I2',
    file: 'images/other.png',
    width: 600,
    height: 400,
    pageId: 'PG2',
  });
  h1 = createMarking(h1, {
    id: 'M3',
    containerId: 'I2',
    name: 'Banner',
    rect: { x: 50, y: 50, width: 500, height: 300 },
  });
  h1 = addContainer(h1, {
    id: 'I3',
    file: 'images/third.png',
    width: 600,
    height: 400,
    pageId: 'PG3',
  });
  h1 = createMarking(h1, {
    id: 'M4',
    containerId: 'I3',
    name: 'Footer',
    rect: { x: 50, y: 300, width: 500, height: 80 },
  });
  const firstPage = h1.pages[0]?.id ?? '';
  const h2 = moveRootsToPage(renameMarking(h1, 'M1', 'Gate'), ['I2'], firstPage);
  const h3 = renameLayer(deletePage(h2, 'PG3', { discard: true }), 'L1', 'Parts');
  return [h1, h2, h3];
}

export function buildChangesFixture(): GitFixture {
  const [h1, h2, h3] = projectsOfChangesFixture() as [Project, Project, Project];
  return buildRepo(
    [
      { message: 'Three pages', project: h1 },
      { message: 'Change two pages', project: h2 },
      { message: 'Delete a page', project: h3 },
    ],
    h3,
  );
}

/**
 * A container and a marking renamed in one commit (stage #5229, CL2, finding 1.2; R132.3). Commits, oldest first:
 *   R1 "Login screen": the container `Login` (I1) with the marking `Email` (M1)
 *   R2 "Rename both": `Login` → `Sign in` and `Email` → `Email address`
 * The open project is R2 as committed. The Changes window of R2 has a container row (it expands in
 * place) and a marking row (it selects).
 */
export function buildRenameFixture(): GitFixture {
  let r1 = projectWithLayer({
    id: '00000000-0000-4000-8000-000000005259',
    name: 'History',
    now: NOW,
    firstLayer: { id: 'L1', name: 'Components', color: '#1e88e5' },
  });
  r1 = addContainer(r1, { id: 'I1', file: 'images/home.png', width: 800, height: 600 });
  r1 = renameContainer(r1, 'I1', 'Login');
  r1 = createMarking(r1, {
    id: 'M1',
    containerId: 'I1',
    name: 'Email',
    rect: { x: 10, y: 10, width: 300, height: 100 },
  });
  const r2 = renameMarking(renameContainer(r1, 'I1', 'Sign in'), 'M1', 'Email address');
  return buildRepo(
    [
      { message: 'Login screen', project: r1 },
      { message: 'Rename both', project: r2 },
    ],
    r2,
  );
}

/**
 * A repository with a merge to make (stage #4763, GW5). Commits, oldest first:
 *   B "First version" (main): Door and Handle
 *   F "Entrance" (branch `feature`, from B): Door → Entrance, and a Window marking added
 *   M "Gate" (main, after F branched): Door → Gate
 * The current branch is `main` at M, the working tree is M as committed, and merging `feature`
 * conflicts on the one marking both renamed (M1) while Window comes in without a conflict.
 */
export function buildMergeFixture(): GitFixture {
  const base = baseProject();
  const feature = createMarking(renameMarking(base, 'M1', 'Entrance'), {
    id: 'M9',
    containerId: 'I1',
    name: 'Window',
    rect: { x: 10, y: 300, width: 200, height: 100 },
  });
  const main = renameMarking(base, 'M1', 'Gate');
  const root = mkdtempSync(join(tmpdir(), 'mapping-merge-'));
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
  const commit = (message: string, doc: Project): string => {
    writeFileSync(join(project, 'mapping.json'), serialize(doc));
    tick++;
    git('add', '-A');
    git('commit', '-q', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  try {
    git('init', '-q', '-b', 'main');
    writeFileSync(
      join(project, 'images', 'home.png'),
      blocksPng(800, 600, [240, 240, 240], []),
    );
    const hashes = [commit('First version', base)];
    git('switch', '-q', '-c', 'feature');
    hashes.push(commit('Entrance', feature));
    git('switch', '-q', 'main');
    hashes.push(commit('Gate', main));
    git('gc', '-q');
    const files: FixtureFile[] = [];
    walk(root, root, files);
    return { files, hashes, working: serialize(main) };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** The system git over a folder on disk, with no global config and a fixed identity. */
export function gitOn(dir: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd: dir,
    env: {
      ...process.env,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_SYSTEM: '/dev/null',
      GIT_OPTIONAL_LOCKS: '0',
    },
    encoding: 'utf8',
  });
}

/**
 * The inverse of `installGitFixture`: copies the OPFS repository folder, `.git` and empty
 * folders included, into a new temporary folder on disk (the caller removes it), so the real
 * `git` can check what the app wrote.
 */
export async function copyRepoToDisk(page: Page): Promise<string> {
  const tree = await page.evaluate(async (repo) => {
    const files: { path: string; base64: string }[] = [];
    const dirs: string[] = [];
    const visit = async (
      dir: FileSystemDirectoryHandle,
      prefix: string,
    ): Promise<void> => {
      for await (const [name, handle] of dir as unknown as AsyncIterable<
        [string, FileSystemHandle]
      >) {
        const path = prefix === '' ? name : `${prefix}/${name}`;
        if (handle.kind === 'directory') {
          dirs.push(path);
          await visit(handle as FileSystemDirectoryHandle, path);
        } else {
          const file = await (handle as FileSystemFileHandle).getFile();
          const bytes = new Uint8Array(await file.arrayBuffer());
          let binary = '';
          for (let i = 0; i < bytes.length; i += 0x8000)
            binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          files.push({ path, base64: btoa(binary) });
        }
      }
    };
    const root = await navigator.storage.getDirectory();
    await visit(await root.getDirectoryHandle(repo), '');
    return { files, dirs };
  }, REPO_FOLDER);
  const out = mkdtempSync(join(tmpdir(), 'mapping-disk-'));
  for (const dir of tree.dirs) mkdirSync(join(out, dir), { recursive: true });
  // The fixture copy keeps no empty folder (`git gc` prunes them), but git needs these to see a repository.
  for (const dir of ['.git/refs/heads', '.git/refs/tags', '.git/objects'])
    mkdirSync(join(out, dir), { recursive: true });
  for (const file of tree.files)
    writeFileSync(join(out, file.path), Buffer.from(file.base64, 'base64'));
  return out;
}

/** Removes a folder made by `copyRepoToDisk`. */
export function removeDisk(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

/**
 * A repository with a second local branch to switch to (stage #5063, BR4). Commits, oldest first:
 *   B "First version" (main): Door and Handle
 *   G "Gate" (main): Door → Gate
 *   R "Readme only" (branch `docs`, from G): a README at the root, the project untouched
 * The current branch is `main` at G. Switching to `docs` changes no file of the project, so an
 * uncommitted change in `projeto/mapping.json` can be taken along. With `dirty`, the open
 * project is G plus an uncommitted rename (Gate → Gate 2); otherwise it is G as committed.
 */
export function buildSwitchFixture(dirty: boolean): GitFixture {
  const base = baseProject();
  const main = renameMarking(base, 'M1', 'Gate');
  const working = dirty ? renameMarking(main, 'M1', 'Gate 2') : main;
  const root = mkdtempSync(join(tmpdir(), 'mapping-switch-'));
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
  const commit = (message: string): string => {
    tick++;
    git('add', '-A');
    git('commit', '-q', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  try {
    git('init', '-q', '-b', 'main');
    writeFileSync(
      join(project, 'images', 'home.png'),
      blocksPng(800, 600, [240, 240, 240], []),
    );
    writeFileSync(join(project, 'mapping.json'), serialize(base));
    const hashes = [commit('First version')];
    writeFileSync(join(project, 'mapping.json'), serialize(main));
    hashes.push(commit('Gate'));
    git('switch', '-q', '-c', 'docs');
    writeFileSync(join(root, 'README.md'), '# Docs\n');
    hashes.push(commit('Readme only'));
    git('switch', '-q', 'main');
    git('gc', '-q');
    const files: FixtureFile[] = [];
    walk(root, root, files);
    return { files, hashes, working: serialize(working) };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/**
 * The fixture of #5670 (tester's conditions of R84.22): the repository of the History close, shaped as
 * C8 and C9 of the tester's round. Commits, oldest first:
 *   Q1 "Banner on first page": a container with an image and a marking on the first page
 *   Q2 "Move to second page": a page `Second` is created and the container moves there (as C8)
 *   Q3 "Rename banner": the marking is renamed (as C9)
 * The open project is Q3 as committed: its editor is on `Second` with `Banner 2` selected by the
 * test, and the History view of Q2 carries both (page and selection).
 */
export function projectsOfMovedFixture(): readonly Project[] {
  let q1 = projectWithLayer({
    id: '00000000-0000-4000-8000-000000005670',
    name: 'History close',
    now: NOW,
    firstLayer: { id: 'L1', name: 'Components', color: '#1e88e5' },
  });
  q1 = addContainer(q1, { id: 'I1', file: 'images/home.png', width: 800, height: 600 });
  q1 = createMarking(q1, {
    id: 'M1',
    containerId: 'I1',
    name: 'Banner',
    rect: { x: 50, y: 50, width: 500, height: 300 },
  });
  const q2 = moveRootsToPage(
    createPage(q1, { id: 'PG2', name: 'Second' }),
    ['I1'],
    'PG2',
  );
  return [q1, q2, renameMarking(q2, 'M1', 'Banner 2')];
}

export function buildMovedFixture(): GitFixture {
  const [q1, q2, q3] = projectsOfMovedFixture() as [Project, Project, Project];
  return buildRepo(
    [
      { message: 'Banner on first page', project: q1 },
      { message: 'Move to second page', project: q2 },
      { message: 'Rename banner', project: q3 },
    ],
    q3,
  );
}
