// @vitest-environment node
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
import {
  CHILD_SPEC_ID,
  CHILD_SPEC_NAME,
  childMarkingsFiles,
  childMarkingsSpec,
} from '../support/childMarkingsLibrary';
import { MemoryDirectory } from '../storage/memoryFs';

// An update with `rows-to-children` through the session (delivery #5493, A1): the new child markings are laid out in
// the same operation, and the whole update is one undo entry.

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function library(version: 1 | 2): { spec: Spec; files: Map<string, string> } {
  const parsed = parseSpec(childMarkingsSpec(version));
  if (!parsed.ok) throw new Error(parsed.issues.map((i) => i.message).join('\n'));
  return { spec: parsed.spec, files: childMarkingsFiles(version) };
}

describe('session: an update that creates child markings', () => {
  let session: ProjectSession | null = null;
  afterEach(async () => {
    await session?.close();
    session = null;
  });

  it('lays the new children out and is one undo entry', async () => {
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
    const v1 = library(1);
    expect(session.actions.applySpecialization(v1.spec, v1.files).ok).toBe(true);
    await session.components.whenIdle();
    const created = session.actions.addComponent({
      containerId: 'I1',
      parentId: null,
      specId: CHILD_SPEC_ID,
      typeId: 'row',
    });
    expect(created.ok).toBe(true);
    const parentId = created.ok ? created.value.markingId : '';
    const annotation = session.store.project
      .peek()
      ?.annotations.find((a) => a.markingId === parentId);
    for (const text of ['One', 'Two']) {
      const row = session.actions.addTableRow(annotation?.id ?? '', 'items');
      expect(row.ok).toBe(true);
      const rowId = row.ok ? (row.value as unknown as string) : '';
      expect(
        session.actions.setTableCell(annotation?.id ?? '', 'items', rowId, 'text', text)
          .ok,
      ).toBe(true);
    }
    const before = session.store.project.peek() as Project;

    const v2 = library(2);
    expect(session.actions.updateSpecialization(v2.spec, undefined, v2.files).ok).toBe(
      true,
    );
    const after = session.store.project.peek() as Project;
    const made = after.markings.filter((m) => m.parentId === parentId);
    expect(made).toHaveLength(2);
    expect(made.every((m) => m.slot === 'content')).toBe(true);
    // Laid out: the children sit inside the parent and are what the whole-library layout gives.
    const loaded = loadSpecComponents(
      v2.spec,
      `specs/${CHILD_SPEC_ID}/${CHILD_SPEC_NAME}`,
      2,
      (path) => v2.files.get(path.slice(`specs/${CHILD_SPEC_ID}/`.length)),
    );
    const wanted = layoutTrees(
      after,
      new Map([[CHILD_SPEC_ID, loaded]]),
      approximateMeasurer,
    ).project;
    for (const m of made) {
      expect(m.rect).toEqual(wanted.markings.find((o) => o.id === m.id)?.rect);
      expect(m.rect.width).toBeGreaterThan(1);
    }
    session.store.undo();
    expect(session.store.project.peek()?.markings).toEqual(before.markings);
    await session.components.whenIdle();
  });
});
