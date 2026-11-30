// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addContainer,
  approximateMeasurer,
  layoutTrees,
  loadSpecComponents,
  parseSpec,
  type Project,
  type Spec,
} from '../../src/model';
import { createFolderStorage } from '../../src/storage/folder';
import { openSession, type ProjectSession } from '../../src/store/session';
import { NOW, emptyProject } from '../model/fixtures';
import { MemoryDirectory } from '../storage/memoryFs';

// A library update lays out the instances with the new version's components in the same operation (review of
// stage #3136): the catalog of the new version loads after the commit, so the layout reads the package the
// action carried instead of the catalog of the old version, which no longer matches the specialization.

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const DIR = 'tests/fixtures/materialized-size';
const SPEC_ID = 'materialized-size';
const SPEC_NAME = `${SPEC_ID}.spec.json`;
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

/** The library at `version`, with the fixed height of `bar` set to `height`. */
function library(version: number, height: number) {
  const raw = { ...(JSON.parse(read(SPEC_NAME)) as object), version };
  const parsed = parseSpec(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const files = new Map<string, string>([[SPEC_NAME, JSON.stringify(raw)]]);
  for (const id of ['label', 'box', 'bar', 'sized']) {
    const component = JSON.parse(read(`components/${id}.json`)) as { sizing?: object };
    if (id === 'bar') component.sizing = { width: 'fill', height };
    files.set(`components/${id}.json`, JSON.stringify(component));
  }
  return { spec: parsed.spec, files };
}

function catalogOf(spec: Spec, files: ReadonlyMap<string, string>, version: number) {
  const loaded = loadSpecComponents(
    spec,
    `specs/${SPEC_ID}/${SPEC_NAME}`,
    version,
    (path) => files.get(path.slice(`specs/${SPEC_ID}/`.length)),
  );
  return new Map([[SPEC_ID, loaded]]);
}

describe('session: a library update lays out its instances', () => {
  let session: ProjectSession | null = null;
  afterEach(async () => {
    await session?.close();
    session = null;
  });

  it('with the new version, before its catalog finishes loading', async () => {
    const project: Project = addContainer(emptyProject(), {
      id: 'I1',
      file: 'images/screen.png',
      width: 1000,
      height: 800,
    });
    let n = 0;
    session = openSession({
      storage: createFolderStorage(new MemoryDirectory('p')),
      project,
      prepareImage: () => Promise.reject(new Error('no images')),
      now: () => NOW,
      newId: () => `id-${++n}`,
    });
    const v1 = library(1, 48);
    expect(session.actions.applySpecialization(v1.spec, v1.files).ok).toBe(true);
    await session.components.whenIdle();
    const created = session.actions.addComponent({
      containerId: 'I1',
      parentId: null,
      specId: SPEC_ID,
      typeId: 'bar',
    });
    expect(created.ok).toBe(true);
    const id = created.ok ? created.value.markingId : '';
    const before = session.store.project.peek()?.markings.find((m) => m.id === id)?.rect;

    const v2 = library(2, 72);
    expect(session.actions.updateSpecialization(v2.spec, undefined, v2.files).ok).toBe(
      true,
    );
    const after = session.store.project.peek() as Project;
    const wanted = layoutTrees(
      after,
      catalogOf(v2.spec, v2.files, 2),
      approximateMeasurer,
    ).project;
    const rect = after.markings.find((m) => m.id === id)?.rect;
    expect(before?.height).toBe(48);
    expect(rect?.height).toBe(72);
    expect(rect).toEqual(wanted.markings.find((m) => m.id === id)?.rect);
    await session.components.whenIdle();
  });
});
