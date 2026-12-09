// Finger taps (T3, decisions 14 and 15 of #4733): the multi-selection toggle and the double tap.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInteractionState } from '../../../src/canvas/frame';
import { PointerInput } from '../../../src/canvas/input/pointer';
import { DOUBLE_TAP_MS } from '../../../src/canvas/input/touch';
import { ViewportController } from '../../../src/canvas/viewportController';
import { setArrowRoute, setArrowStyle } from '../../../src/model';
import {
  peekSelectedItems,
  selectItems,
  type SelectionItem,
} from '../../../src/store/ui';
import { arrowProject } from '../../model/arrowFixtures';
import { canvasProject, editorFor } from '../harness';

function setup(project = canvasProject()) {
  const editor = editorFor(project, false);
  const container = document.createElement('div');
  document.body.append(container);
  const viewport = new ViewportController(container, () => editor.store.project.peek());
  const state = createInteractionState();
  let reviewing = false;
  const input = new PointerInput({
    container,
    ...editor,
    viewport,
    state,
    spaceDown: () => false,
    reviewing: () => reviewing,
    containerTitles: () => new Map(),
  });
  const unbind = input.bind();
  const fire = (type: string, x: number, y: number, pointerType = 'touch') =>
    container.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 1,
        pointerType,
        button: 0,
        clientX: x,
        clientY: y,
        bubbles: true,
      }),
    );
  /** A tap, then `wait` ms (the taps of a double tap are `DOUBLE_TAP_MS` or less apart). */
  const tap = (x: number, y: number, wait = 400, pointerType = 'touch') => {
    fire('pointerdown', x, y, pointerType);
    fire('pointerup', x, y, pointerType);
    vi.advanceTimersByTime(wait);
  };
  return {
    ...editor,
    container,
    viewport,
    tap,
    fire,
    setReviewing: (on: boolean) => (reviewing = on),
    ids: () =>
      peekSelectedItems(editor.ui)
        .map((i) => `${i.kind}:${i.id}`)
        .sort(),
    cleanup: () => {
      unbind();
      input.destroy();
      container.remove();
    },
  };
}

const mk = (id: string): SelectionItem => ({ kind: 'marking', id });
// canvasProject: M1 (100..700) holds M2 (200..300) in I1 at (0,0); M3 is in I2 (1100,0), at (1150..1350, 50..250).
const M1 = [150, 150] as const;
const M2 = [250, 250] as const;
const M3 = [1200, 100] as const;
const VOID = [20, 900] as const;

afterEach(() => {
  vi.useRealTimers();
});

describe('PointerInput: touch taps with a multi-selection (decision 14)', () => {
  it('adds an item, removes one and leaves the others alone', () => {
    vi.useFakeTimers();
    const s = setup();
    selectItems(s.ui, [mk('M2'), mk('M3')]);
    s.tap(...M1);
    expect(s.ids()).toEqual(['marking:M1', 'marking:M2', 'marking:M3']);
    s.tap(...M2);
    expect(s.ids()).toEqual(['marking:M1', 'marking:M3']);
    s.tap(...M3);
    expect(s.ids()).toEqual(['marking:M1']);
    s.cleanup();
  });

  it('with one item left, a tap selects as today and a repeated tap goes up the chain', () => {
    vi.useFakeTimers();
    const s = setup();
    selectItems(s.ui, [mk('M2'), mk('M3')]);
    s.tap(...M2); // removes M2: M3 is left alone
    expect(s.ids()).toEqual(['marking:M3']);
    s.tap(...M1);
    expect(s.ids()).toEqual(['marking:M1']);
    s.tap(...M1);
    expect(s.ids()).toEqual(['image:I1']);
    s.cleanup();
  });

  it('a tap on empty space clears the selection', () => {
    vi.useFakeTimers();
    const s = setup();
    selectItems(s.ui, [mk('M2'), mk('M3')]);
    s.tap(...VOID);
    expect(s.ids()).toEqual([]);
    s.cleanup();
  });

  it("a tap on the primary's resize handle keeps the selection", () => {
    vi.useFakeTimers();
    const s = setup();
    selectItems(s.ui, [mk('M2'), mk('M3')]);
    const before = s.ids();
    s.tap(1150, 50); // the north-west corner of M3, the primary (the last one selected)
    expect(s.ids()).toEqual(before);
    s.cleanup();
  });

  it('in review a tap is a plain tap', () => {
    vi.useFakeTimers();
    const s = setup();
    s.setReviewing(true);
    selectItems(s.ui, [mk('M2'), mk('M3')]);
    s.tap(...M1);
    expect(s.ids()).toEqual(['marking:M1']);
    s.cleanup();
  });

  it('the mouse is unchanged: a plain click replaces the multi-selection', () => {
    vi.useFakeTimers();
    const s = setup();
    selectItems(s.ui, [mk('M2'), mk('M3')]);
    s.tap(...M1, 400, 'mouse');
    expect(s.ids()).toEqual(['marking:M1']);
    s.cleanup();
  });
});

describe('PointerInput: double tap (decision 15)', () => {
  it('on a marking with nothing selected selects it with its content, the marking as primary', () => {
    vi.useFakeTimers();
    const s = setup();
    s.tap(...M1, 100);
    s.tap(...M1, 0);
    expect(s.ids()).toEqual(['marking:M1', 'marking:M2']);
    expect(s.ui.selection.value).toEqual(mk('M1'));
    s.cleanup();
  });

  it('with a multi-selection active it is two toggles and nothing else', () => {
    vi.useFakeTimers();
    const s = setup();
    selectItems(s.ui, [mk('M2'), mk('M3')]);
    s.tap(...M1, 100);
    s.tap(...M1, 0);
    expect(s.ids()).toEqual(['marking:M2', 'marking:M3']);
    s.cleanup();
  });

  it('two taps too far apart in time or in space are not a double tap', () => {
    vi.useFakeTimers();
    const s = setup();
    s.tap(...M1, DOUBLE_TAP_MS + 100);
    s.tap(...M1, 0);
    expect(s.ids()).toEqual(['image:I1']); // the second only went up the chain
    s.cleanup();
    const t = setup();
    t.tap(...M1, 100);
    t.tap(M1[0] + 40, M1[1], 0);
    expect(t.ids()).toEqual(['marking:M1']);
    t.cleanup();
  });

  it("the browser's dblclick for a touch does nothing more", () => {
    vi.useFakeTimers();
    const s = setup();
    s.tap(...M1, 400);
    s.container.dispatchEvent(
      new MouseEvent('dblclick', { clientX: 150, bubbles: true }),
    );
    expect(s.ids()).toEqual(['marking:M1']);
    s.cleanup();
  });

  it('in review it is two plain taps', () => {
    vi.useFakeTimers();
    const s = setup();
    s.setReviewing(true);
    s.tap(...M1, 100);
    s.tap(...M1, 0);
    expect(s.ids()).not.toContain('marking:M2');
    s.cleanup();
  });

  it("on the selected arrow's waypoint removes it, in one undo entry", () => {
    vi.useFakeTimers();
    const project = setArrowRoute(setArrowStyle(arrowProject(), 'r1', 'straight'), 'r1', [
      { x: 700, y: 300 },
      { x: 700, y: 500 },
    ]);
    const s = setup(project);
    s.ui.selection.value = { kind: 'arrow', id: 'r1' };
    const points = () =>
      s.store.project.peek()?.arrows.find((a) => a.id === 'r1')?.points;
    s.tap(700, 300, 100);
    s.tap(700, 300, 0);
    expect(points()).toEqual([{ x: 700, y: 500 }]);
    expect(s.ui.selection.value).toEqual({ kind: 'arrow', id: 'r1' });
    expect(s.store.undo()).toBe(true);
    expect(points()).toHaveLength(2);
    s.cleanup();
  });

  it("a double tap within the finger's reach of the waypoint (15 px) removes it", () => {
    vi.useFakeTimers();
    const project = setArrowRoute(setArrowStyle(arrowProject(), 'r1', 'straight'), 'r1', [
      { x: 700, y: 300 },
      { x: 700, y: 500 },
    ]);
    const s = setup(project);
    s.ui.selection.value = { kind: 'arrow', id: 'r1' };
    s.tap(715, 300, 100);
    s.tap(715, 300, 0);
    expect(s.store.project.peek()?.arrows.find((a) => a.id === 'r1')?.points).toEqual([
      { x: 700, y: 500 },
    ]);
    s.cleanup();
  });
});
