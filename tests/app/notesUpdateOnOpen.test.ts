import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addContainer,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  deserialize,
  parseSpecText,
  serialize,
  serializeSpec,
  setContainerDensity,
  setFieldValue,
  type Project,
} from '../../src/model';
import type { DirectoryHandleLike } from '../../src/storage/folder';
import { clearReportedErrors } from '../../src/utils/report';
import { emptyProject } from '../model/fixtures';
import { MemoryDirectory } from '../storage/memoryFs';

// Stage #3136, MZ5 (decisions 21 and 28): a writable project whose notes copy is the old `notas`
// library opens with `notes` 10: the size of each Frame, Bracket, Line, Note and fixed Text goes into
// its new fields, nothing is laid out, and the first save writes `specs/notes/` and removes `specs/notas/`.
// The old data keeps the Portuguese ids (tests/model/fixtures/notas-v7.spec.json is frozen).

const pickDirectory = vi.fn<() => Promise<DirectoryHandleLike | null>>();

vi.mock('../../src/storage/folder', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/storage/folder')>();
  return { ...actual, pickDirectory: () => pickDirectory() };
});

type Controller = typeof import('../../src/app/controller');

let app: Controller;

beforeEach(async () => {
  clearReportedErrors();
  pickDirectory.mockReset();
  vi.resetModules();
  app = await import('../../src/app/controller');
  await app.initApp();
});

afterEach(async () => {
  await app.closeProject().catch(() => undefined);
  clearReportedErrors();
});

const v7Text = readFileSync(
  join(__dirname, '..', 'model', 'fixtures', 'notas-v7.spec.json'),
  'utf8',
);

/** A project with the frozen `notas` 7 copy, markings of each kind and a density-2 container. */
function oldProject(): Project {
  const parsed = parseSpecText(v7Text);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  let p = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => 'LN',
    packageSpecName: 'notas.spec.json',
  });
  p = addContainer(p, { id: 'I1', file: 'images/a.png', width: 1000, height: 1000 });
  p = setContainerDensity(p, 'I1', 2);
  const add = (
    id: string,
    typeId: string,
    containerId: string | null,
    w: number,
    h: number,
  ) => {
    p = createMarking(p, {
      id,
      containerId,
      rect: { x: 20, y: 20, width: w, height: h },
      ...(typeId === 'nota' ? { floating: true } : {}),
    });
    p = addTypedAnnotation(p, {
      id: `A-${id}`,
      markingId: id,
      layerId: 'LN',
      type: { specId: 'notas', typeId },
    });
  };
  add('NOTE', 'nota', null, 240, 120);
  add('FRAME', 'moldura', 'I1', 200, 100);
  add('BRACKET', 'colchete', 'I1', 40, 160);
  add('LINE', 'linha', 'I1', 300, 10);
  add('TEXT', 'texto', 'I1', 180, 40);
  p = setFieldValue(p, 'A-NOTE', 'titulo', 'Kept title');
  p = setFieldValue(p, 'A-TEXT', 'texto', 'Kept text');
  p = setFieldValue(p, 'A-TEXT', 'largura', 'fixa');
  return p;
}

function folderOf(p: Project): MemoryDirectory {
  const root = new MemoryDirectory('folder');
  root.put('mapping.json', serialize(p));
  const entry = p.specializations[0]!;
  root.put(entry.file, serializeSpec(entry.spec!));
  root.put('specs/notas/docs/nota.md', 'old doc');
  return root;
}

async function opened() {
  const current = app.openProject.value;
  if (!current) throw new Error('no project open');
  const project = current.session.store.project.value;
  if (!project) throw new Error('project closed');
  return { session: current.session, project };
}

const valuesOf = (p: Project, id: string) =>
  p.annotations.find((a) => a.id === id)?.values ?? {};
const rectOf = (p: Project, id: string) => p.markings.find((m) => m.id === id)?.rect;

describe('update on open', () => {
  it('a writable project with notas 7 opens with notes 12, sizes in the fields, nothing moved', async () => {
    const before = oldProject();
    const root = folderOf(before);
    pickDirectory.mockResolvedValue(root);
    expect((await app.openFolder()).ok).toBe(true);
    const { session, project } = await opened();

    const entry = project.specializations.find((s) => s.id === 'notes');
    expect(entry?.version).toBe(12);
    expect(project.specializations.some((s) => s.id === 'notas')).toBe(false);
    expect(project.layers.map((l) => l.spec?.specId)).toContain('notes');
    expect(project.layers.map((l) => l.spec?.specId)).not.toContain('notas');
    // The size of each marking, in component units (density 2 on I1), in the new fields.
    expect(valuesOf(project, 'A-NOTE')).toMatchObject({
      title: 'Kept title',
      width: 240,
      height: 120,
    });
    expect(valuesOf(project, 'A-FRAME')).toMatchObject({ width: 100, height: 50 });
    expect(valuesOf(project, 'A-BRACKET')).toMatchObject({ width: 20, height: 80 });
    expect(valuesOf(project, 'A-LINE')).toMatchObject({ width: 150, height: 5 });
    expect(valuesOf(project, 'A-TEXT')).toMatchObject({
      text: 'Kept text',
      width: 'fixed',
      fixedWidth: 90,
    });
    // Nothing is laid out: no rectangle moved, and no undo entry exists.
    for (const m of before.markings) expect(rectOf(project, m.id)).toEqual(m.rect);
    expect(session.store.canUndo.value).toBe(false);

    // The first save writes specs/notes/ and removes specs/notas/ together.
    session.actions.renameProject('Renamed');
    expect((await session.flush()).ok).toBe(true);
    expect(await root.read('specs/notes/notes.spec.json')).not.toBeNull();
    expect(await root.read('specs/notes/components/note.json')).not.toBeNull();
    expect(root.dirs.get('specs')?.dirs.has('notas')).toBe(false);
    const saved = deserialize((await root.read('mapping.json')) ?? '');
    if (!saved.ok) throw new Error('invalid mapping');
    expect(saved.project.specializations.map((s) => [s.id, s.version, s.file])).toEqual([
      ['notes', 12, 'specs/notes/notes.spec.json'],
    ]);
  });

  it('a read-only project (a newer schema) is not updated', async () => {
    const root = folderOf(oldProject());
    const data = JSON.parse(serialize(oldProject())) as Record<string, unknown>;
    root.put('mapping.json', JSON.stringify({ ...data, schemaVersion: 9999 }));
    pickDirectory.mockResolvedValue(root);
    const result = await app.openFolder();
    if (!result.ok) throw new Error('open failed');
    const { project } = await opened();
    expect(project.specializations.map((s) => [s.id, s.version])).toEqual([['notas', 7]]);
  });
});
