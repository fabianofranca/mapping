import { describe, expect, it } from 'vitest';
import {
  PROPOSAL_STYLES_FORMAT_VERSION,
  addAnnotation,
  addLayer,
  addPerspective,
  applyAccepted,
  PROPOSAL_LAYER_ICONS_FORMAT_VERSION,
  buildMergeProposal,
  changeImageFile,
  applyStyle,
  createIconPack,
  createMarking,
  createPage,
  decide,
  deleteIconPack,
  deleteStyle,
  detachStyle,
  addPackIcons,
  parseProposal,
  renameIconPack,
  serializeProposal,
  updateStyle,
  patchProject,
  removeMarking,
  removeSpecialization,
  renameLayer,
  setLayerIcon,
  renameMarking,
  renamePage,
  renamePerspective,
  removeContainer,
  renameProject,
  replaceContainer,
  requiredChanges,
  reviewTree,
  setMarkingRect,
  validateProject,
  mergeProjects,
  type Change,
  type MergeResult,
  type Project,
} from '../../src/model';
import { deserialize, serialize } from '../../src/model';
import {
  ICONS_FORMAT,
  ICONS_FORMAT_VERSION,
  type IconSet,
} from '../../src/model/components/icons';
import { expectValid, moveLayerForTest, sampleProject } from './fixtures';
import { addChip, addStyle, chipProject } from './styleFixtures';
import {
  PLAIN_LAYER,
  find as markingById,
  plainTyped,
  r as rectOf,
  raw,
  structureProject,
} from '../support/structureFixtures';

// The three-way merge of two versions of a project (stage #3220, MG1): `mergeProjects(base, ours,
// theirs)` merges by entity and field what does not conflict and turns the rest into the changes
// of a merge proposal. One test per case of the phase's plan, then the guarantees of decision 8.

/** The merge of three projects that are the same project: never refused. */
function merge(base: Project, ours: Project, theirs: Project): MergeResult {
  const result = mergeProjects(base, ours, theirs);
  if ('refused' in result) throw new Error(`merge refused: ${result.refused}`);
  return result;
}

/** The merge with the options of stage #3231 (MR3): `files: true` when the driver can bring theirs' files. */
function mergeWith(
  base: Project,
  ours: Project,
  theirs: Project,
  options?: { files?: boolean },
): MergeResult {
  const result = mergeProjects(base, ours, theirs, options);
  if ('refused' in result) throw new Error(`merge refused: ${result.refused}`);
  return result;
}

const find = (changes: readonly Change[], pick: Partial<Change>): Change | undefined =>
  changes.find((c) =>
    (Object.keys(pick) as (keyof Change)[]).every((k) => c[k] === pick[k]),
  );

function base(): Project {
  return expectValid(sampleProject());
}

/** `base` with three layers, to reorder them. */
function withLayers(): Project {
  return expectValid(addLayer(base(), { id: 'L3', name: 'Lights', color: '#43A047' }));
}

const marking = (p: Project, id: string) => p.markings.find((m) => m.id === id);
const annotation = (p: Project, id: string) => p.annotations.find((a) => a.id === id);

describe('mergeProjects: merging what does not conflict', () => {
  it('different fields of one marking on each side: both merge, no conflict', () => {
    const b = base();
    const ours = renameMarking(b, 'M4', 'Ours');
    const theirs = setMarkingRect(b, 'M4', { x: 10, y: 10, width: 50, height: 50 });
    const r = merge(b, ours, theirs);
    expect(r.conflicts).toEqual([]);
    expect(r.kept).toEqual([]);
    expect(r.fallback).toBe(false);
    expect(r.merged).toBe(1);
    expect(marking(r.project, 'M4')).toMatchObject({
      name: 'Ours',
      rect: { x: 10, y: 10, width: 50, height: 50 },
    });
    expect(validateProject(r.project)).toEqual([]);
  });

  it('the same field to the same value: merged, no conflict', () => {
    const b = base();
    const ours = renameMarking(b, 'M4', 'Same');
    const theirs = renameMarking(b, 'M4', 'Same');
    const r = merge(b, ours, theirs);
    expect(r.conflicts).toEqual([]);
    expect(r.kept).toEqual([]);
    expect(r.merged).toBe(1);
    expect(marking(r.project, 'M4')?.name).toBe('Same');
  });

  it('the same field to different values: one conflict with from = base, and the result has ours', () => {
    const b = base();
    const r = merge(b, renameMarking(b, 'M1', 'Ours'), renameMarking(b, 'M1', 'Theirs'));
    expect(r.conflicts).toHaveLength(1);
    expect(r.conflicts[0]).toMatchObject({
      kind: 'update',
      entity: 'marking',
      entityId: 'M1',
      field: 'name',
      from: 'Porta',
      to: 'Theirs',
    });
    expect(r.merged).toBe(0);
    expect(marking(r.project, 'M1')?.name).toBe('Ours');
  });

  it('only theirs changes: the result has theirs values and no conflicts (ours = base)', () => {
    const b = base();
    const theirs = renameMarking(
      setMarkingRect(b, 'M4', { x: 5, y: 5, width: 20, height: 20 }),
      'M4',
      'T',
    );
    const r = merge(b, b, theirs);
    expect(r.conflicts).toEqual([]);
    expect(r.kept).toEqual([]);
    expect(marking(r.project, 'M4')).toEqual(marking(theirs, 'M4'));
  });
});

describe('mergeProjects: one side removed what the other changed', () => {
  it('ours removed a marking that theirs renamed: the proposal has the creation of theirs marking and of its annotations', () => {
    const b = base();
    const ours = removeMarking(b, 'M4');
    const theirs = renameMarking(b, 'M4', 'Renamed');
    const r = merge(b, ours, theirs);
    expect(marking(r.project, 'M4')).toBeUndefined();
    const creation = find(r.conflicts, {
      kind: 'create',
      entity: 'marking',
      entityId: 'M4',
    });
    expect(creation).toBeDefined();
    expect(creation?.to).toMatchObject({ id: 'M4', name: 'Renamed' });
    expect(
      find(r.conflicts, { kind: 'create', entity: 'annotation', entityId: 'A4' }),
    ).toBeDefined();
    // The rename is not a separate update: the creation carries it.
    expect(
      find(r.conflicts, { kind: 'update', entity: 'marking', entityId: 'M4' }),
    ).toBeUndefined();
    // Accepting everything brings the marking back with theirs name and its annotation.
    const applied = patchProject(r.project, r.conflicts);
    expect(applied.problems).toEqual([]);
    expect(marking(applied.project, 'M4')?.name).toBe('Renamed');
    expect(annotation(applied.project, 'A4')).toBeDefined();
    expect(validateProject(applied.project)).toEqual([]);
  });

  it('ours renamed a marking that theirs removed: the proposal has theirs removal', () => {
    const b = base();
    const ours = renameMarking(b, 'M4', 'Ours');
    const theirs = removeMarking(b, 'M4');
    const r = merge(b, ours, theirs);
    expect(marking(r.project, 'M4')?.name).toBe('Ours');
    const removal = find(r.conflicts, {
      kind: 'remove',
      entity: 'marking',
      entityId: 'M4',
    });
    expect(removal).toBeDefined();
    expect(removal?.from).toMatchObject({ id: 'M4', name: null });
    // What goes with the marking goes with its removal: nothing is left half done.
    expect(
      find(r.conflicts, { kind: 'remove', entity: 'annotation', entityId: 'A4' }),
    ).toBeDefined();
    expect(annotation(r.project, 'A4')).toBeDefined();
    const applied = patchProject(r.project, r.conflicts);
    expect(applied.problems).toEqual([]);
    expect(marking(applied.project, 'M4')).toBeUndefined();
    expect(validateProject(applied.project)).toEqual([]);
  });

  it('both removed the same marking: dropped, nothing to review', () => {
    const b = base();
    const r = merge(b, removeMarking(b, 'M4'), removeMarking(b, 'M4'));
    expect(r.conflicts).toEqual([]);
    expect(marking(r.project, 'M4')).toBeUndefined();
    expect(r.merged).toBeGreaterThan(0);
  });

  it('theirs creates an annotation on a marking that ours removed: a conflict (dependency), not an invalid result', () => {
    const b = base();
    const ours = removeMarking(b, 'M4');
    const theirs = addAnnotation(b, {
      id: 'A9',
      markingId: 'M4',
      layerId: 'L1',
      name: 'New',
    });
    const r = merge(b, ours, theirs);
    expect(r.fallback).toBe(false);
    expect(validateProject(r.project)).toEqual([]);
    expect(annotation(r.project, 'A9')).toBeUndefined();
    const created = find(r.conflicts, {
      kind: 'create',
      entity: 'annotation',
      entityId: 'A9',
    });
    expect(created).toBeDefined();
    // Accepting the annotation accepts the marking it needs.
    const marked = find(r.conflicts, {
      kind: 'create',
      entity: 'marking',
      entityId: 'M4',
    });
    expect(marked).toBeDefined();
    const proposal = { changes: r.conflicts } as const;
    expect(requiredChanges(proposal, [created?.id as string])).toContain(marked?.id);
    const applied = patchProject(r.project, r.conflicts);
    expect(applied.problems).toEqual([]);
    expect(validateProject(applied.project)).toEqual([]);
    expect(annotation(applied.project, 'A9')?.name).toBe('New');
  });

  it('ours added an annotation to a marking that theirs removed: theirs removal is the conflict, no orphan', () => {
    const b = base();
    const ours = addAnnotation(b, { id: 'A9', markingId: 'M4', layerId: 'L1' });
    const theirs = removeMarking(b, 'M4');
    const r = merge(b, ours, theirs);
    expect(r.fallback).toBe(false);
    expect(validateProject(r.project)).toEqual([]);
    expect(marking(r.project, 'M4')).toBeDefined();
    expect(
      find(r.conflicts, { kind: 'remove', entity: 'marking', entityId: 'M4' }),
    ).toBeDefined();
  });
});

describe('mergeProjects: fixes of the code review', () => {
  const withArrow = (): Project => {
    const b = createMarking(base(), {
      id: 'M5',
      containerId: 'I2',
      rect: { x: 200, y: 200, width: 100, height: 100 },
    });
    return {
      ...b,
      arrows: [
        {
          id: 'AR1',
          from: 'M4',
          to: 'M5',
          fromSide: null,
          toSide: null,
          points: [],
          style: 'curve',
          name: null,
          locked: false,
        } as Project['arrows'][number],
      ],
    };
  };

  it('ours edited an arrow field that theirs removed: theirs removal is the conflict, ours edit is not lost', () => {
    const b = withArrow();
    const ours: Project = { ...b, arrows: b.arrows.map((a) => ({ ...a, name: 'Ours' })) };
    const theirs: Project = { ...b, arrows: [] };
    const r = merge(b, ours, theirs);
    expect(r.fallback).toBe(false);
    expect(r.project.arrows[0]?.name).toBe('Ours');
    expect(
      find(r.conflicts, { kind: 'remove', entity: 'arrow', entityId: 'AR1' }),
    ).toBeDefined();
  });

  it('ours removed an arrow that theirs edited: the removal stays and theirs edit is reported as kept', () => {
    const b = withArrow();
    const ours: Project = { ...b, arrows: [] };
    const theirs: Project = {
      ...b,
      arrows: b.arrows.map((a) => ({ ...a, name: 'Theirs' })),
    };
    const r = merge(b, ours, theirs);
    expect(r.project.arrows).toEqual([]);
    expect(r.kept).toEqual([{ entity: 'arrow', id: 'AR1', field: 'name' }]);
  });

  it('theirs creates a marking inside one ours removed: it merges, the settle gives it a parent', () => {
    const b = base();
    const ours = removeMarking(b, 'M2');
    const theirs = createMarking(b, {
      id: 'M5',
      containerId: 'I1',
      rect: { x: 1450, y: 1250, width: 100, height: 100 },
    });
    expect(marking(theirs, 'M5')?.parentId).toBe('M2');
    const r = merge(b, ours, theirs);
    expect(r.fallback).toBe(false);
    expect(r.conflicts).toEqual([]);
    expect(validateProject(r.project)).toEqual([]);
    expect(marking(r.project, 'M5')).toBeDefined();
    expect(marking(r.project, 'M5')?.parentId).not.toBe('M2');
  });

  it('the fallback drops only the kept field of an entity, not its other changes', () => {
    const b = expectValid(createPage(base(), { id: 'PG2', name: 'Second' }));
    const file = (p: Project, name: string): Project =>
      replaceContainer(p, 'I2', { file: name, width: 1000, height: 1000 });
    const ours = renamePage(file(b, 'images/ours.jpg'), 'PG1', 'Same');
    const named: Project = {
      ...file(b, 'images/theirs.jpg'),
      containers: file(b, 'images/theirs.jpg').containers.map((c) =>
        c.id === 'I2' ? { ...c, name: 'Theirs' } : c,
      ),
    };
    const theirs = renamePage(named, 'PG2', 'same');
    const r = merge(b, ours, theirs);
    expect(r.fallback).toBe(true);
    expect(r.kept).toContainEqual({ entity: 'image', id: 'I2', field: 'file' });
    expect(
      find(r.conflicts, { entity: 'image', entityId: 'I2', field: 'name', to: 'Theirs' }),
    ).toBeDefined();
  });
});

describe('mergeProjects: the order of the layers', () => {
  it('both reorder the same layers: a position conflict, ours order stays', () => {
    const b = withLayers();
    const ours = moveLayerForTest(b, 'L1', 1);
    const theirs = moveLayerForTest(b, 'L3', 0);
    const r = merge(b, ours, theirs);
    expect(r.conflicts.every((c) => c.entity === 'layer' && c.field === 'position')).toBe(
      true,
    );
    expect(r.conflicts.length).toBeGreaterThan(0);
    expect(r.project.layers.map((l) => l.id)).toEqual(ours.layers.map((l) => l.id));
  });

  it('only theirs reorders: theirs order, with ours rename kept', () => {
    const b = withLayers();
    const ours = renameLayer(b, 'L1', 'Renamed');
    const theirs = moveLayerForTest(b, 'L3', 0);
    const r = merge(b, ours, theirs);
    expect(r.conflicts).toEqual([]);
    expect(r.project.layers.map((l) => l.id)).toEqual(theirs.layers.map((l) => l.id));
    expect(r.project.layers.find((l) => l.id === 'L1')?.name).toBe('Renamed');
  });
});

describe('mergeProjects: what the proposal does not compare', () => {
  const root = (p: Project) =>
    p.containers.map((c, i) => ({ root: c.id, x: i * 6000, y: 0 }));
  const withPerspective = (): Project =>
    expectValid(
      addPerspective(base(), {
        id: 'P1',
        name: 'Original',
        items: root(base()),
      }),
    );

  it('a perspective both changed: in kept, ours on disk', () => {
    const b = withPerspective();
    const r = merge(
      b,
      renamePerspective(b, 'P1', 'Ours'),
      renamePerspective(b, 'P1', 'Theirs'),
    );
    expect(r.kept).toEqual([{ entity: 'perspective', id: 'P1', field: null }]);
    expect(r.conflicts).toEqual([]);
    expect(r.project.perspectives[0]?.name).toBe('Ours');
  });

  it('a perspective only theirs changed: theirs', () => {
    const b = withPerspective();
    const r = merge(b, b, renamePerspective(b, 'P1', 'Theirs'));
    expect(r.kept).toEqual([]);
    expect(r.project.perspectives[0]?.name).toBe('Theirs');
  });

  it('a perspective theirs created: it comes in', () => {
    const b = base();
    const theirs = addPerspective(b, {
      id: 'P2',
      name: 'New',
      items: root(b),
    });
    const r = merge(b, renameMarking(b, 'M4', 'Ours'), theirs);
    expect(r.project.perspectives.map((x) => x.id)).toEqual(['P2']);
    expect(r.kept).toEqual([]);
  });

  it('the project name: three-way, ours kept in kept when both changed it differently', () => {
    const b = base();
    const named = (p: Project, name: string): Project => ({
      ...p,
      project: { ...p.project, name },
    });
    const only = merge(b, b, named(b, 'Theirs'));
    expect(only.project.project.name).toBe('Theirs');
    expect(only.kept).toEqual([]);
    const both = merge(b, named(b, 'Ours'), named(b, 'Theirs'));
    expect(both.project.project.name).toBe('Ours');
    expect(both.kept).toEqual([{ entity: 'projectInfo', id: 'project', field: 'name' }]);
  });

  it('an arrow field only theirs changed: theirs; both changed differently: kept, ours', () => {
    let b = createMarking(base(), {
      id: 'M5',
      containerId: 'I2',
      rect: { x: 200, y: 200, width: 100, height: 100 },
    });
    b = {
      ...b,
      arrows: [
        {
          id: 'AR1',
          from: 'M4',
          to: 'M5',
          fromSide: null,
          toSide: null,
          points: [],
          style: b.arrows[0]?.style ?? 'solid',
          name: null,
          locked: false,
        } as Project['arrows'][number],
      ],
    };
    const label = (p: Project, name: string): Project => ({
      ...p,
      arrows: p.arrows.map((a) => ({ ...a, name })),
    });
    const only = merge(b, b, label(b, 'Theirs'));
    expect(only.project.arrows[0]?.name).toBe('Theirs');
    expect(only.kept).toEqual([]);
    const both = merge(b, label(b, 'Ours'), label(b, 'Theirs'));
    expect(both.project.arrows[0]?.name).toBe('Ours');
    expect(both.kept).toEqual([{ entity: 'arrow', id: 'AR1', field: 'name' }]);
  });
});

describe('mergeProjects: conflicts that cannot be reviewed stay as ours', () => {
  it('a specialization changed on both: in kept', () => {
    const spec = { id: 'S1', version: 1, file: 'specs/s1.json', spec: null };
    const b: Project = { ...base(), specializations: [spec] };
    const versioned = (version: number): Project => ({
      ...b,
      specializations: [{ ...spec, version }],
    });
    const r = merge(b, versioned(2), versioned(3));
    expect(r.kept).toEqual([{ entity: 'specialization', id: 'S1', field: null }]);
    expect(r.conflicts).toEqual([]);
    expect(r.project.specializations[0]?.version).toBe(2);
  });

  it('a docRepo changed on both: a conflict in the proposal, ours on disk', () => {
    const b: Project = { ...base(), docRepos: { D1: { localPath: '../docs' } } };
    const path = (localPath: string): Project => ({
      ...b,
      docRepos: { D1: { localPath } },
    });
    for (const options of [undefined, { files: true }]) {
      const r = mergeWith(b, path('../ours'), path('../theirs'), options);
      expect(r.kept).toEqual([]);
      expect(r.conflicts).toHaveLength(1);
      expect(r.conflicts[0]).toMatchObject({ entity: 'docRepo', entityId: 'D1' });
      expect(r.project.docRepos.D1?.localPath).toBe('../ours');
      const applied = patchProject(r.project, r.conflicts);
      expect(applied.problems).toEqual([]);
      expect(applied.project.docRepos.D1?.localPath).toBe('../theirs');
    }
  });

  it('a platformRepo changed on both: a conflict in the proposal, ours on disk', () => {
    const b: Project = { ...base(), platformRepos: { android: { localPath: '../app' } } };
    const path = (localPath: string): Project => ({
      ...b,
      platformRepos: { android: { localPath } },
    });
    for (const options of [undefined, { files: true }]) {
      const r = mergeWith(b, path('../ours'), path('../theirs'), options);
      expect(r.kept).toEqual([]);
      expect(r.conflicts).toHaveLength(1);
      expect(r.conflicts[0]).toMatchObject({
        entity: 'platformRepo',
        entityId: 'android',
      });
      expect(r.project.platformRepos.android?.localPath).toBe('../ours');
    }
  });

  it("a container's file changed on both: in kept", () => {
    const b = base();
    const ours = replaceContainer(b, 'I2', {
      file: 'images/ours.jpg',
      width: 1000,
      height: 1000,
    });
    const theirs = replaceContainer(b, 'I2', {
      file: 'images/theirs.jpg',
      width: 1000,
      height: 1000,
    });
    const r = merge(b, ours, theirs);
    expect(r.kept).toEqual([{ entity: 'image', id: 'I2', field: 'file' }]);
    expect(r.conflicts).toEqual([]);
    expect(r.project.containers.find((c) => c.id === 'I2')?.file).toBe('images/ours.jpg');
  });

  it('the same new id on both sides with different values: in kept', () => {
    const b = base();
    const created = (width: number): Project =>
      createMarking(b, {
        id: 'N1',
        containerId: 'I2',
        rect: { x: 500, y: 500, width, height: 100 },
      });
    const r = merge(b, created(100), created(200));
    expect(r.kept).toEqual([{ entity: 'marking', id: 'N1', field: null }]);
    expect(r.conflicts).toEqual([]);
    expect(marking(r.project, 'N1')?.rect.width).toBe(100);
  });

  it('the same new id on both sides with the same value: merged', () => {
    const b = base();
    const created = createMarking(b, {
      id: 'N1',
      containerId: 'I2',
      rect: { x: 500, y: 500, width: 100, height: 100 },
    });
    const r = merge(b, created, created);
    expect(r.kept).toEqual([]);
    expect(r.conflicts).toEqual([]);
    expect(marking(r.project, 'N1')).toBeDefined();
  });
});

describe('mergeProjects: validity and fallback', () => {
  it('an auto-merge that breaks an invariant: fallback, the project is ours and every theirs change goes to the proposal', () => {
    const b = expectValid(createPage(base(), { id: 'PG2', name: 'Second' }));
    // Each side renames a different page; together the names collide (`page-duplicate-name`).
    const ours = renamePage(b, 'PG1', 'Same');
    const theirs = renameMarking(renamePage(b, 'PG2', 'same'), 'M4', 'Theirs');
    expect(validateProject(ours)).toEqual([]);
    expect(validateProject(theirs)).toEqual([]);
    const r = merge(b, ours, theirs);
    expect(r.fallback).toBe(true);
    expect(validateProject(r.project)).toEqual([]);
    expect(r.project.pages.map((g) => g.name)).toEqual(['Same', 'Second']);
    expect(marking(r.project, 'M4')?.name).toBeNull();
    expect(
      find(r.conflicts, { entity: 'page', entityId: 'PG2', field: 'name', to: 'same' }),
    ).toBeDefined();
    expect(
      find(r.conflicts, {
        entity: 'marking',
        entityId: 'M4',
        field: 'name',
        to: 'Theirs',
      }),
    ).toBeDefined();
    expect(r.conflicts.every((c) => c.kind === 'update' && c.from !== undefined)).toBe(
      true,
    );
  });

  it('different project.id: refused', () => {
    const b = base();
    const other: Project = { ...b, project: { ...b.project, id: 'another-project' } };
    expect(mergeProjects(b, b, other)).toEqual({ refused: 'different-projects' });
    expect(mergeProjects(b, other, b)).toEqual({ refused: 'different-projects' });
  });
});

describe('mergeProjects: revision and updatedAt', () => {
  const at = (p: Project, revision: number, updatedAt: string): Project => ({
    ...p,
    revision,
    project: { ...p.project, updatedAt },
  });

  it('revision is the larger of ours and theirs plus 1, updatedAt the later one', () => {
    const b = base();
    const ours = at(renameMarking(b, 'M4', 'A'), 5, '2026-10-01T00:00:00.000Z');
    const theirs = at(renameMarking(b, 'M1', 'B'), 7, '2026-10-02T00:00:00.000Z');
    const r = merge(b, ours, theirs);
    expect(r.project.revision).toBe(8);
    expect(r.project.project.updatedAt).toBe('2026-10-02T00:00:00.000Z');
    const flipped = merge(
      b,
      at(renameMarking(b, 'M4', 'A'), 9, '2026-10-03T00:00:00.000Z'),
      theirs,
    );
    expect(flipped.project.revision).toBe(10);
    expect(flipped.project.project.updatedAt).toBe('2026-10-03T00:00:00.000Z');
  });

  it('the fallback carries the same revision and updatedAt', () => {
    const b = expectValid(createPage(base(), { id: 'PG2', name: 'Second' }));
    const ours = at(renamePage(b, 'PG1', 'Same'), 3, '2026-10-01T00:00:00.000Z');
    const theirs = at(renamePage(b, 'PG2', 'same'), 4, '2026-10-02T00:00:00.000Z');
    const r = merge(b, ours, theirs);
    expect(r.fallback).toBe(true);
    expect(r.project.revision).toBe(5);
    expect(r.project.project.updatedAt).toBe('2026-10-02T00:00:00.000Z');
  });
});

describe('mergeProjects: guarantees (decision 8)', () => {
  it('theirs = base: the result is ours, only revision and updatedAt change', () => {
    const b = base();
    const ours = renameMarking(
      setMarkingRect(b, 'M4', { x: 1, y: 1, width: 9, height: 9 }),
      'M4',
      'O',
    );
    const r = merge(b, ours, b);
    expect(r.conflicts).toEqual([]);
    expect(r.kept).toEqual([]);
    expect({
      ...r.project,
      revision: ours.revision,
      project: { ...r.project.project, updatedAt: ours.project.updatedAt },
    }).toEqual(ours);
    expect(r.project.revision).toBe(ours.revision + 1);
  });

  it('accepting every change of the proposal gives theirs value at the conflicting points', () => {
    const b = base();
    const r = merge(b, renameMarking(b, 'M1', 'Ours'), renameMarking(b, 'M1', 'Theirs'));
    const applied = patchProject(r.project, r.conflicts);
    expect(applied.problems).toEqual([]);
    expect(marking(applied.project, 'M1')?.name).toBe('Theirs');
  });

  it('the result goes through serialize and deserialize unchanged', () => {
    const b = base();
    const r = merge(b, renameMarking(b, 'M4', 'O'), renameMarking(b, 'M1', 'T'));
    const read = deserialize(serialize(r.project));
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.project).toEqual(r.project);
  });
});

describe('mergeProjects: the gaps of the closing review (stage #3231, MR1)', () => {
  const AT = '2026-10-01T00:00:00.000Z';

  /** Accepts the changes of the merge proposal (all, or those `only` picks) over the merged project. */
  function accept(r: MergeResult, only: (c: Change) => boolean = () => true) {
    let proposal = buildMergeProposal(r, { id: 'merge-test', createdAt: AT });
    for (const c of proposal.changes.filter(only)) {
      const decided = decide(
        proposal,
        reviewTree(proposal, r.project),
        { level: 'change', id: c.id },
        'accepted',
        AT,
      );
      if (!decided.ok) throw new Error(decided.reason);
      proposal = { ...proposal, decisions: decided.decisions };
    }
    return applyAccepted(r.project, proposal, AT);
  }
  const acceptAll = (r: MergeResult) => accept(r);

  describe.each([
    ['without a slot', undefined],
    ['in a slot', 'content'],
  ])('a materialized child created under a parent ours removed (%s)', (_name, slot) => {
    const parent = () => raw('P', rectOf(0, 0, 400, 400));
    const child = () =>
      raw('C', rectOf(10, 10, 100, 40), {
        parentId: 'P',
        ...(slot === undefined ? {} : { slot }),
      });

    it("C's creation is a conflict and P comes back whole in the proposal", () => {
      const b = structureProject([parent()], ['P']);
      const ours = removeMarking(b, 'P');
      const theirs = structureProject([parent(), child()], ['P', 'C']);
      const r = merge(b, ours, theirs);
      expect(r.fallback).toBe(false);
      expect(marking(r.project, 'C')).toBeUndefined();
      expect(marking(r.project, 'P')).toBeUndefined();
      expect(
        find(r.conflicts, { kind: 'create', entity: 'marking', entityId: 'C' }),
      ).toBeDefined();
      expect(
        find(r.conflicts, { kind: 'create', entity: 'marking', entityId: 'P' }),
      ).toBeDefined();
      expect(validateProject(r.project)).toEqual([]);
      const accepted = acceptAll(r);
      expect(accepted.ok).toBe(true);
      if (accepted.ok) {
        expect(markingById(accepted.project, 'C').parentId).toBe('P');
        expect(markingById(accepted.project, 'C').slot).toBe(slot);
      }
    });
  });

  it('an observation child created under a parent ours removed still merges (the settle gives it a parent)', () => {
    const b = structureProject([raw('P', rectOf(0, 0, 400, 400))]);
    const ours = removeMarking(b, 'P');
    const theirs = structureProject([
      raw('P', rectOf(0, 0, 400, 400)),
      raw('C', rectOf(10, 10, 100, 40), { parentId: 'P' }),
    ]);
    const r = merge(b, ours, theirs);
    expect(r.fallback).toBe(false);
    expect(r.conflicts).toEqual([]);
    expect(marking(r.project, 'C')).toBeDefined();
    expect(marking(r.project, 'C')?.parentId).not.toBe('P');
    expect(validateProject(r.project)).toEqual([]);
  });

  it('theirs removes a specialization ours added an annotation typed with: it is kept and its cascade is not merged halfway', () => {
    const b = plainTyped(
      structureProject([
        raw('A', rectOf(0, 0, 100, 100)),
        raw('B', rectOf(200, 0, 100, 100)),
      ]),
      'A',
    );
    const ours = plainTyped(b, 'B');
    const theirs = removeSpecialization(b, 'test', 'convert');
    const r = merge(b, ours, theirs);
    expect(r.fallback).toBe(false);
    expect(r.kept).toContainEqual({ entity: 'specialization', id: 'test', field: null });
    // Nothing of the removal is applied: the layer stays attached and the base annotation stays typed.
    expect(r.project.specializations.map((s) => s.id)).toEqual(['test']);
    expect(r.project.layers.find((l) => l.id === PLAIN_LAYER)?.spec).not.toBeNull();
    expect(annotation(r.project, 'A_A_plain')?.type).not.toBeNull();
    // The detachment and the type loss are conflicts in the proposal.
    expect(
      r.conflicts.some((c) => c.entity === 'layer' && c.entityId === PLAIN_LAYER),
    ).toBe(true);
    expect(
      r.conflicts.some((c) => c.entity === 'annotation' && c.entityId === 'A_A_plain'),
    ).toBe(true);
    expect(validateProject(r.project)).toEqual([]);
  });

  it('theirs only renames the project: merged is 1, nothing kept, no conflict', () => {
    const b = base();
    const r = merge(b, b, renameProject(b, 'Renamed by theirs'));
    expect(r.project.project.name).toBe('Renamed by theirs');
    expect(r.merged).toBe(1);
    expect(r.kept).toEqual([]);
    expect(r.conflicts).toEqual([]);
  });

  it('the fallback brings back what ours removed: the changes of the proposal can be accepted', () => {
    const b = expectValid(createPage(base(), { id: 'PG2', name: 'Second' }));
    // The page names collide (`page-duplicate-name`): the merge falls back. Ours also removed M4.
    const ours = removeMarking(renamePage(b, 'PG1', 'Same'), 'M4');
    const theirs = renameMarking(renamePage(b, 'PG2', 'same'), 'M4', 'Theirs');
    const r = merge(b, ours, theirs);
    expect(r.fallback).toBe(true);
    expect(marking(r.project, 'M4')).toBeUndefined();
    // M4 comes back whole: its creation and its annotation, with no update of a missing entity.
    expect(
      find(r.conflicts, { kind: 'create', entity: 'marking', entityId: 'M4' }),
    ).toBeDefined();
    expect(
      find(r.conflicts, { kind: 'create', entity: 'annotation', entityId: 'A4' }),
    ).toBeDefined();
    expect(
      find(r.conflicts, { kind: 'update', entity: 'marking', entityId: 'M4' }),
    ).toBeUndefined();
    const accepted = accept(r, (c) => c.entity !== 'page');
    expect(accepted.ok).toBe(true);
    if (accepted.ok) {
      expect(marking(accepted.project, 'M4')?.name).toBe('Theirs');
      expect(annotation(accepted.project, 'A4')).toBeDefined();
    }
    // Accepting the page rename too is the collision that made the merge fall back, not a missing entity.
    const all = acceptAll(r);
    expect(all.ok).toBe(false);
    if (!all.ok) expect(all.issues.map((i) => i.code)).not.toContain('entity-missing');
  });
});

describe('mergeProjects: images and libraries in the proposal (stage #3231, MR3)', () => {
  const AT = '2026-10-01T00:00:00.000Z';
  const SPEC = { id: 'S1', version: 1, file: 'specs/s1/s1.spec.json', spec: null };

  const withSpec = (version: number): Project => ({
    ...base(),
    specializations: [{ ...SPEC, version }],
  });

  function imageBranches(): { b: Project; ours: Project; theirs: Project } {
    const b = base();
    return {
      b,
      ours: replaceContainer(b, 'I2', {
        file: 'images/ours.jpg',
        width: 1000,
        height: 1000,
      }),
      theirs: replaceContainer(b, 'I2', {
        file: 'images/theirs.jpg',
        width: 1000,
        height: 1000,
      }),
    };
  }

  it("without the option, a container's file changed on both is kept (today's result)", () => {
    const { b, ours, theirs } = imageBranches();
    for (const options of [undefined, { files: false }]) {
      const r = mergeWith(b, ours, theirs, options);
      expect(r.kept).toEqual([{ entity: 'image', id: 'I2', field: 'file' }]);
      expect(r.conflicts).toEqual([]);
    }
  });

  it("with files: true, a container's file changed on both is a conflict, ours on disk", () => {
    const { b, ours, theirs } = imageBranches();
    const r = mergeWith(b, ours, theirs, { files: true });
    expect(r.kept).toEqual([]);
    const change = find(r.conflicts, { entity: 'image', entityId: 'I2', field: 'file' });
    expect(change).toMatchObject({
      kind: 'update',
      from: { file: 'images/frente.jpg' },
      to: { file: 'images/theirs.jpg' },
    });
    expect(changeImageFile(change as Change)).toBe('images/theirs.jpg');
    expect(r.project.containers.find((c) => c.id === 'I2')?.file).toBe('images/ours.jpg');
  });

  it('a specialization changed on both: kept without the option, one conflict with it', () => {
    const b = withSpec(1);
    const without = mergeWith(b, withSpec(2), withSpec(3));
    expect(without.kept).toEqual([{ entity: 'specialization', id: 'S1', field: null }]);
    expect(without.conflicts).toEqual([]);
    const withFiles = mergeWith(b, withSpec(2), withSpec(3), { files: true });
    expect(withFiles.kept).toEqual([]);
    expect(withFiles.conflicts).toHaveLength(1);
    expect(withFiles.conflicts[0]).toMatchObject({
      entity: 'specialization',
      entityId: 'S1',
    });
    expect(withFiles.project.specializations[0]?.version).toBe(2);
  });

  describe('a container ours removed that theirs changed (the resurrection brings its creation)', () => {
    // Ours removes the container I2 and its marking; theirs renames the marking.
    function branches(): { b: Project; ours: Project; theirs: Project } {
      const b = base();
      const ours = expectValid(removeContainer(b, 'I2'));
      return { b, ours, theirs: renameMarking(b, 'M4', 'Theirs') };
    }

    it('without the option the creation goes to kept with what depends on it, and nothing is left to fail', () => {
      const { b, ours, theirs } = branches();
      const r = mergeWith(b, ours, theirs);
      expect(r.fallback).toBe(false);
      expect(r.kept).toContainEqual({ entity: 'image', id: 'I2', field: null });
      expect(r.kept).toContainEqual({ entity: 'marking', id: 'M4', field: null });
      expect(r.conflicts.some((c) => c.entity === 'image')).toBe(false);
      // What stays in the proposal can be accepted whole.
      let proposal = buildMergeProposal(r, { id: 'merge-test', createdAt: AT });
      for (const c of proposal.changes) {
        const decided = decide(
          proposal,
          reviewTree(proposal, r.project),
          { level: 'change', id: c.id },
          'accepted',
          AT,
        );
        if (!decided.ok) throw new Error(decided.reason);
        proposal = { ...proposal, decisions: decided.decisions };
      }
      expect(applyAccepted(r.project, proposal, AT).ok).toBe(true);
    });

    it('with files: true the creation is in the proposal with its image file', () => {
      const { b, ours, theirs } = branches();
      const r = mergeWith(b, ours, theirs, { files: true });
      expect(r.kept).toEqual([]);
      const created = find(r.conflicts, {
        kind: 'create',
        entity: 'image',
        entityId: 'I2',
      });
      expect(created).toBeDefined();
      expect(changeImageFile(created as Change)).toBe('images/frente.jpg');
    });
  });
});

// Type styles and icon packs in the merge (stage #4147, TS5): `style` and `iconPack` merge by entity like the
// others, the annotation's `style` depends on its style, and a merge proposal that carries one is formatVersion 18.
describe('mergeProjects: type styles and icon packs', () => {
  const AT = '2026-10-01T00:00:00.000Z';
  const square = { paths: [{ d: 'M0 0h24v24H0z' }] };
  const circle = { paths: [{ d: 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20z' }] };
  const iconSet = (icons: Record<string, unknown>): IconSet =>
    ({
      format: ICONS_FORMAT,
      formatVersion: ICONS_FORMAT_VERSION,
      viewBox: [24, 24],
      icons,
    }) as unknown as IconSet;

  /** A project with the style `S0` ("Base") used by the annotation `A1`, and the pack `brand`. */
  function styled(): Project {
    let p = chipProject();
    p = addStyle(p, 'S0', { tint: '#ff0000' }, 'Base');
    p = addChip(p, 'A1', { style: 'S0' });
    return createIconPack(p, {
      id: 'brand',
      name: 'Brand',
      icons: iconSet({ a: square }),
    });
  }

  const styleOf = (p: Project, id: string) => p.styles?.find((s) => s.id === id);
  const packOf = (p: Project, id: string) => p.iconPacks?.find((s) => s.id === id);

  it('two styles added, one on each side: both are in the result, no conflict', () => {
    const b = styled();
    const r = merge(
      b,
      addStyle(b, 'S1', { tint: '#00ff00' }, 'Ours'),
      addStyle(b, 'S2', { tint: '#0000ff' }, 'Theirs'),
    );
    expect(r.conflicts).toEqual([]);
    expect(r.kept).toEqual([]);
    expect(r.fallback).toBe(false);
    expect(styleOf(r.project, 'S1')).toBeDefined();
    expect(styleOf(r.project, 'S2')).toBeDefined();
    expect(validateProject(r.project)).toEqual([]);
  });

  it('two new styles with the same name for the same type: the invariant breaks, so the fallback sends theirs to the proposal', () => {
    const b = styled();
    const r = merge(
      b,
      addStyle(b, 'S1', { tint: '#00ff00' }, 'Same'),
      addStyle(b, 'S2', { tint: '#0000ff' }, 'Same'),
    );
    expect(r.fallback).toBe(true);
    expect(styleOf(r.project, 'S1')).toBeDefined();
    expect(styleOf(r.project, 'S2')).toBeUndefined();
    expect(r.conflicts.map((c) => [c.entity, c.entityId, c.kind])).toEqual([
      ['style', 'S2', 'create'],
    ]);
  });

  it('the same value of one style changed on both sides: one conflict with from = base, and the merge proposal is formatVersion 18', () => {
    const b = styled();
    const change = (to: string) => updateStyle(b, 'S0', { values: { tint: to } });
    const r = merge(b, change('#111111'), change('#222222'));
    expect(r.conflicts).toHaveLength(1);
    expect(r.conflicts[0]).toMatchObject({
      kind: 'update',
      entity: 'style',
      entityId: 'S0',
      field: 'values.tint',
      from: '#ff0000',
      to: '#222222',
    });
    expect(styleOf(r.project, 'S0')?.values.tint).toBe('#111111');
    const proposal = buildMergeProposal(r, { id: 'merge-style', createdAt: AT });
    expect(proposal.formatVersion).toBe(PROPOSAL_STYLES_FORMAT_VERSION);
    const read = parseProposal(JSON.parse(serializeProposal(proposal)));
    expect(read.ok).toBe(true);
  });

  it('different values of one style changed on each side: both merge', () => {
    let b = styled();
    b = updateStyle(b, 'S0', { values: { tint: '#ff0000', size: 's' } });
    const r = merge(
      b,
      updateStyle(b, 'S0', { values: { tint: '#111111', size: 's' } }),
      updateStyle(b, 'S0', { values: { tint: '#ff0000', size: 'l' } }),
    );
    expect(r.conflicts).toEqual([]);
    expect(styleOf(r.project, 'S0')?.values).toEqual({ tint: '#111111', size: 'l' });
  });

  it('two packs added with different ids: both are in the result, no conflict', () => {
    const b = styled();
    const r = merge(
      b,
      createIconPack(b, { id: 'ours', name: 'Ours', icons: iconSet({ x: square }) }),
      createIconPack(b, { id: 'theirs', name: 'Theirs', icons: iconSet({ y: circle }) }),
    );
    expect(r.conflicts).toEqual([]);
    expect(r.kept).toEqual([]);
    expect(packOf(r.project, 'ours')).toBeDefined();
    expect(packOf(r.project, 'theirs')?.icons).not.toBeNull();
  });

  it('an icon added on each side to one pack: both merge', () => {
    const b = styled();
    const r = merge(
      b,
      addPackIcons(b, 'brand', iconSet({ b: circle })),
      addPackIcons(b, 'brand', iconSet({ c: square })),
    );
    expect(r.conflicts).toEqual([]);
    expect(Object.keys(packOf(r.project, 'brand')?.icons?.icons ?? {}).sort()).toEqual([
      'a',
      'b',
      'c',
    ]);
  });

  describe('a pack created on both sides with different content', () => {
    function branches() {
      const b = styled();
      return {
        b,
        ours: createIconPack(b, {
          id: 'new',
          name: 'New',
          icons: iconSet({ x: square }),
        }),
        theirs: createIconPack(b, {
          id: 'new',
          name: 'New',
          icons: iconSet({ x: circle }),
        }),
      };
    }

    it('stays as ours: a creation with the same id cannot be accepted', () => {
      const { b, ours, theirs } = branches();
      const r = merge(b, ours, theirs);
      expect(r.conflicts).toEqual([]);
      expect(r.kept).toContainEqual({ entity: 'iconPack', id: 'new', field: null });
    });
  });

  it('a creation of a pack that conflicts needs its file: kept without files, in the proposal with them', () => {
    const b = styled();
    // Ours deletes the pack `brand`, theirs renames it: the rename conflicts and the pack comes back whole.
    // Its file must travel with it: without the driver's files the whole stays kept.
    const without = mergeWith(
      b,
      deleteIconPack(b, 'brand'),
      renameIconPack(b, 'brand', 'Theirs'),
    );
    expect(without.kept).toContainEqual({ entity: 'iconPack', id: 'brand', field: null });
    expect(without.conflicts.filter((c) => c.entity === 'iconPack')).toEqual([]);
    const withFiles = mergeWith(
      b,
      deleteIconPack(b, 'brand'),
      renameIconPack(b, 'brand', 'Theirs'),
      { files: true },
    );
    expect(withFiles.kept).toEqual([]);
    expect(withFiles.conflicts.find((c) => c.entity === 'iconPack')).toMatchObject({
      kind: 'create',
      entityId: 'brand',
    });
  });

  describe('the annotation style depends on its style', () => {
    it('theirs applies a style ours removed: the annotation change and the style come back, both conflicts', () => {
      let b = styled();
      b = addStyle(b, 'S1', { tint: '#00ff00' }, 'Other');
      const ours = deleteStyle(b, 'S1');
      const theirs = applyStyle(b, 'A1', 'S1');
      const r = merge(b, ours, theirs);
      expect(styleOf(r.project, 'S1')).toBeUndefined();
      expect(annotation(r.project, 'A1')?.style).toBe('S0');
      expect(r.conflicts.map((c) => `${c.entity}:${c.kind}:${c.field ?? ''}`)).toEqual([
        'style:create:',
        'annotation:update:style',
      ]);
      let proposal = buildMergeProposal(r, { id: 'merge-dep', createdAt: AT });
      for (const c of proposal.changes) {
        const decided = decide(
          proposal,
          reviewTree(proposal, r.project),
          { level: 'change', id: c.id },
          'accepted',
          AT,
        );
        if (!decided.ok) throw new Error(decided.reason);
        proposal = { ...proposal, decisions: decided.decisions };
      }
      const applied = applyAccepted(r.project, proposal, AT);
      expect(applied.ok).toBe(true);
    });

    it('ours detaches an annotation, theirs changes a value of its style: both merge', () => {
      const b = styled();
      const r = merge(
        b,
        detachStyle(b, 'A1'),
        updateStyle(b, 'S0', { values: { tint: '#222222' } }),
      );
      expect(r.conflicts).toEqual([]);
      expect(annotation(r.project, 'A1')?.style).toBeUndefined();
    });

    it('theirs removes a style ours still uses: the removal conflicts', () => {
      let b = styled();
      b = addStyle(b, 'S1', { tint: '#00ff00' }, 'Other');
      const r = merge(b, applyStyle(b, 'A1', 'S1'), deleteStyle(b, 'S1'));
      // theirs' removal of S1 conflicts with ours citing it
      expect(r.conflicts.some((c) => c.entity === 'style' && c.kind === 'remove')).toBe(
        true,
      );
      expect(styleOf(r.project, 'S1')).toBeDefined();
    });
  });
});

describe('mergeProjects: the layer icon (stage #5127, LM1)', () => {
  it('two sides changing different fields of a layer merge', () => {
    const b = withLayers();
    const ours = setLayerIcon(b, 'L1', { pack: 'brand', name: 'star' });
    const theirs = renameLayer(b, 'L1', 'Renamed');
    const r = merge(b, ours, theirs);
    expect(r.conflicts).toEqual([]);
    const merged = r.project.layers.find((l) => l.id === 'L1');
    expect(merged?.name).toBe('Renamed');
    expect(merged?.icon).toEqual({ pack: 'brand', name: 'star' });
  });

  it('the same icon changed on both sides is a conflict', () => {
    const b = withLayers();
    const ours = setLayerIcon(b, 'L1', { pack: 'brand', name: 'star' });
    const theirs = setLayerIcon(b, 'L1', { pack: 'brand', name: 'bolt' });
    const r = merge(b, ours, theirs);
    expect(
      r.conflicts.some(
        (c) => c.entity === 'layer' && c.entityId === 'L1' && c.field === 'icon',
      ),
    ).toBe(true);
  });

  it('the merge proposal of an icon conflict is written at 22 and parses', () => {
    const b = withLayers();
    const ours = setLayerIcon(b, 'L1', { pack: 'brand', name: 'star' });
    const theirs = setLayerIcon(b, 'L1', { pack: 'brand', name: 'bolt' });
    const r = merge(b, ours, theirs);
    const proposal = buildMergeProposal(r, {
      id: 'merge-icon',
      createdAt: '2026-10-01T00:00:00.000Z',
    });
    expect(proposal.formatVersion).toBe(PROPOSAL_LAYER_ICONS_FORMAT_VERSION);
    expect(parseProposal(JSON.parse(JSON.stringify(proposal))).ok).toBe(true);
  });
});

describe('mergeProjects: mirrors (stage #5513, schema v36)', () => {
  /** `base()` with `I4`, another 4000 x 3000 original, and `I3`, a mirror of `I1`. */
  const withMirror = (p: Project, mirrorOf = 'I1'): Project => ({
    ...p,
    containers: [
      ...p.containers,
      {
        ...p.containers[0]!,
        id: 'I3',
        name: null,
        file: null,
        background: null,
        parentId: null,
        placement: { x: 20000, y: 0, scale: 1 },
        mirrorOf,
      },
    ],
  });
  const twoOriginals = (): Project => {
    const p = base();
    return expectValid({
      ...p,
      containers: [
        ...p.containers,
        {
          ...p.containers[0]!,
          id: 'I4',
          file: 'images/other.jpg',
          placement: { x: 40000, y: 0, scale: 1 },
        },
      ],
    });
  };
  const mirrorOfI3 = (p: Project) => p.containers.find((c) => c.id === 'I3')?.mirrorOf;

  it('a mirror theirs created comes in with its `mirrorOf`', () => {
    const b = base();
    const r = merge(b, renameMarking(b, 'M4', 'Ours'), expectValid(withMirror(b)));
    expect(r.conflicts).toEqual([]);
    expect(r.fallback).toBe(false);
    expect(mirrorOfI3(r.project)).toBe('I1');
  });

  it('`mirrorOf` only theirs changed: theirs', () => {
    const b = expectValid(withMirror(twoOriginals()));
    const theirs = expectValid(withMirror(twoOriginals(), 'I4'));
    const r = merge(b, b, theirs);
    expect(r.kept).toEqual([]);
    expect(mirrorOfI3(r.project)).toBe('I4');
  });

  it('`mirrorOf` both changed differently: ours, listed in kept', () => {
    const b = expectValid(withMirror(twoOriginals()));
    const ours = expectValid(withMirror(twoOriginals(), 'I4'));
    const theirs: Project = {
      ...b,
      containers: b.containers.map((c) => {
        if (c.id !== 'I3') return c;
        const { mirrorOf: _mirrorOf, ...rest } = c;
        void _mirrorOf;
        return { ...rest, background: '#FFFFFF' };
      }),
    };
    const r = merge(b, ours, expectValid(theirs));
    expect(mirrorOfI3(r.project)).toBe('I4');
    expect(r.kept).toContainEqual({ entity: 'image', id: 'I3', field: 'mirrorOf' });
  });
});
