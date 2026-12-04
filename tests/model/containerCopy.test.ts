// The copy of a container (stage #3249 CP3, decision 10), pasted on the canvas of the open page. Fixture: `world()`
// (`tests/support/pasteWorld.ts`): `I1` 1000 × 800 at the origin holding `A` (holding `a1`), `B` and `S`; `I2` and `I3`.
import { describe, expect, it } from 'vitest';
import { ModelError, addBackgroundContainer, type Project } from '../../src/model';
import { copiedContainer } from '../../src/model/containerCopy';
import { copySnapshot } from '../../src/model/copySnapshot';
import { pasteItems, type PasteTarget } from '../../src/model/pasteItems';
import {
  getMarking,
  ids,
  patchMarking,
  withAnnotation,
  world,
} from '../support/pasteWorld';

const FILES = new Map([
  ['images/one.png', 'images/one-2.png'],
  ['images/two.png', 'images/two-2.png'],
]);
const CANVAS = (x: number, y: number): PasteTarget => ({
  kind: 'canvas',
  pageId: 'PG1',
  point: { x, y },
});

function patchContainer(p: Project, id: string, patch: object): Project {
  return {
    ...p,
    containers: p.containers.map((c) => (c.id === id ? { ...c, ...patch } : c)),
  };
}

function copyOfI1(p: Project, target: PasteTarget = CANVAS(0, 5000)) {
  const snapshot = copySnapshot(p, [{ kind: 'i', id: 'I1' }]);
  return pasteItems(p, snapshot, target, ids(), FILES);
}

describe('pasting a copied container', () => {
  it('keeps and drops the fields decision 10 lists', () => {
    let p = world();
    p = patchContainer(p, 'I1', {
      name: 'Login',
      markingColor: '#FF0000',
      locked: true,
      background: '#00FF00',
      drawingMode: { theme: 'dark' },
      density: 2,
      direction: 'rtl',
      classes: { size: 'compact' },
      variantGroup: 'login-group',
      source: { system: 'figma', id: 'node-1', url: null },
    });
    const { project, roots } = copyOfI1(p);
    const root = roots[0];
    expect(root?.kind).toBe('i');
    const copy = project.containers.find((c) => c.id === root?.id);
    expect(copy).toMatchObject({
      name: 'Login',
      width: 1000,
      height: 800,
      markingColor: '#FF0000',
      locked: true,
      background: '#00FF00',
      drawingMode: { theme: 'dark' },
      density: 2,
      direction: 'rtl',
      classes: { size: 'compact' },
      source: null,
      pageId: 'PG1',
    });
    expect(copy?.placement.scale).toBe(1);
    expect(copy).not.toHaveProperty('variantGroup');
    expect(copy?.id).not.toBe('I1');
    // The original is untouched.
    expect(project.containers.find((c) => c.id === 'I1')).toEqual(
      p.containers.find((c) => c.id === 'I1'),
    );
  });

  it('takes the new file name from the map, and fails when the map lacks the file', () => {
    const p = world();
    const { project, roots } = copyOfI1(p);
    expect(project.containers.find((c) => c.id === roots[0]?.id)?.file).toBe(
      'images/one-2.png',
    );
    const snapshot = copySnapshot(p, [{ kind: 'i', id: 'I1' }]);
    expect(() => pasteItems(p, snapshot, CANVAS(0, 5000), ids(), new Map())).toThrow(
      ModelError,
    );
  });

  it('copies a container without a file and reads no file for it', () => {
    let p = world();
    p = addBackgroundContainer(p, {
      id: 'BG',
      width: 300,
      height: 200,
      background: '#112233',
      name: 'Plain',
    });
    const snapshot = copySnapshot(p, [{ kind: 'i', id: 'BG' }]);
    const { project, roots } = pasteItems(p, snapshot, CANVAS(0, 5000), ids(), new Map());
    const copy = project.containers.find((c) => c.id === roots[0]?.id);
    expect(copy).toMatchObject({ file: null, background: '#112233', name: 'Plain' });
  });

  it('copies the markings, annotations, entries and rows with new ids', () => {
    const p = withAnnotation(world());
    const { project, roots } = copyOfI1(p);
    const id = roots[0]?.id as string;
    const copied = project.markings.filter((m) => m.containerId === id);
    expect(copied).toHaveLength(4); // A, a1, B, S
    const ownIds = new Set(p.markings.map((m) => m.id));
    expect(copied.every((m) => !ownIds.has(m.id))).toBe(true);
    const a = copied.find((m) => m.rect.x === 100 && m.rect.width === 200);
    const a1 = copied.find((m) => m.rect.x === 150);
    expect(a1?.parentId).toBe(a?.id); // the subtree keeps its internal parents
    const annotation = project.annotations.find((x) => x.markingId === a?.id);
    expect(annotation?.entries.map((e) => e.key)).toEqual(['k1', 'k2']);
    expect(annotation?.entries.map((e) => e.id)).not.toContain('E1');
    expect(annotation?.id).not.toBe('AN1');
    expect(project.markings).toHaveLength(p.markings.length + 4);
  });

  it('keeps an anchor only when it points inside the copy', () => {
    let p = world();
    p = patchMarking(p, 'B', { anchor: { to: 'A' } });
    p = patchMarking(p, 'S', { anchor: { to: 'C' } }); // C lives in I2: outside the copy
    const { project, roots } = copyOfI1(p);
    const id = roots[0]?.id as string;
    const copied = project.markings.filter((m) => m.containerId === id);
    const b = copied.find((m) => m.rect.x === 600);
    const s = copied.find((m) => m.rect.x === 700);
    const a = copied.find((m) => m.rect.x === 100);
    expect(b?.anchor?.to).toBe(a?.id);
    expect(s?.anchor).toBeUndefined();
    expect(getMarking(project, 'B').anchor?.to).toBe('A');
  });

  it('copiedContainer shifts the placement and keeps the scale', () => {
    const p = world();
    const i2 = p.containers.find((c) => c.id === 'I2') as Project['containers'][number];
    const copy = copiedContainer(i2, {
      id: 'N',
      pageId: 'PG1',
      files: FILES,
      dx: 100,
      dy: -20,
    });
    expect(copy.placement).toEqual({ x: 1300, y: -20, scale: 2 });
    expect(copy.file).toBe('images/two-2.png');
    expect(copy.parentId).toBeNull();
  });

  it('lands the copy in the place of the open page, off every screen', () => {
    const p = world();
    const { project, roots } = copyOfI1(p, CANVAS(500, 400)); // over I1 itself
    const copy = project.containers.find((c) => c.id === roots[0]?.id);
    const rect = {
      x: copy?.placement.x ?? 0,
      y: copy?.placement.y ?? 0,
      width: 1000,
      height: 800,
    };
    for (const other of p.containers) {
      const o = {
        x: other.placement.x,
        y: other.placement.y,
        width: other.width * other.placement.scale,
        height: other.height * other.placement.scale,
      };
      const apart =
        rect.x >= o.x + o.width ||
        o.x >= rect.x + rect.width ||
        rect.y >= o.y + o.height ||
        o.y >= rect.y + rect.height;
      expect(apart).toBe(true);
    }
  });
});
