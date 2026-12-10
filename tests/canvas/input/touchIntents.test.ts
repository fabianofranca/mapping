import { describe, expect, it } from 'vitest';
import {
  hitChain,
  intentAt,
  type IntentContext,
} from '../../../src/canvas/input/intents';
import {
  createMarking,
  setMarkingLocked,
  setArrowStyle,
  type Project,
} from '../../../src/model';
import type { SelectionItem } from '../../../src/store/ui';
import { visibleArrowShapes } from '../../../src/canvas/arrowGeometry';
import { arrowProject } from '../../model/arrowFixtures';
import { canvasProject } from '../harness';

const project = canvasProject();
const NONE = new Map();

const ctx = (overrides: Partial<IntentContext> = {}): IntentContext => ({
  project,
  readOnly: false,
  mode: 'navigate',
  selection: null,
  items: overrides.selection ? [overrides.selection] : [],
  zoom: 1,
  spaceDown: false,
  touch: true,
  ...overrides,
});

describe('intentAt with a finger (decisions 8, 10 and 11 of #4733)', () => {
  it('a point inside the selected marking moves it, also over an unselected child', () => {
    const c = ctx({ selection: { kind: 'marking', id: 'M1' } });
    // M2 (200..300) is a child of M1 and sits under this point.
    expect(intentAt(c, { x: 250, y: 250 })).toEqual({
      kind: 'move-marking',
      markingId: 'M1',
    });
    // The mouse grabs the topmost item (M2) instead.
    expect(intentAt({ ...c, touch: false }, { x: 250, y: 250 })).toEqual({
      kind: 'move-marking',
      markingId: 'M2',
    });
  });

  it('a point inside the selected container moves it, its title included', () => {
    const titles = new Map([['I1', { x: 0, y: -30, width: 120, height: 30 }]]);
    const c = ctx({ selection: { kind: 'image', id: 'I1' }, titles });
    expect(intentAt(c, { x: 400, y: 400 })).toEqual({
      kind: 'move-image',
      containerId: 'I1',
    });
    expect(intentAt(c, { x: 60, y: -15 })).toEqual({
      kind: 'move-image',
      containerId: 'I1',
    });
  });

  it('with two or more selected, a point inside any of them moves the set', () => {
    const items: SelectionItem[] = [
      { kind: 'marking', id: 'M1' },
      { kind: 'marking', id: 'M3' },
    ];
    const c = ctx({ selection: items[1] ?? null, items });
    expect(intentAt(c, { x: 400, y: 400 }).kind).toBe('move-items');
    expect(intentAt(c, { x: 1250, y: 100 }).kind).toBe('move-items');
  });

  it('a point on an unselected item or on empty space pans', () => {
    const c = ctx({ selection: { kind: 'marking', id: 'M1' } });
    expect(intentAt(c, { x: 900, y: 700 })).toEqual({ kind: 'pan' });
    expect(intentAt(c, { x: 5000, y: 5000 })).toEqual({ kind: 'pan' });
    expect(intentAt(ctx(), { x: 400, y: 400 })).toEqual({ kind: 'pan' });
  });

  it('a selected locked item pans, where the mouse is `locked`', () => {
    const locked = setMarkingLocked(project, 'M1', true);
    const c = ctx({ project: locked, selection: { kind: 'marking', id: 'M1' } });
    expect(intentAt(c, { x: 400, y: 400 })).toEqual({ kind: 'pan' });
    expect(intentAt({ ...c, touch: false }, { x: 400, y: 400 })).toEqual({
      kind: 'locked',
    });
  });

  it("a small marking's corner is reached from 14 px away with a finger, not with the mouse", () => {
    const p: Project = createMarking(project, {
      id: 'S1',
      containerId: 'I1',
      rect: { x: 800, y: 100, width: 30, height: 30 },
    });
    const c = ctx({ project: p, selection: { kind: 'marking', id: 'S1' } });
    const at = { x: 786, y: 86 }; // 14 px from the nw corner on each axis
    expect(intentAt(c, at)).toEqual({
      kind: 'resize-marking',
      markingId: 'S1',
      handle: 'nw',
    });
    expect(intentAt({ ...c, touch: false }, at)).toEqual({ kind: 'pan' });
  });
});

describe('arrows and the link handle with a finger', () => {
  const base = (): Project => setArrowStyle(arrowProject(), 'r1', 'straight');
  const arrowCtx = (p: Project, overrides: Partial<IntentContext> = {}): IntentContext =>
    ctx({ project: p, arrows: visibleArrowShapes(p, NONE), ...overrides });

  it('the link handle is reached from 20 px away with a finger', () => {
    const c = arrowCtx(base(), { selection: { kind: 'marking', id: 'a1' } });
    // a1 (100,100,300,300): the handle is at (414, 250).
    expect(intentAt(c, { x: 434, y: 250 })).toEqual({
      kind: 'arrow-link',
      markingId: 'a1',
    });
    expect(intentAt({ ...c, touch: false }, { x: 434, y: 250 }).kind).not.toBe(
      'arrow-link',
    );
  });

  it("an arrow's end is reached from 20 px away with a finger", () => {
    const c = arrowCtx(base(), { selection: { kind: 'arrow', id: 'r1' } });
    // r1 starts at (400, 250).
    expect(intentAt(c, { x: 420, y: 250 })).toMatchObject({
      kind: 'arrow-handle',
      handle: { kind: 'end', end: 'from' },
    });
    expect(intentAt({ ...c, touch: false }, { x: 420, y: 250 })).toEqual({
      kind: 'pan',
    });
  });

  it('an arrow stroke 14 px away is in hitChain with the touch tolerance only', () => {
    const p = base();
    const shapes = visibleArrowShapes(p, NONE);
    // The middle of r1 is (500, 475); the normal of the stroke is (0.914, -0.406).
    const near = { x: 512.8, y: 469.3 };
    const has = (chain: ReturnType<typeof hitChain>) =>
      chain.some((item) => item.kind === 'arrow');
    expect(has(hitChain(p, NONE, near, { shapes, zoom: 1 }))).toBe(false);
    expect(has(hitChain(p, NONE, near, { shapes, zoom: 1, tolerance: 16 }))).toBe(true);
  });
});

describe('a small marking keeps a move area at its center with a finger (R113.3)', () => {
  // 150 x 50 canvas units at zoom 0.48 is 72 x 24 px on screen.
  const small = createMarking(project, {
    id: 'S2',
    containerId: 'I1',
    rect: { x: 800, y: 300, width: 150, height: 50 },
  });
  // A materialized marking (like Register) is resizable on both axes: it has midpoint handles.
  const c = ctx({
    project: small,
    selection: { kind: 'marking', id: 'S2' },
    zoom: 0.48,
    resizeAxes: new Map([['S2', { width: true, height: true }]]),
  });
  const center = { x: 875, y: 325 };

  it('a press at the center moves it', () => {
    expect(intentAt(c, center)).toEqual({ kind: 'move-marking', markingId: 'S2' });
  });

  // Register at Fit all 1280 x 720 (retest of #4794): 150 x 51 units at 0.144 is 21.6 x 7.3 px, so
  // every corner sits within the finger's 16 px reach of the center.
  it.each([0.144, 0.25])(
    'a press at the center of a tiny marking moves it at %s',
    (zoom) => {
      const tiny = createMarking(project, {
        id: 'S3',
        containerId: 'I1',
        rect: { x: 800, y: 300, width: 150, height: 51 },
      });
      const t = ctx({
        project: tiny,
        selection: { kind: 'marking', id: 'S3' },
        zoom,
        resizeAxes: new Map([['S3', { width: true, height: true }]]),
      });
      expect(intentAt(t, { x: 875, y: 325.5 })).toEqual({
        kind: 'move-marking',
        markingId: 'S3',
      });
      // A press right on a corner still resizes.
      expect(intentAt(t, { x: 800, y: 300 })).toMatchObject({ kind: 'resize-marking' });
    },
  );

  it('the corners keep their reach and the mouse keeps the midpoint handles', () => {
    expect(intentAt(c, { x: 800, y: 300 })).toMatchObject({
      kind: 'resize-marking',
      handle: 'nw',
    });
    expect(intentAt({ ...c, touch: false }, { x: 875, y: 300 })).toMatchObject({
      kind: 'resize-marking',
      handle: 'n',
    });
  });
});
