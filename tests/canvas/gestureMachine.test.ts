import { describe, expect, it } from 'vitest';
import { TOUCH_DRAG_THRESHOLD } from '../../src/canvas/input/touch';
import {
  DRAG_THRESHOLD,
  IDLE,
  stepGesture,
  type GestureEvent,
  type GestureState,
  type GestureEffect,
  type DragMode,
} from '../../src/canvas/gestureMachine';

const at = (x: number, y = 0) => ({ x, y });

function run(events: readonly GestureEvent[], from: GestureState = IDLE) {
  let state = from;
  const effects: GestureEffect[] = [];
  for (const event of events) {
    const step = stepGesture(state, event);
    state = step.state;
    if (step.effect.kind !== 'none') effects.push(step.effect);
  }
  return { state, effects };
}

const down = (direct: DragMode = 'pan'): GestureEvent => ({
  type: 'down',
  point: at(100, 100),
  direct,
});

describe('clique', () => {
  it('releasing without moving is a click', () => {
    const { effects, state } = run([down(), { type: 'up' }]);
    expect(effects).toEqual([{ kind: 'tap', at: at(100, 100) }]);
    expect(state).toEqual(IDLE);
  });

  it('a small tremor is still a click', () => {
    const { effects } = run([
      down(),
      { type: 'move', point: at(103, 102) },
      { type: 'up' },
    ]);
    expect(effects.map((e) => e.kind)).toEqual(['tap']);
  });
});

describe('arrastar', () => {
  it('below the threshold it does not decide yet', () => {
    const { effects, state } = run([
      down(),
      { type: 'move', point: at(100 + DRAG_THRESHOLD - 1, 100) },
    ]);
    expect(effects).toEqual([]);
    expect(state.phase).toBe('pressed');
  });

  it.each<DragMode>(['pan', 'move', 'resize', 'draw'])(
    '%s: direct drag from the threshold',
    (mode) => {
      const { effects, state } = run([
        down(mode),
        { type: 'move', point: at(100 + DRAG_THRESHOLD, 100) },
      ]);
      expect(effects).toEqual([{ kind: 'start-drag', mode, from: at(100, 100) }]);
      expect(state).toEqual({ phase: 'dragging', mode });
    },
  );

  it('releasing after dragging ends the gesture, without a click', () => {
    const { effects, state } = run([
      down('move'),
      { type: 'move', point: at(120, 100) },
      { type: 'up' },
    ]);
    expect(effects.map((e) => e.kind)).toEqual(['start-drag', 'end']);
    expect(state).toEqual(IDLE);
  });
});

describe('pinch and cancel', () => {
  it('a second pointer ends the gesture and enters pinch until all leave', () => {
    const first = run([down(), { type: 'second-pointer' }]);
    expect(first.state).toEqual({ phase: 'pinch' });
    expect(first.effects).toEqual([{ kind: 'end' }]);
    const moved = run([{ type: 'move', point: at(50) }], first.state);
    expect(moved.state).toEqual({ phase: 'pinch' });
    expect(run([{ type: 'all-released' }], first.state).state).toEqual(IDLE);
  });

  it('cancelling returns to idle, without a click', () => {
    const { effects, state } = run([down(), { type: 'cancel' }]);
    expect(effects).toEqual([{ kind: 'end' }]);
    expect(state).toEqual(IDLE);
  });
});

describe('touch press and long press (T2)', () => {
  const touchDown = (direct: DragMode = 'pan'): GestureEvent => ({
    type: 'down',
    point: at(100, 100),
    direct,
    threshold: TOUCH_DRAG_THRESHOLD,
  });

  it('a touch press moving 8 px is still a press; a mouse press moving 6 px is a drag', () => {
    const touch = run([touchDown(), { type: 'move', point: at(108, 100) }]);
    expect(touch.effects).toEqual([]);
    const mouse = run([down(), { type: 'move', point: at(106, 100) }]);
    expect(mouse.effects).toEqual([
      { kind: 'start-drag', mode: 'pan', from: at(100, 100) },
    ]);
  });

  it('hold then a move past the threshold starts the held drag (select)', () => {
    const { effects } = run([
      touchDown('move'),
      { type: 'hold', mode: 'select' },
      { type: 'move', point: at(105, 100) },
      { type: 'move', point: at(111, 100) },
    ]);
    expect(effects).toEqual([{ kind: 'start-drag', mode: 'select', from: at(100, 100) }]);
  });

  it("on a handle the held drag has the press's own mode", () => {
    const { effects } = run([
      touchDown('resize'),
      { type: 'hold', mode: 'resize' },
      { type: 'move', point: at(120, 100) },
    ]);
    expect(effects).toEqual([{ kind: 'start-drag', mode: 'resize', from: at(100, 100) }]);
  });

  it('hold then up gives the menu effect', () => {
    const { effects, state } = run([
      touchDown(),
      { type: 'hold', mode: 'select' },
      { type: 'up' },
    ]);
    expect(effects).toEqual([{ kind: 'menu', at: at(100, 100) }]);
    expect(state).toEqual(IDLE);
  });

  it('hold after a drag started, or after a second pointer, changes nothing', () => {
    const dragged = run([
      touchDown(),
      { type: 'move', point: at(130, 100) },
      { type: 'hold', mode: 'select' },
    ]);
    expect(dragged.state).toEqual({ phase: 'dragging', mode: 'pan' });
    const pinched = run([
      touchDown(),
      { type: 'second-pointer' },
      { type: 'hold', mode: 'select' },
    ]);
    expect(pinched.state).toEqual({ phase: 'pinch' });
    expect(run([{ type: 'hold', mode: 'select' }]).state).toEqual(IDLE);
  });

  it('cancel while held ends the gesture', () => {
    const { effects } = run([
      touchDown(),
      { type: 'hold', mode: 'select' },
      { type: 'cancel' },
    ]);
    expect(effects).toEqual([{ kind: 'end' }]);
  });
});
