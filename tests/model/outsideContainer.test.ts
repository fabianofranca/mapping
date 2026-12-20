// D1 (#5547, delivery #5491, workstream D #5498, decisions 5, 9 and 13): a materialized marking placed by a laid-out
// parent may lie outside its container, at its real layout position. The settle keeps it with its stored parent, the
// invariants and the repair leave it, resizing the container keeps it, and a stored project with the old pushed
// positions lists it as "Size differs from its materialization".
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  fitToMaterialization,
  layoutTrees,
  moveItems,
  nudgeItems,
  repairProject,
  replaceContainer,
  sizeDifferences,
  validateProject,
  type Project,
} from '../../src/model';
import { mayLieOutside } from '../../src/model/edgeRule';
import { addSized, libraryWith, rectOf } from '../support/materializedSizeLibrary';

type Json = Record<string, unknown>;

const KIDS = 20;
const KID_HEIGHT = 80;

/** A fixed 300 × 400 box whose only slot is a scrolling column with no gap and no padding (a scroll axis passes no limit, so the children keep their real positions: decision 21 of #5491). */
const column = (component: Json): Json => {
  const template = component.template as Json;
  const slot = (template.children as Json[])[0] as Json;
  return {
    ...component,
    sizing: { width: 300, height: 400 },
    template: {
      ...template,
      children: [
        { ...slot, layout: { type: 'column', gap: 0, padding: 0, scroll: true } },
      ],
    },
  };
};

const lib = libraryWith({ box: column }, { container: { width: 1000, height: 800 } });

/** The box `B` with `KIDS` fixed 100 × 80 children of it, all stored at the origin (the layout puts them right). */
const build = (): Project => {
  let p = addSized(lib, lib.base, 'B', 'box', { x: 0, y: 0, width: 300, height: 400 });
  for (let i = 0; i < KIDS; i++) {
    p = addSized(
      lib,
      p,
      `K${i}`,
      'sized',
      { x: 0, y: 0, width: 100, height: KID_HEIGHT },
      { parentId: 'B', values: { w: 100, h: KID_HEIGHT } },
    );
  }
  return p;
};
const laid = (): Project =>
  layoutTrees(build(), lib.catalog, approximateMeasurer).project;
const kid = (p: Project, i: number) => p.markings.find((m) => m.id === `K${i}`)!;
const outside = (p: Project) => p.markings.filter((m) => m.rect.y + m.rect.height > 800);

describe('a laid-out child lies outside its container (D1)', () => {
  it('lays the last children out below the container edge at their real positions', () => {
    const p = laid();
    for (let i = 0; i < KIDS; i++) expect(rectOf(p, `K${i}`).y).toBe(i * KID_HEIGHT);
    expect(rectOf(p, `K19`).y).toBe(1520);
    expect(outside(p).length).toBe(KIDS - 10);
  });

  it('keeps them in the container with their stored parent', () => {
    const p = laid();
    for (let i = 0; i < KIDS; i++) {
      expect(kid(p, i).containerId).toBe('I1');
      expect(kid(p, i).parentId).toBe('B');
    }
  });

  it('knows which markings may lie outside', () => {
    const p = laid();
    expect(mayLieOutside(p, kid(p, 19))).toBe(true);
    expect(
      mayLieOutside(
        p,
        p.markings.find((m) => m.id === 'B')!,
      ),
    ).toBe(false);
  });

  it('validates them, but still rejects an observation marking past the edge', () => {
    const p = laid();
    const codes = (q: Project) =>
      validateProject(q)
        .filter((i) => i.code === 'rect-out-of-image')
        .map((i) => i.id);
    expect(codes(p)).toEqual([]);
    const bare = {
      ...p,
      markings: [
        ...p.markings,
        {
          ...kid(p, 0),
          id: 'OBS',
          parentId: null,
          rect: { x: 0, y: 790, width: 50, height: 50 },
        },
      ],
      annotations: p.annotations,
    };
    expect(codes(bare)).toContain('OBS');
    expect(codes(bare)).not.toContain('K19');
  });

  it('repairs nothing of them', () => {
    const p = laid();
    const own = repairProject(p, validateProject(p));
    expect(own.repaired).toEqual([]);
    // Even an issue reported by an older validator does not clip or delete a laid-out child.
    const stale = ['K10', 'K19'].map((id) => ({
      code: 'rect-out-of-image' as const,
      entity: 'marking' as const,
      id,
    }));
    const out = repairProject(p, stale);
    expect(out.repaired.filter((r) => r.entity === 'marking')).toEqual([]);
    expect(out.project.markings.map((m) => m.rect)).toEqual(
      p.markings.map((m) => m.rect),
    );
  });

  it('resizes the container to 600 and keeps them', () => {
    const p = laid();
    const resized = replaceContainer(
      p,
      'I1',
      {
        file: 'images/screen.png',
        width: 1000,
        height: 600,
      },
      { confirmAspectChange: true },
    );
    expect(resized.markings.some((m) => m.id === 'K19')).toBe(true);
    expect(kid(resized, 19).parentId).toBe('B');
    expect(
      validateProject(resized).filter((i) => i.code === 'rect-out-of-image'),
    ).toEqual([]);
    expect(kid(resized, 19).rect.y).toBeGreaterThan(600);
  });

  it('lists the old pushed positions as size differs, and Fit puts them back outside', () => {
    const p = laid();
    const pushed = {
      ...p,
      markings: p.markings.map((m) =>
        m.id.startsWith('K')
          ? { ...m, rect: { ...m.rect, y: Math.min(m.rect.y, 800 - m.rect.height) } }
          : m,
      ),
    };
    const listed = sizeDifferences(pushed, lib.catalog, approximateMeasurer);
    expect(listed.has('K19')).toBe(true);
    expect(listed.has('K0')).toBe(false);
    const fitted = fitToMaterialization(pushed, lib.catalog, 'K19', approximateMeasurer);
    expect(rectOf(fitted.project, 'K19').y).toBe(1520);
  });

  it('moves and nudges the tree whose child lies outside', () => {
    const p = laid();
    const root = [{ kind: 'marking' as const, id: 'B' }];
    const nudged = nudgeItems(p, root, 1, 1);
    expect(rectOf(nudged, 'K19').y).toBe(1521);
    const moved = moveItems(p, root, 5, 5);
    expect(rectOf(moved, 'K19').x).toBe(5);
    expect(validateProject(nudged).filter((i) => i.code === 'rect-out-of-image')).toEqual(
      [],
    );
  });
});
