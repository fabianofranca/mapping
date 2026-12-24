// Schema v36 (mirror containers, stage #5513 MI2): `containers[].mirrorOf`, the id of the original container. A
// mirror has `file` and `background` `null` and the original's size and settings. The key goes last in the
// container and only on a mirror; `null` and `""` read as absent. The v35 → v36 migration only changes the number.
import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  deserialize,
  migrate,
  migrateFrom35To36,
  migrations,
  repairProject,
  serialize,
  validateProject,
  type Project,
  type ProjectContainer,
} from '../../src/model';
import { expectValid, image, sampleProject } from './fixtures';
import { idGen } from './specFixtures';

type Raw = Record<string, unknown>;

const rawOf = (p: Project): Raw => JSON.parse(serialize(p)) as Raw;
const containersOf = (raw: Raw): Raw[] => raw.containers as Raw[];

/** `I3`, a mirror of `I1` of the sample project, far to the right. */
function mirrorOfI1(p: Project, patch: Partial<ProjectContainer> = {}): ProjectContainer {
  const original = image(p, 'I1');
  return {
    ...original,
    id: 'I3',
    name: null,
    file: null,
    background: null,
    placement: { x: 20000, y: 0, scale: 1 },
    mirrorOf: 'I1',
    ...patch,
  };
}

const withContainers = (p: Project, ...more: ProjectContainer[]): Project => ({
  ...p,
  containers: [...p.containers, ...more],
});

const mirrored = (patch: Partial<ProjectContainer> = {}): Project => {
  const p = sampleProject();
  return withContainers(p, mirrorOfI1(p, patch));
};

const setOriginal = (p: Project, patch: Partial<ProjectContainer>): Project => ({
  ...p,
  containers: p.containers.map((c) => (c.id === 'I1' ? { ...c, ...patch } : c)),
});

function opened(raw: Raw): Project {
  const result = deserialize(JSON.stringify(raw), migrations);
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  return result.project;
}

const repair = (p: Project) => repairProject(p, validateProject(p), idGen('NEW'));

const issuesOf = (p: Project) => validateProject(p).map((i) => [i.code, i.entity, i.id]);

describe('schema v36', () => {
  it('the version is 36 and the registry has the v35 → v36 migration', () => {
    expect(SCHEMA_VERSION).toBe(36);
    expect(migrations.get(35)).toBe(migrateFrom35To36);
  });

  it.each([33, 34, 35])('a v%i file opens with only the number changed', (version) => {
    const raw = { ...rawOf(sampleProject()), schemaVersion: version };
    expect(migrate(raw, version)).toEqual({
      ok: true,
      data: { ...raw, schemaVersion: 36 },
    });
    expect(rawOf(opened(raw))).toEqual({ ...raw, schemaVersion: 36 });
  });

  it('a file of the next version opens read-only', () => {
    const raw = { ...rawOf(sampleProject()), schemaVersion: 37 };
    const result = deserialize(JSON.stringify(raw), migrations);
    expect(result.ok && result.readOnly).toBe(true);
  });

  it('a mirror round-trips, `mirrorOf` written last in the container', () => {
    const p = expectValid(mirrored({ variantGroup: undefined }));
    const written = containersOf(rawOf(p))[2] as Raw;
    expect(written.mirrorOf).toBe('I1');
    expect(written.file).toBeNull();
    expect(written.background).toBeNull();
    expect(Object.keys(written).at(-1)).toBe('mirrorOf');
    expect(image(opened(rawOf(p)), 'I3').mirrorOf).toBe('I1');
  });

  it('a project without mirrors writes no `mirrorOf` key', () => {
    for (const c of containersOf(rawOf(sampleProject()))) {
      expect('mirrorOf' in c).toBe(false);
    }
  });

  it.each([null, ''])('`%j` reads as absent and writes no key', (value) => {
    const raw = rawOf(sampleProject());
    for (const c of containersOf(raw)) c.mirrorOf = value;
    const p = opened(raw);
    expect(p.containers.every((c) => c.mirrorOf === undefined)).toBe(true);
    for (const c of containersOf(rawOf(p))) expect('mirrorOf' in c).toBe(false);
  });
});

describe('mirror invariants and repairs (decision 9)', () => {
  it('mirror-missing: the key is dropped and the container gets a white background', () => {
    const p = mirrored({ mirrorOf: 'I9' });
    expect(issuesOf(p)).toEqual([['mirror-missing', 'image', 'I3']]);
    const result = repair(p);
    expect(result.unrepaired).toEqual([]);
    expect(image(result.project, 'I3').mirrorOf).toBeUndefined();
    expect(image(result.project, 'I3').background).toBe('#FFFFFF');
    expect(result.repaired).toEqual([
      { action: 'fixed', code: 'mirror-missing', entity: 'image', id: 'I3' },
    ]);
  });

  it('mirror-missing with a file keeps the file and no background', () => {
    const result = repair(mirrored({ mirrorOf: 'I9', file: 'images/own.png' }));
    expect(result.unrepaired).toEqual([]);
    expect(image(result.project, 'I3').file).toBe('images/own.png');
    expect(image(result.project, 'I3').background).toBeNull();
  });

  it('mirror-self: the key is dropped', () => {
    const p = mirrored({ mirrorOf: 'I3' });
    expect(issuesOf(p)).toEqual([['mirror-self', 'image', 'I3']]);
    const result = repair(p);
    expect(result.unrepaired).toEqual([]);
    expect(image(result.project, 'I3').mirrorOf).toBeUndefined();
    expect(image(result.project, 'I3').background).toBe('#FFFFFF');
  });

  it('mirror-of-mirror: points at the original, keeping its markings', () => {
    const base = mirrored();
    const p = withContainers(
      base,
      mirrorOfI1(base, {
        id: 'I4',
        mirrorOf: 'I3',
        placement: { x: 40000, y: 0, scale: 1 },
      }),
    );
    expect(issuesOf(p)).toEqual([['mirror-of-mirror', 'image', 'I4']]);
    const result = repair(p);
    expect(result.unrepaired).toEqual([]);
    expect(image(result.project, 'I4').mirrorOf).toBe('I1');
  });

  it('mirror-of-mirror in a cycle: the keys are dropped', () => {
    const base = mirrored({ mirrorOf: 'I4' });
    const p = withContainers(
      base,
      mirrorOfI1(base, {
        id: 'I4',
        mirrorOf: 'I3',
        placement: { x: 40000, y: 0, scale: 1 },
      }),
    );
    const result = repair(p);
    expect(result.unrepaired).toEqual([]);
    for (const id of ['I3', 'I4']) {
      expect(image(result.project, id).mirrorOf).toBeUndefined();
      expect(image(result.project, id).background).toBe('#FFFFFF');
    }
  });

  it('mirror-content: file and background become null', () => {
    const p = mirrored({ file: 'images/lateral.jpg', background: '#000000' });
    expect(issuesOf(p)).toEqual([['mirror-content', 'image', 'I3']]);
    const result = repair(p);
    expect(result.unrepaired).toEqual([]);
    expect(image(result.project, 'I3').file).toBeNull();
    expect(image(result.project, 'I3').background).toBeNull();
    expect(image(result.project, 'I3').mirrorOf).toBe('I1');
  });

  it.each<[string, Partial<ProjectContainer>]>([
    ['width', { width: 100 }],
    ['height', { height: 100 }],
    ['density', { density: 2 }],
    ['direction', { direction: 'rtl' }],
    ['drawingMode', { drawingMode: { theme: 'dark' } }],
    ['classes', { classes: { size: 'compact' } }],
  ])('mirror-settings: a different %s is copied from the original', (key, patch) => {
    const p = mirrored(patch);
    expect(issuesOf(p)).toEqual([['mirror-settings', 'image', 'I3']]);
    const result = repair(p);
    expect(result.unrepaired).toEqual([]);
    const mirror = image(result.project, 'I3') as unknown as Raw;
    const original = image(result.project, 'I1') as unknown as Raw;
    expect(mirror[key]).toEqual(original[key]);
  });

  it('mirror-settings: a setting only the original has is copied', () => {
    const p = setOriginal(mirrored(), {
      density: 2,
      direction: 'rtl',
      drawingMode: { theme: 'dark' },
      classes: { size: 'compact' },
    });
    expect(issuesOf(p)).toEqual([['mirror-settings', 'image', 'I3']]);
    const mirror = image(repair(p).project, 'I3');
    expect(mirror.density).toBe(2);
    expect(mirror.direction).toBe('rtl');
    expect(mirror.drawingMode).toEqual({ theme: 'dark' });
    expect(mirror.classes).toEqual({ size: 'compact' });
  });

  it('mirror-settings: a mirror stored too small clips no marking of its own', () => {
    const base = mirrored({ width: 100, height: 100 });
    const own = { ...base.markings[0]!, id: 'MM', containerId: 'I3', parentId: null };
    const p = { ...base, markings: [...base.markings, own] };
    const result = repair(p);
    expect(result.unrepaired).toEqual([]);
    expect(result.project.markings.find((m) => m.id === 'MM')?.rect).toEqual(own.rect);
    expect(result.repaired.map((r) => r.code)).toEqual(['mirror-settings']);
  });

  it('mirror-variant: the group is dropped, and so is the group of one left', () => {
    const p = setOriginal(mirrored({ variantGroup: 'g' }), { variantGroup: 'g' });
    expect(issuesOf(p)).toEqual([['mirror-variant', 'image', 'I3']]);
    const result = repair(p);
    expect(result.unrepaired).toEqual([]);
    expect(image(result.project, 'I3').variantGroup).toBeUndefined();
    expect(image(result.project, 'I1').variantGroup).toBeUndefined();
  });

  it('a file of the repaired project reloads without repair', () => {
    const broken = mirrored({ width: 100, file: 'images/x.png' });
    const result = repair(broken);
    expect(deserialize(serialize(result.project)).ok).toBe(true);
  });
});
