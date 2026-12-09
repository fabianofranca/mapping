import { describe, expect, it } from 'vitest';
import {
  addContainer,
  applyAccepted,
  applySpecialization,
  buildRestoreProposal,
  getAnnotationIssues,
  removeContainer,
  removeMarking,
  renameMarking,
  restoreShortHash,
  updateSpecialization,
  type Project,
  type Proposal,
  type RestoreBuild,
  type RestoreInput,
} from '../../src/model';
import { emptyProject, sampleProject } from './fixtures';
import { libProject, libSpec, valuesOf } from './libraryMigrationFixtures';
import { AT, changeOf, decided } from './proposalFixtures';
import { idGen } from './specFixtures';

// The restore proposal (stage #3229, GR1, decision 4): `current` (the open project) taken back to
// `snapshot` (the project at a commit), with the files to copy. Pure: no storage here.

const HASH = 'abcdef0123456789abcdef0123456789abcdef01';
const SHORT = restoreShortHash(HASH);
const ID = `restore-${SHORT}`;

function input(
  current: Project,
  snapshot: Project,
  over: Partial<RestoreInput> = {},
): RestoreInput {
  return {
    current,
    snapshot,
    commit: { hash: HASH, subject: 'Add the door', author: 'Ana Souza', date: AT },
    taken: new Set(),
    unreadable: new Set(),
    specFiles: [],
    id: ID,
    author: 'Ana Souza',
    now: AT,
    title: `Restore ${SHORT} · Add the door`,
    describe: (listed) =>
      [
        `Restored from commit ${HASH}.`,
        ...listed.map((file) => `Unreadable: ${file}`),
      ].join('\n'),
    ...over,
  };
}

function restored(build: RestoreBuild): Extract<RestoreBuild, { kind: 'proposal' }> {
  if (build.kind !== 'proposal') throw new Error('expected a proposal');
  return build;
}

const acceptAll = (p: Proposal, project: Project) =>
  decided(p, project, { level: 'proposal', id: null }, 'accepted');

/** `Apply accepted` of every change, as the review would. */
function applyAll(current: Project, proposal: Proposal): Project {
  const applied = applyAccepted(current, acceptAll(proposal, current), AT);
  if (!applied.ok) throw new Error(JSON.stringify(applied.issues));
  return applied.project;
}

const entities = (p: Proposal) => [...new Set(p.changes.map((c) => c.entity))].sort();

/** A project with a third container (`I3`, `images/new.png`) and a marking on it. */
function withThird(p: Project, file = 'images/new.png'): Project {
  return addContainer(p, { id: 'I3', file, width: 800, height: 600 });
}

describe('buildRestoreProposal: identity and the diff', () => {
  it('builds an open proposal from the current project to the commit, with its origin and author', () => {
    const current = renameMarking(sampleProject(), 'M1', 'Renamed');
    const snapshot = sampleProject();
    const { proposal, copies } = restored(buildRestoreProposal(input(current, snapshot)));
    expect(proposal).toMatchObject({
      id: ID,
      title: `Restore ${SHORT} · Add the door`,
      origin: `git ${SHORT}`,
      author: 'Ana Souza',
      createdAt: AT,
      status: 'open',
      revision: 0,
      baseRevision: current.revision,
    });
    expect(proposal.description).toBe(`Restored from commit ${HASH}.`);
    // A renamed marking is a change of its name and nothing else: no file travels.
    expect(proposal.changes.map((c) => [c.entity, c.entityId, c.field])).toEqual([
      ['marking', 'M1', 'name'],
    ]);
    expect(copies).toEqual([]);
  });

  it('is empty when the commit equals the current project', () => {
    const p = sampleProject();
    expect(buildRestoreProposal(input(p, p))).toEqual({ kind: 'empty' });
    expect(buildRestoreProposal(input(p, { ...p }))).toEqual({ kind: 'empty' });
  });

  it('takes the project name and the arrivals from the current project: they are never a change', () => {
    const current: Project = {
      ...sampleProject(),
      arrivals: [{ root: 'M1', from: 'V1', fromName: 'Mobile' }],
    };
    const snapshot: Project = {
      ...sampleProject(),
      project: { ...sampleProject().project, name: 'Old name' },
      arrivals: [],
    };
    expect(buildRestoreProposal(input(current, snapshot))).toEqual({ kind: 'empty' });
    // With another real change, the proposal still carries neither.
    const { proposal } = restored(
      buildRestoreProposal(
        input(removeMarking(current, 'M4'), { ...snapshot, revision: 9 }),
      ),
    );
    expect(proposal.changes.every((c) => c.entity !== 'project')).toBe(true);
    expect(JSON.stringify(proposal.changes)).not.toContain('Old name');
    expect(JSON.stringify(proposal.changes)).not.toContain('Mobile');
  });
});

describe('buildRestoreProposal: images', () => {
  it('a container deleted since the commit comes back with its image: one copy into the proposal', () => {
    const snapshot = sampleProject();
    const current = removeContainer(snapshot, 'I2');
    const { proposal, copies } = restored(buildRestoreProposal(input(current, snapshot)));
    expect(changeOf(proposal, 'image', 'I2').kind).toBe('create');
    expect(copies).toEqual([
      { from: 'images/frente.jpg', to: `proposals/${ID}/images/frente.jpg` },
    ]);
    // The same path cited now and at the commit is the same file: `lateral.jpg` is not copied.
    expect(copies.map((c) => c.from)).not.toContain('images/lateral.jpg');
  });

  it('a name that is taken now: the file is renamed, the change cites the new name and the copy reads the old path', () => {
    const snapshot = withThird(sampleProject());
    const current = sampleProject();
    const { proposal, copies } = restored(
      buildRestoreProposal(
        input(current, snapshot, {
          taken: new Set(['images/new.png', 'images/lateral.jpg']),
        }),
      ),
    );
    const created = changeOf(proposal, 'image', 'I3');
    expect(created.to).toMatchObject({ file: 'images/new-2.png' });
    expect(copies).toEqual([
      { from: 'images/new.png', to: `proposals/${ID}/images/new-2.png` },
    ]);
  });

  it('renames compare file names without case, skip names the commit itself uses and never collide with each other', () => {
    let snapshot = withThird(sampleProject(), 'images/Shot.png');
    snapshot = addContainer(snapshot, {
      id: 'I4',
      file: 'images/shot-2.png',
      width: 10,
      height: 10,
    });
    const { proposal, copies } = restored(
      buildRestoreProposal(
        input(sampleProject(), snapshot, { taken: new Set(['images/shot.png']) }),
      ),
    );
    expect(changeOf(proposal, 'image', 'I3').to).toMatchObject({
      file: 'images/Shot-3.png',
    });
    expect(changeOf(proposal, 'image', 'I4').to).toMatchObject({
      file: 'images/shot-2.png',
    });
    expect(copies.map((c) => c.to).sort()).toEqual([
      `proposals/${ID}/images/Shot-3.png`,
      `proposals/${ID}/images/shot-2.png`,
    ]);
  });

  it('an unreadable image (a Git LFS pointer): a container that is not in the project now gets no file and is listed', () => {
    const snapshot = withThird(sampleProject());
    const { proposal, copies, unreadable } = restored(
      buildRestoreProposal(
        input(sampleProject(), snapshot, { unreadable: new Set(['images/new.png']) }),
      ),
    );
    expect(changeOf(proposal, 'image', 'I3').to).toMatchObject({ file: null });
    expect(copies).toEqual([]);
    expect(unreadable).toEqual(['images/new.png']);
    expect(proposal.description).toBe(
      `Restored from commit ${HASH}.\nUnreadable: images/new.png`,
    );
  });

  it('an unreadable image of a container the project still has keeps the current file (no image change) and is listed', () => {
    // The container I2 holds `frente.jpg` at the commit and another file now.
    const snapshot = sampleProject();
    const moved: Project = {
      ...sampleProject(),
      containers: sampleProject().containers.map((c) =>
        c.id === 'I2' ? { ...c, file: 'images/other.jpg' } : c,
      ),
    };
    const current = renameMarking(moved, 'M1', 'Renamed');
    const build = restored(
      buildRestoreProposal(
        input(current, snapshot, { unreadable: new Set(['images/frente.jpg']) }),
      ),
    );
    expect(build.proposal.changes.some((c) => c.entity === 'image')).toBe(false);
    expect(build.copies).toEqual([]);
    expect(build.unreadable).toEqual(['images/frente.jpg']);
    expect(build.proposal.description).toContain('Unreadable: images/frente.jpg');
  });

  it("an unreadable image of a container the project still has keeps the current file and its size, not the commit's", () => {
    const snapshot: Project = {
      ...sampleProject(),
      containers: sampleProject().containers.map((c) =>
        c.id === 'I2' ? { ...c, width: 1024, height: 768 } : c,
      ),
    };
    const current = renameMarking(
      {
        ...sampleProject(),
        containers: sampleProject().containers.map((c) =>
          c.id === 'I2' ? { ...c, file: 'images/other.jpg', width: 800, height: 600 } : c,
        ),
      },
      'M1',
      'Renamed',
    );
    const build = restored(
      buildRestoreProposal(
        input(current, snapshot, { unreadable: new Set(['images/frente.jpg']) }),
      ),
    );
    expect(build.proposal.changes.some((c) => c.entity === 'image')).toBe(false);
    const after = applyAll(current, build.proposal).containers.find((c) => c.id === 'I2');
    expect(after?.file).toBe('images/other.jpg');
    expect([after?.width, after?.height]).toEqual([800, 600]);
  });

  it('with the unreadable image as the only difference there is nothing to restore', () => {
    const current: Project = {
      ...sampleProject(),
      containers: sampleProject().containers.map((c) =>
        c.id === 'I2' ? { ...c, file: 'images/other.jpg' } : c,
      ),
    };
    expect(
      buildRestoreProposal(
        input(current, sampleProject(), { unreadable: new Set(['images/frente.jpg']) }),
      ),
    ).toEqual({ kind: 'empty' });
  });
});

/** `lib` v1 with an annotation `B1` whose value is in `label`; and the same project after v2 renamed it to `title`. */
function libPair() {
  const v1 = libProject(libSpec(1), [
    { id: 'B1', type: 'button', values: { label: 'OK', size: 3 } },
  ]);
  const v2spec = libSpec(2, undefined, {
    migrations: [
      {
        from: 1,
        to: 2,
        steps: [{ op: 'rename-field', type: 'button', from: 'label', to: 'title' }],
      },
    ],
  });
  const v2 = updateSpecialization(v1, v2spec, { newId: idGen('N') });
  return { v1, v2, v2spec };
}

describe('buildRestoreProposal: libraries (decision 3)', () => {
  it('a library older at the commit is migrated, never rolled back: no specialization change, the annotation in the current field', () => {
    const { v1, v2 } = libPair();
    expect(valuesOf(v1, 'B1').label).toBe('OK');
    expect(valuesOf(v2, 'B1').title).toBe('OK');
    // The commit also has a marking that the current project lost.
    const current = removeMarking(v2, 'M2');
    const { proposal } = restored(buildRestoreProposal(input(current, v1)));
    expect(entities(proposal)).toEqual(['marking']);
    expect(proposal.changes.some((c) => c.entity === 'specialization')).toBe(false);
    expect(proposal.changes.some((c) => c.entity === 'annotation')).toBe(false);
    // Applying it leaves the library at the current version and the value in the current field.
    const result = applyAll(current, proposal);
    expect(result.specializations[0]?.version).toBe(2);
    expect(valuesOf(result, 'B1')).toEqual(valuesOf(v2, 'B1'));
  });

  it('a commit whose library copy is at v1, in a project at v5 with no entries before 4: raised through the gap (decision 20)', () => {
    const v1 = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { label: 'OK', size: 3 } },
    ]);
    const v5spec = libSpec(5, undefined, {
      migrations: [
        {
          from: 4,
          to: 5,
          steps: [{ op: 'rename-field', type: 'button', from: 'label', to: 'title' }],
        },
      ],
    });
    const v5 = updateSpecialization(v1, v5spec, { newId: idGen('N') });
    expect(valuesOf(v5, 'B1').title).toBe('OK');
    const current = removeMarking(v5, 'M2');
    const { proposal } = restored(buildRestoreProposal(input(current, v1)));
    expect(entities(proposal)).toEqual(['marking']);
    expect(proposal.changes.some((c) => c.entity === 'specialization')).toBe(false);
    const result = applyAll(current, proposal);
    expect(result.specializations[0]?.version).toBe(5);
    expect(valuesOf(result, 'B1')).toEqual(valuesOf(v5, 'B1'));
  });

  it('the commit equal to the current project but for an older library: nothing to restore', () => {
    const { v1, v2 } = libPair();
    expect(buildRestoreProposal(input(v2, v1))).toEqual({ kind: 'empty' });
  });

  it('matches the layers by specialization and layer id: a layer that has another id now takes the current one', () => {
    const { v1, v2 } = libPair();
    // The same library layers carry other ids in the commit (the library was applied again).
    const fromLibrary = (id: string) =>
      v1.layers.some((l) => l.id === id && l.spec !== null);
    const renamed: Project = {
      ...v1,
      layers: v1.layers.map((l) => (fromLibrary(l.id) ? { ...l, id: `old-${l.id}` } : l)),
      annotations: v1.annotations.map((a) =>
        fromLibrary(a.layerId) ? { ...a, layerId: `old-${a.layerId}` } : a,
      ),
    };
    expect(renamed.layers.some((l) => l.id.startsWith('old-'))).toBe(true);
    expect(buildRestoreProposal(input(v2, renamed))).toEqual({ kind: 'empty' });
  });

  it('a library whose current copy cannot migrate (spec-missing-migrations): the entry is replaced, the annotation stays as it was and shows as a pending item', () => {
    const v1 = libProject(libSpec(1), [
      { id: 'B1', type: 'button', values: { label: 'OK', size: 3 } },
    ]);
    // Version 2 drops `label` and declares no migration: `updateSpecialization` refuses it.
    const v2spec = libSpec(2, {
      c: [
        {
          id: 'button',
          name: 'Button',
          allowedChildren: ['chip'],
          fields: [{ key: 'size', type: 'number' }],
        },
      ],
      e: [
        {
          id: 'chip',
          name: 'Chip',
          requiresOwner: true,
          fields: [
            { key: 'a', type: 'string' },
            { key: 'b', type: 'string' },
          ],
        },
      ],
    });
    expect(() => updateSpecialization(v1, v2spec)).toThrow();
    // The open project is already at v2 (it got there another way), its annotation untouched.
    const atV2: Project = {
      ...v1,
      specializations: v1.specializations.map((s) => ({
        ...s,
        version: 2,
        spec: v2spec,
      })),
    };
    const current = removeMarking(atV2, 'M2');
    const { proposal } = restored(buildRestoreProposal(input(current, v1)));
    expect(entities(proposal)).toEqual(['marking']);
    const result = applyAll(current, proposal);
    expect(result.specializations[0]?.version).toBe(2);
    expect(valuesOf(result, 'B1')).toEqual(valuesOf(v1, 'B1'));
    // The fields version 2 dropped show as pending items, as in a normal update.
    expect(getAnnotationIssues(result, 'B1')).toContainEqual({
      code: 'unknown-field',
      key: 'label',
    });
  });

  it('a library only at the commit: a create change, with every file of its package copied', () => {
    const current = sampleProject();
    const snapshot = applySpecialization(sampleProject(), libSpec(1), {
      newId: idGen('S'),
      packageSpecName: 'lib.spec.json',
    });
    const { proposal, copies } = restored(
      buildRestoreProposal(
        input(current, snapshot, {
          specFiles: [
            'specs/lib/lib.spec.json',
            'specs/lib/docs/button.md',
            'specs/lib/fonts/a.ttf',
            'specs/other/other.spec.json',
          ],
        }),
      ),
    );
    expect(changeOf(proposal, 'specialization', 'lib').kind).toBe('create');
    expect(copies).toEqual([
      {
        from: 'specs/lib/lib.spec.json',
        to: `proposals/${ID}/specs/lib/lib.spec.json`,
      },
      {
        from: 'specs/lib/docs/button.md',
        to: `proposals/${ID}/specs/lib/docs/button.md`,
      },
      {
        from: 'specs/lib/fonts/a.ttf',
        to: `proposals/${ID}/specs/lib/fonts/a.ttf`,
      },
    ]);
  });

  it('a library only at the commit that is a single file travels in the change: no package copy', () => {
    const snapshot = applySpecialization(sampleProject(), libSpec(1), {
      newId: idGen('S'),
    });
    const { proposal, copies } = restored(
      buildRestoreProposal(input(sampleProject(), snapshot)),
    );
    expect(changeOf(proposal, 'specialization', 'lib').kind).toBe('create');
    expect(copies).toEqual([]);
  });

  it('a library only now: a remove change, no copy', () => {
    const current = applySpecialization(sampleProject(), libSpec(1), {
      newId: idGen('S'),
      packageSpecName: 'lib.spec.json',
    });
    const { proposal, copies } = restored(
      buildRestoreProposal(
        input(current, sampleProject(), { specFiles: ['specs/lib/lib.spec.json'] }),
      ),
    );
    expect(changeOf(proposal, 'specialization', 'lib').kind).toBe('remove');
    expect(copies).toEqual([]);
  });

  it('a library newer at the commit (removed and added back older) is an ordinary update with its package copied', () => {
    const current = applySpecialization(sampleProject(), libSpec(1), {
      newId: idGen('S'),
      packageSpecName: 'lib.spec.json',
    });
    const snapshot = updateSpecialization(current, libSpec(2), {
      newId: idGen('N'),
      packageSpecName: 'lib.spec.json',
    });
    const { proposal, copies } = restored(
      buildRestoreProposal(
        input(current, snapshot, { specFiles: ['specs/lib/lib.spec.json'] }),
      ),
    );
    expect(changeOf(proposal, 'specialization', 'lib').kind).toBe('update');
    expect(copies).toEqual([
      {
        from: 'specs/lib/lib.spec.json',
        to: `proposals/${ID}/specs/lib/lib.spec.json`,
      },
    ]);
  });
});

describe('buildRestoreProposal: a project that starts empty', () => {
  it('restores into a project without containers', () => {
    const { proposal, copies } = restored(
      buildRestoreProposal(input(emptyProject(), sampleProject())),
    );
    expect(copies.map((c) => c.from).sort()).toEqual([
      'images/frente.jpg',
      'images/lateral.jpg',
    ]);
    expect(proposal.changes.some((c) => c.entity === 'image')).toBe(true);
  });
});
