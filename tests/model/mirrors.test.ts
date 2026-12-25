// Mirror containers (stage #5513 MI2, decisions 8, 10 and 14 to 18): the operations of the model.
import { describe, expect, it } from 'vitest';
import {
  addAnnotation,
  addContainer,
  canReplaceImage,
  containerBackgroundColor,
  containerDeletionImpact,
  createMarking,
  createMirror,
  deletePage,
  hasMirrors,
  itemsDeletionImpact,
  linkVariant,
  mirrorSource,
  mirrorsOf,
  moveRootsToPage,
  pageContent,
  pageDeletionBrokenRefs,
  removeContainer,
  removeItems,
  replaceContainer,
  setBackgroundContainer,
  setContainerClass,
  setContainerDensity,
  setContainerDirection,
  setContainerDrawingAxis,
  setContainerDrawingMode,
  setImageLocked,
  setMarkingLocked,
  suggestDensities,
  type Project,
  createArrow,
  createPage,
  computeChanges,
  patchProject,
} from '../../src/model';
import { copySnapshot } from '../../src/model/copySnapshot';
import { duplicateItems, pasteItems } from '../../src/model/pasteItems';
import { expectValid, image, marking, sampleProject } from './fixtures';

const ids = () => {
  let n = 0;
  return { newId: () => `new-${++n}` };
};
const FILES = new Map([
  ['images/lateral.jpg', 'images/lateral-2.jpg'],
  ['images/frente.jpg', 'images/frente-2.jpg'],
]);

/** `R`, a mirror of `I1`, with its own marking `D` (annotated) and an arrow from `D` to `M1`. */
function mirrored(): Project {
  let p = createMirror(sampleProject(), 'I1', { id: 'R' });
  p = createMarking(p, {
    id: 'D',
    containerId: 'R',
    rect: { x: 100, y: 100, width: 200, height: 100 },
  });
  p = addAnnotation(p, { id: 'AD', markingId: 'D', layerId: 'L1' });
  p = createArrow(p, { id: 'AR', from: 'D', to: 'M1' });
  return expectValid(p);
}

/** `B`, a container without a file, and its mirror `BM` with the marking `BD`. */
function background(): Project {
  let p: Project = {
    ...sampleProject(),
    containers: sampleProject().containers.map((c) =>
      c.id === 'I2' ? { ...c, file: null, background: '#112233' } : c,
    ),
  };
  const placement = { x: 50000, y: 0, scale: 1 };
  p = createMirror(p, 'I2', { id: 'BM', placement });
  p = createMarking(p, {
    id: 'BD',
    containerId: 'BM',
    rect: { x: 800, y: 800, width: 100, height: 100 },
  });
  return expectValid(p);
}

describe('createMirror and the lookups', () => {
  it('is born right of the original with its size, scale and settings', () => {
    let p = setContainerDensity(sampleProject(), 'I1', 2);
    p = setContainerDrawingMode(p, 'I1', { theme: 'dark' });
    p = setContainerDirection(p, 'I1', 'rtl');
    p = setContainerClass(p, 'I1', 'device', 'phone');
    p = expectValid(createMirror(p, 'I1', { id: 'R' }));
    const [original, mirror] = [image(p, 'I1'), image(p, 'R')];
    expect(mirror).toMatchObject({
      mirrorOf: 'I1',
      file: null,
      background: null,
      name: null,
      locked: false,
      pageId: original.pageId,
      width: 4000,
      height: 3000,
      density: 2,
      drawingMode: { theme: 'dark' },
      direction: 'rtl',
      classes: { device: 'phone' },
    });
    expect(mirror.placement.scale).toBe(original.placement.scale);
    expect(mirror.placement.x).toBeGreaterThan(
      original.placement.x + original.width * original.placement.scale,
    );
  });

  it('a mirror of a mirror mirrors the original', () => {
    const p = createMirror(mirrored(), 'R', { id: 'R2' });
    expect(image(expectValid(p), 'R2').mirrorOf).toBe('I1');
  });

  it('takes a page and a placement', () => {
    const paged = createPage(sampleProject(), { id: 'G2', name: 'Two' });
    const p = createMirror(paged, 'I1', { id: 'R', pageId: 'G2' });
    expect(image(expectValid(p), 'R').pageId).toBe('G2');
    const placement = { x: 90000, y: 0, scale: 0.1 };
    const q = createMirror(sampleProject(), 'I1', { id: 'R', placement });
    expect(image(q, 'R').placement).toEqual(placement);
    expect(() =>
      createMirror(sampleProject(), 'I1', {
        id: 'R',
        placement: image(sampleProject(), 'I1').placement,
      }),
    ).toThrow(expect.objectContaining({ code: 'image-overlap' }));
  });

  it('refuses an unknown original and a repeated id', () => {
    expect(() => createMirror(sampleProject(), 'nope', { id: 'R' })).toThrow(
      expect.objectContaining({ code: 'not-found' }),
    );
    expect(() => createMirror(sampleProject(), 'I1', { id: 'I2' })).toThrow(
      expect.objectContaining({ code: 'duplicate-id' }),
    );
  });

  it('mirrorsOf, mirrorSource and hasMirrors are memoized per containers array', () => {
    const p = mirrored();
    expect(hasMirrors(sampleProject())).toBe(false);
    expect(hasMirrors(p)).toBe(true);
    expect(mirrorsOf(p, 'I1').map((c) => c.id)).toEqual(['R']);
    expect(mirrorsOf(p, 'I2')).toEqual([]);
    expect(mirrorSource(p, 'R')?.id).toBe('I1');
    expect(mirrorSource(p, 'I1')).toBeNull();
    expect(mirrorSource(p, 'nope')).toBeNull();
    expect(mirrorsOf({ ...p }, 'I1')).toBe(mirrorsOf(p, 'I1'));
  });
});

describe('the follow (decision 10)', () => {
  const setters: readonly [string, (p: Project, id: string) => Project][] = [
    ['density', (p, id) => setContainerDensity(p, id, 3)],
    ['direction', (p, id) => setContainerDirection(p, id, 'rtl')],
    ['drawing mode', (p, id) => setContainerDrawingMode(p, id, { theme: 'dark' })],
    ['drawing axis', (p, id) => setContainerDrawingAxis(p, id, 'theme', 'dark')],
    ['class', (p, id) => setContainerClass(p, id, 'device', 'phone')],
  ];

  it.each(setters)('%s: the original carries its mirrors', (_name, set) => {
    const p = expectValid(set(mirrored(), 'I1'));
    expect(image(p, 'R')).not.toEqual(image(mirrored(), 'R'));
  });

  it.each(setters)('%s: a mirror refuses it', (_name, set) => {
    expect(() => set(mirrored(), 'R')).toThrow(
      expect.objectContaining({ code: 'mirror-follows-original' }),
    );
  });

  it('a mirror refuses a file and a background', () => {
    const file = { file: 'images/x.jpg', width: 4000, height: 3000 };
    for (const run of [
      () => replaceContainer(mirrored(), 'R', file),
      () => setBackgroundContainer(mirrored(), 'R', { background: '#000000' }),
    ]) {
      expect(run).toThrow(expect.objectContaining({ code: 'mirror-follows-original' }));
    }
  });

  it('a proposal that changes the original carries its mirrors', () => {
    const base = mirrored();
    const changed = base.containers.map((c) =>
      c.id === 'I1' ? { ...c, density: 2 } : c,
    );
    const after = { ...base, containers: changed };
    const applied = patchProject(base, computeChanges(base, after));
    expect(applied.problems).toEqual([]);
    expect(image(expectValid(applied.project), 'R').density).toBe(2);
  });

  it('a locked original still carries its mirrors', () => {
    const locked = setImageLocked(mirrored(), 'I1', true);
    expect(image(locked, 'R').locked).toBe(false);
    expect(image(setContainerDensity(locked, 'I1', 2), 'R').density).toBe(2);
  });

  it('a background original resizes its mirrors', () => {
    const p = expectValid(setBackgroundContainer(background(), 'I2', { width: 1100 }));
    expect(image(p, 'BM')).toMatchObject({ width: 1100, background: null });
  });

  it('a resize that would cover a neighbor of a mirror fails', () => {
    const beside = setBackgroundContainer(background(), 'I2', { width: 1000 });
    const near = createMirror(beside, 'I2', { id: 'BM2' });
    expect(() => setBackgroundContainer(near, 'I2', { width: 9000 })).toThrow(
      expect.objectContaining({ code: 'image-overlap' }),
    );
  });

  it("a resize that leaves a mirror's marking outside fails", () => {
    expect(() => setBackgroundContainer(background(), 'I2', { width: 500 })).toThrow(
      expect.objectContaining({ code: 'rect-out-of-image' }),
    );
  });

  it('a replaced file rescales the mirrors and their markings', () => {
    const file = { file: 'images/big.jpg', width: 8000, height: 6000 };
    const before = mirrored();
    const p = expectValid(replaceContainer(before, 'I1', file));
    expect(image(p, 'R')).toMatchObject({ width: 8000, height: 6000, file: null });
    expect(image(p, 'R').density).toBe(image(p, 'I1').density);
    expect(marking(p, 'D').rect).toEqual({ x: 200, y: 200, width: 400, height: 200 });
    expect(image(p, 'R').placement.scale).toBe(image(before, 'R').placement.scale / 2);
  });

  it('says beforehand that a locked mirror, or a locked marking in it, blocks a new size', () => {
    const bigger = { width: 8000, height: 6000 };
    const same = { width: 4000, height: 3000 };
    for (const p of [
      setImageLocked(mirrored(), 'R', true),
      setMarkingLocked(mirrored(), 'D', true),
    ]) {
      expect(canReplaceImage(p, 'I1', bigger)).toBe(false);
      expect(canReplaceImage(p, 'I1', same)).toBe(true);
    }
    expect(canReplaceImage(mirrored(), 'I1', bigger)).toBe(true);
  });

  it('a locked marking of a mirror blocks a rescaling replacement', () => {
    const locked = setMarkingLocked(mirrored(), 'D', true);
    const file = { file: 'images/big.jpg', width: 8000, height: 6000 };
    expect(() => replaceContainer(locked, 'I1', file)).toThrow(
      expect.objectContaining({ code: 'locked' }),
    );
  });
});

describe('deletion (decisions 6, 14 and 18)', () => {
  it('removeContainer of an original removes its mirrors and all of theirs', () => {
    const p = expectValid(removeContainer(mirrored(), 'I1'));
    expect(p.containers.map((c) => c.id)).toEqual(['I2']);
    expect(p.markings.map((m) => m.id)).toEqual(['M4']);
    expect(p.arrows).toEqual([]);
    expect(p.annotations.map((a) => a.id)).toEqual(['A4']);
  });

  it('a locked mirror goes with its original', () => {
    const p = removeContainer(setImageLocked(mirrored(), 'R', true), 'I1');
    expect(p.containers.map((c) => c.id)).toEqual(['I2']);
  });

  it('containerDeletionImpact counts mirrors and mirrorMarkings', () => {
    expect(containerDeletionImpact(mirrored(), 'I1')).toMatchObject({
      markings: 3,
      mirrors: 1,
      mirrorMarkings: 1,
      arrows: 1,
      annotations: 4,
    });
    expect(containerDeletionImpact(mirrored(), 'R')).toMatchObject({
      markings: 1,
      mirrors: 0,
      mirrorMarkings: 0,
    });
  });

  it('removing a mirror keeps the original', () => {
    const p = expectValid(removeContainer(mirrored(), 'R'));
    expect(p.containers.map((c) => c.id)).toEqual(['I1', 'I2']);
    expect(p.markings).toHaveLength(4);
  });

  it('removeItems takes the mirrors too, and counts them', () => {
    const items = [{ kind: 'image' as const, id: 'I1' }];
    expect(itemsDeletionImpact(mirrored(), items)).toMatchObject({
      containers: 1,
      markings: 3,
      mirrors: 1,
      mirrorMarkings: 1,
      annotations: 4,
    });
    const p = expectValid(removeItems(mirrored(), items));
    expect(p.containers.map((c) => c.id)).toEqual(['I2']);
    expect(p.markings.map((m) => m.id)).toEqual(['M4']);
  });

  it('a selected locked mirror goes with its selected original', () => {
    const locked = setImageLocked(mirrored(), 'R', true);
    const items = ['I1', 'R'].map((id) => ({ kind: 'image' as const, id }));
    expect(removeItems(locked, items).containers.map((c) => c.id)).toEqual(['I2']);
  });
});

describe('pages (decision 14)', () => {
  const paged = () => {
    // An arrow cannot cross pages: the one to the original goes first.
    const loose = { ...mirrored(), arrows: [] };
    const p = createPage(loose, { id: 'G2', name: 'Two' });
    return expectValid(moveRootsToPage(p, ['R'], 'G2'));
  };

  it('moving to another page keeps the link', () => {
    expect(image(paged(), 'R')).toMatchObject({ pageId: 'G2', mirrorOf: 'I1' });
  });

  it('deleting a page with its content removes the mirrors on other pages', () => {
    const before = paged();
    const first = before.pages[0]!.id;
    expect(pageContent(before, first)).toMatchObject({
      mirrors: 1,
      mirrorMarkings: 1,
    });
    const p = expectValid(deletePage(before, first, { discard: true }));
    expect(p.containers).toEqual([]);
    expect(p.markings).toEqual([]);
    expect(p.arrows).toEqual([]);
    expect(p.annotations).toEqual([]);
  });

  it('pageDeletionBrokenRefs counts the references to what the mirrors lose', () => {
    const before = paged();
    const q = addContainer(before, {
      id: 'K',
      file: 'images/k.jpg',
      width: 100,
      height: 100,
      pageId: 'G2',
    });
    const first = q.pages[0]!.id;
    expect(pageDeletionBrokenRefs(q, first, { discard: true })).toBe(0);
    expect(pageDeletionBrokenRefs(q, first, { moveTo: 'G2' })).toBe(0);
  });

  it('moving the content keeps every link', () => {
    const before = paged();
    const p = deletePage(before, before.pages[0]!.id, { moveTo: 'G2' });
    expect(image(expectValid(p), 'R').mirrorOf).toBe('I1');
  });
});

describe('copies (decision 15)', () => {
  it('a duplicate of a mirror is a mirror of the same original', () => {
    const { project, roots } = duplicateItems(
      mirrored(),
      [{ kind: 'i', id: 'R' }],
      ids(),
      FILES,
    );
    const copy = image(expectValid(project), roots[0]!.id);
    expect(copy).toMatchObject({ mirrorOf: 'I1', file: null, background: null });
    expect(project.markings.filter((m) => m.containerId === copy.id)).toHaveLength(1);
  });

  it('a duplicate of an original is an independent container', () => {
    const { project, roots } = duplicateItems(
      mirrored(),
      [{ kind: 'i', id: 'I1' }],
      ids(),
      FILES,
    );
    expectValid(project);
    expect(image(project, roots[0]!.id).mirrorOf).toBeUndefined();
    expect(mirrorsOf(project, roots[0]!.id)).toEqual([]);
    expect(project.containers).toHaveLength(4);
  });

  const pasteMirror = (from: Project, into: Project) => {
    const snapshot = copySnapshot(from, [{ kind: 'i', id: 'R' }]);
    const target = {
      kind: 'canvas' as const,
      pageId: into.pages[0]!.id,
      point: { x: 0, y: 0 },
    };
    const result = pasteItems(into, snapshot, target, ids(), FILES);
    return { project: expectValid(result.project), id: result.roots[0]!.id };
  };

  it('a paste without the original gives a plain container', () => {
    const from = mirrored();
    const { project, id } = pasteMirror(from, removeContainer(from, 'I1'));
    const copy = image(project, id);
    expect(copy).toMatchObject({ file: null, background: '#FFFFFF' });
    expect('mirrorOf' in copy).toBe(false);
    expect(project.markings.filter((m) => m.containerId === id)).toHaveLength(1);
  });

  it('a paste after the original changed follows the original', () => {
    const from = mirrored();
    let into = setContainerDensity(from, 'I1', 2);
    into = replaceContainer(into, 'I1', {
      file: 'images/big.jpg',
      width: 8000,
      height: 6000,
    });
    const { project, id } = pasteMirror(from, into);
    expect(image(project, id)).toMatchObject({ mirrorOf: 'I1', width: 8000 });
    expect(project.markings.find((m) => m.containerId === id)!.rect).toEqual({
      x: 200,
      y: 200,
      width: 400,
      height: 200,
    });
  });

  it('a paste of the original with its mirror, without them in the target, links the copies', () => {
    const from = mirrored();
    const snapshot = copySnapshot(from, [
      { kind: 'i', id: 'I1' },
      { kind: 'i', id: 'R' },
    ]);
    const into = removeContainer(from, 'I1');
    const target = {
      kind: 'canvas' as const,
      pageId: into.pages[0]!.id,
      point: { x: 0, y: 0 },
    };
    const { project, roots } = pasteItems(into, snapshot, target, ids(), FILES);
    expect(image(expectValid(project), roots[1]!.id).mirrorOf).toBe(roots[0]!.id);
  });
});

describe('review fixes: a resized original', () => {
  const wide = { file: 'images/wide.jpg', width: 4000, height: 6000 };
  const reshaped = (p: Project) =>
    replaceContainer(p, 'I1', wide, { confirmAspectChange: true });
  const flags = (p: Project) => [marking(p, 'D').rect, marking(p, 'D').needsReview];

  it('a proposal that changes the aspect flags the markings of the mirrors', () => {
    const base = mirrored();
    const after = reshaped(base);
    const applied = patchProject(base, computeChanges(base, after));
    expect(applied.problems).toEqual([]);
    expect(flags(applied.project)).toEqual(flags(after));
  });

  it('a proposal rescales the markings of a mirror created after it', () => {
    const changes = computeChanges(sampleProject(), reshaped(sampleProject()));
    const applied = patchProject(mirrored(), changes);
    expect(applied.problems).toEqual([]);
    expect(flags(expectValid(applied.project))).toEqual(flags(reshaped(mirrored())));
  });

  const paste = (
    into: Project,
    snapshot: ReturnType<typeof copySnapshot>,
    point: { x: number; y: number },
  ) =>
    pasteItems(
      into,
      snapshot,
      { kind: 'canvas', pageId: into.pages[0]!.id, point },
      ids(),
      FILES,
    );

  it('a pasted mirror clears the containers with the size it follows', () => {
    const snapshot = copySnapshot(mirrored(), [{ kind: 'i', id: 'R' }]);
    const into = reshaped(mirrored());
    const point = { x: 100000, y: 100000 };
    const first = paste(into, snapshot, point);
    const { placement } = image(first.project, first.roots[0]!.id);
    const before = image(mirrored(), 'R');
    const below = addContainer(into, {
      id: 'N',
      file: 'images/n.jpg',
      width: 100,
      height: 100,
    });
    const y = placement.y + before.height * before.placement.scale + 10;
    const crowded = {
      ...below,
      containers: below.containers.map((c) =>
        c.id === 'N' ? { ...c, placement: { x: placement.x, y, scale: 1 } } : c,
      ),
    };
    expectValid(expectValid(crowded) && paste(crowded, snapshot, point).project);
  });

  it('a marking pasted into a resized mirror copy is scaled once', () => {
    const base = mirrored();
    const host = image(base, 'I2');
    let from = createPage(base, { id: 'G2', name: 'Two' });
    from = createMirror(from, 'I1', {
      id: 'R2',
      pageId: 'G2',
      placement: { ...host.placement },
    });
    from = createMarking(from, {
      id: 'X',
      containerId: 'I2',
      rect: { x: 100, y: 100, width: 200, height: 100 },
    });
    const snapshot = copySnapshot(from, [
      { kind: 'i', id: 'R2' },
      { kind: 'm', id: 'X' },
    ]);
    const bigger = { file: 'images/big.jpg', width: 8000, height: 6000 };
    const run = (into: Project) => {
      const result = paste(into, snapshot, { x: 100000, y: 100000 });
      const [mirror, x] = result.roots.map((r) => r.id);
      const landed = marking(result.project, x!);
      expect(landed.containerId).toBe(mirror);
      const { placement } = image(result.project, mirror!);
      return { rect: landed.rect, scale: placement.scale };
    };
    const same = run(from);
    const resized = run(replaceContainer(from, 'I1', bigger));
    expect(resized.scale).toBeCloseTo(same.scale / 2);
    expect(resized.rect.width).toBe(same.rect.width * 2);
    expect(resized.rect.height).toBe(same.rect.height * 2);
  });
});

describe('variants, lock, background and suggestions', () => {
  it('a mirror never joins a variant group (decision 16)', () => {
    for (const [a, b] of [
      ['R', 'I2'],
      ['I2', 'R'],
    ] as const) {
      expect(() => linkVariant(mirrored(), a, b)).toThrow(
        expect.objectContaining({ code: 'mirror-variant' }),
      );
    }
    expect(image(linkVariant(mirrored(), 'I1', 'I2'), 'I1').variantGroup).toBeDefined();
  });

  it("the background color of a mirror is the original's", () => {
    expect(containerBackgroundColor(background(), 'BM')).toBe('#112233');
    expect(containerBackgroundColor(mirrored(), 'R')).toBeNull();
  });

  it('no density is suggested for a mirror', () => {
    const p = mirrored();
    const specializations = [
      {
        id: 'S',
        spec: { containers: [{ id: 'c', name: 'c', width: 2000, height: 1500 }] },
      },
    ] as unknown as Project['specializations'];
    const found = suggestDensities({ containers: p.containers, specializations });
    expect([...found.keys()]).toEqual(['I1']);
  });
});
