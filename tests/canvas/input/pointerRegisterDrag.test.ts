// R113.3 (CL3): a finger drag from the center of Register in the real full-example project, at Fit all
// scales. Register lives in Sign up (container scale 2.066), so it is 2.066 times larger on screen than its
// pixel size says; the drag is a move, and the container decides where it ends up.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { createInteractionState } from '../../../src/canvas/frame';
import { PointerInput } from '../../../src/canvas/input/pointer';
import { ViewportController } from '../../../src/canvas/viewportController';
import { projectIndex, type Project } from '../../../src/model';
import { editorFor } from '../harness';

const REGISTER = '8f9464dd-8756-4027-83df-02a9038a4d47';
const FORM = '6a948fb4-7e74-48b4-9c21-4a5756727559';
const SIGN_UP = '1be97c93-5f7c-4bbd-b29a-6b76ab45e8aa';

function fullExample(): Project {
  return JSON.parse(
    readFileSync('examples/full-example/mapping.json', 'utf8'),
  ) as Project;
}

function setup(scale: number) {
  const editor = editorFor(fullExample());
  const container = document.createElement('div');
  document.body.append(container);
  const viewport = new ViewportController(container, () => editor.store.project.peek());
  const input = new PointerInput({
    container,
    ...editor,
    viewport,
    state: createInteractionState(),
    spaceDown: () => false,
    reviewing: () => false,
    containerTitles: () => new Map(),
  });
  const unbind = input.bind();
  viewport.viewport.value = { x: 0, y: 0, scale };
  editor.ui.selection.value = { kind: 'marking', id: REGISTER };
  const fire = (type: string, x: number, y: number) =>
    container.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 1,
        pointerType: 'touch',
        button: 0,
        clientX: x,
        clientY: y,
        bubbles: true,
      }),
    );
  const marking = () => {
    const p = editor.store.project.peek();
    return p ? projectIndex(p).markings.get(REGISTER) : undefined;
  };
  const drag = (dx: number, dy: number) => {
    // The center of Register on the canvas: its container's pixel rect times the container scale.
    const m = marking();
    if (!m) throw new Error('no Register');
    const k = 2.0661157024793386;
    const fx = (m.rect.x + m.rect.width / 2) * k * scale;
    const fy = (m.rect.y + m.rect.height / 2) * k * scale;
    fire('pointerdown', fx, fy);
    for (const t of [0.25, 0.5, 1]) fire('pointermove', fx + dx * t, fy + dy * t);
    fire('pointerup', fx + dx, fy + dy);
  };
  return { editor, marking, drag, cleanup: () => (unbind(), container.remove()) };
}

afterEach(() => (document.body.innerHTML = ''));

describe('finger drag from the center of Register (R113.3)', () => {
  it.each([0.144, 0.25])('moves it, keeping its size, at %s', (scale) => {
    const s = setup(scale);
    const before = s.marking()!.rect;
    s.drag(80, 40);
    const m = s.marking()!;
    // Whatever the container decides, it is a move: the size in canvas units is unchanged.
    const k = m.containerId ? 2.0661157024793386 : 1;
    expect(m.rect.width * k).toBeCloseTo(before.width * 2.0661157024793386, 0);
    expect(m.rect.height * k).toBeCloseTo(before.height * 2.0661157024793386, 0);
    // 80 px right and 40 px down is past the bottom edge of the Sign up image (930 canvas units): the model takes it out.
    expect(m.containerId).toBeNull();
    expect(m.parentId).toBeNull();
    s.cleanup();
  });

  it('a short drag moves it inside Form and one undo restores it', () => {
    const s = setup(0.144);
    const before = s.marking()!.rect;
    s.drag(20, -10);
    const m = s.marking()!;
    expect(m.rect).toEqual({
      x: before.x + 67,
      y: before.y - 34,
      width: 150,
      height: 51,
    });
    expect(m.parentId).toBe(FORM);
    expect(m.containerId).toBe(SIGN_UP);
    expect(s.editor.store.undo()).toBe(true);
    expect(s.marking()?.rect).toEqual(before);
    s.cleanup();
  });
});
