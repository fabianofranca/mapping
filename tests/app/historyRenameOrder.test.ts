import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { computeChanges, reviewEntries, type Project } from '../../src/model';
import { EXAMPLE_SPECS } from '../../scripts/exampleProject.mjs';
import { openGitRepo } from '../../src/storage/git/repo';
import { openHistorySession, type HistoryTarget } from '../../src/store/historySession';
import { GitFixture } from '../support/gitFixture';
import { openHarness } from '../store/proposalHarness';

// Finding 1.4 of #5258 (delivery #5290, B1, decisions 6 and 24): renaming `Email` after a commit
// reordered `markings` in the saved `mapping.json`, so Uncommitted changes read "2 changed" (Name and
// Order) instead of "1 changed". This follows R84.2 to R84.11 over a real repository and compares
// the order of `markings` on disk after each save.

const FULL_EXAMPLE = readFileSync('examples/full-example/mapping.json', 'utf8');
/** The example's specializations as files: the slot children need them to open. */
const SPEC_FILES = Object.fromEntries(
  (JSON.parse(FULL_EXAMPLE) as Project).specializations.map(({ file }) => {
    const path = file.slice('specs/'.length);
    const entry = EXAMPLE_SPECS.find(
      (s) => path === s.target || path.startsWith(`${s.target}/`),
    );
    if (!entry) throw new Error(`${file}: not in the example's specializations`);
    return [file, readFileSync(entry.source + path.slice(entry.target.length), 'utf8')];
  }),
);
const inflate = async (bytes: Uint8Array) => new Uint8Array(inflateSync(bytes));

const fixtures: GitFixture[] = [];
afterAll(() => fixtures.forEach((f) => f.remove()));

function loadExample(): Project {
  return JSON.parse(FULL_EXAMPLE) as Project;
}

/** The ids of `markings`, in the order the saved file holds them. */
function orderOf(text: string | null): string[] {
  const parsed = JSON.parse(text ?? '{}') as { markings?: { id: string }[] };
  return (parsed.markings ?? []).map((m) => m.id);
}

/** Uncommitted changes' row: how many entries differ between the committed file and the saved one. */
function changedEntries(committedText: string, savedText: string) {
  const before = JSON.parse(committedText) as Project;
  const after = JSON.parse(savedText) as Project;
  const entries = reviewEntries({ changes: computeChanges(before, after) });
  return entries.map((e) => e.kind);
}

describe('R84: renaming Email keeps the order of markings (1.4)', () => {
  it('keeps the order and reads "1 changed" after each save, across the History view', async () => {
    const fixture = new GitFixture();
    fixtures.push(fixture);
    const harness = await openHarness({ project: loadExample(), files: SPEC_FILES });
    const { root, session } = harness;
    const read = async () => (await root.read('mapping.json')) ?? '';
    const project = () => session.store.committed.peek();
    const markingNamed = (name: string, containerName?: string) => {
      const p = project();
      if (p === null) throw new Error('no project');
      const container = containerName
        ? p.containers.find((c) => c.name === containerName)
        : undefined;
      const found = p.markings.find(
        (m) =>
          m.name === name && (container === undefined || m.containerId === container.id),
      );
      if (!found) throw new Error(`no marking ${name}`);
      return found;
    };
    const idsOf = (name: string) =>
      (project()?.markings ?? []).filter((m) => m.name === name).map((m) => m.id);

    // R84.2: C4, rename the first `Title` to `Heading` and delete `Age`.
    fixture.commit('Full example', {
      'projeto/mapping.json': await read(),
      ...Object.fromEntries(
        Object.entries(SPEC_FILES).map(([path, text]) => [`projeto/${path}`, text]),
      ),
    });
    const [firstTitle] = idsOf('Title');
    expect(session.actions.renameMarking(firstTitle!, 'Heading').ok).toBe(true);
    const age = markingNamed('Age');
    expect(session.actions.removeMarking(age.id).ok).toBe(true);
    await session.flush();
    const afterC4 = await read();
    fixture.commit('Rename and delete', { 'projeto/mapping.json': afterC4 });

    // C5: `Banner` inside `Sign up`.
    const signUp = project()?.containers.find((c) => c.name === 'Sign up');
    expect(signUp).toBeDefined();
    expect(
      session.actions.createMarking(
        signUp!.id,
        { x: 10, y: 10, width: 60, height: 30 },
        'Banner',
      ).ok,
    ).toBe(true);
    await session.flush();
    const afterC5 = await read();
    fixture.commit('Add banner', { 'projeto/mapping.json': afterC5 });
    const committed = afterC5;
    const orderC5 = orderOf(committed);

    // The rename of `Email`: only the renamed marking changes; "1 changed".
    const [email] = idsOf('Email');
    expect(session.actions.renameMarking(email!, 'E-mail').ok).toBe(true);
    await session.flush();
    const afterRename = await read();
    expect(orderOf(afterRename)).toEqual(orderC5);
    expect(changedEntries(committed, afterRename)).toEqual(['changed']);

    // R84.4 to R84.10: open and leave History views (a commit and a comparison); the project's
    // session and its saved file stay as they were.
    const opened = await openGitRepo(await fixture.toMemory(), { inflate });
    if (opened.status !== 'ok') throw new Error('repository not read');
    const log = fixture.git('log', '--format=%H', '-n', '3').trim().split('\n');
    const sourceOf = (commit: string) => ({
      id: commit.slice(0, 7),
      tree: fixture.git('rev-parse', `${commit}:projeto`).trim(),
      author: 'Ana Souza',
      at: '2026-11-01T10:00:00.000Z',
    });
    const targets: HistoryTarget[] = [
      { kind: 'snapshot', source: sourceOf(log[2]!) },
      { kind: 'compare', before: sourceOf(log[2]!), after: sourceOf(log[1]!) },
    ];
    for (const target of targets) {
      const view = await openHistorySession(
        { repo: opened.repo, folderName: 'projeto' },
        target,
      );
      expect(view.ok).toBe(true);
      expect(await read()).toBe(afterRename);
    }
    expect(project()?.markings.some((m) => m.name === 'E-mail')).toBe(true);

    // R84.10/11: rename again after leaving the History view, then reopen the project.
    expect(session.actions.renameMarking(email!, 'Email 2').ok).toBe(true);
    await session.flush();
    const afterSecond = await read();
    expect(orderOf(afterSecond)).toEqual(orderC5);
    expect(changedEntries(committed, afterSecond)).toEqual(['changed']);

    const reopened = await openHarness({
      project: JSON.parse(afterSecond) as Project,
      folderName: 'projeto',
      files: SPEC_FILES,
    });
    const reopenedEmail = reopened.session.store.committed
      .peek()
      ?.markings.find((m) => m.id === email);
    expect(reopenedEmail?.name).toBe('Email 2');
    await reopened.session.actions.renameMarking(email!, 'Email 3');
    await reopened.session.flush();
    const afterReopen = (await reopened.root.read('mapping.json')) ?? '';
    expect(orderOf(afterReopen)).toEqual(orderC5);
    expect(changedEntries(committed, afterReopen)).toEqual(['changed']);
  });
});
