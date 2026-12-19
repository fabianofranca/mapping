import { afterEach, describe, expect, it } from 'vitest';
import { createInteractionState } from '../../../src/canvas/frame';
import { PointerInput } from '../../../src/canvas/input/pointer';
import { noticeHint, type NoticeTarget } from '../../../src/canvas/input/noticePointer';
import { ViewportController } from '../../../src/canvas/viewportController';
import { t } from '../../../src/i18n';
import { canvasProject, editorFor } from '../harness';

// Hover and click on a notice pill (stage #5127, LM7, decision 37). `noticeAt` answers for one pill at (300, 600).

const TARGET: NoticeTarget = {
  key: 'arrival:I2',
  message: 'Aviso · Veio da perspectiva “Data”',
  dismiss: () => ({ ok: true, value: undefined }),
};

function setup(locked = false) {
  const editor = editorFor(canvasProject());
  if (locked) editor.store.setSuspended(true);
  const container = document.createElement('div');
  document.body.append(container);
  const viewport = new ViewportController(container, () => editor.store.project.peek());
  const input = new PointerInput({
    container,
    ...editor,
    viewport,
    state: createInteractionState(),
    spaceDown: () => false,
    noticeAt: (c) =>
      Math.abs(c.x - 300) <= 20 && Math.abs(c.y - 600) <= 10 ? TARGET : null,
  });
  const unbind = input.bind();
  const fire = (type: string, x: number, y: number) =>
    container.dispatchEvent(
      new PointerEvent(type, {
        pointerId: 1,
        pointerType: 'mouse',
        button: 0,
        clientX: x,
        clientY: y,
        bubbles: true,
      }),
    );
  return { editor, container, fire, unbind };
}

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
  document.body.replaceChildren();
});

describe('noticeHint', () => {
  it('the message and, below it, the dismiss hint', () => {
    expect(noticeHint(TARGET, true)).toBe(
      `${TARGET.message}\n${t('notice.hint.dismiss')}`,
    );
  });
  it('only the message when it cannot be dismissed', () => {
    expect(noticeHint(TARGET, false)).toBe(TARGET.message);
  });
});

describe('click on a notice pill', () => {
  it('hover shows the message and how to dismiss; a click asks for confirmation', () => {
    const s = setup();
    cleanup = s.unbind;
    s.fire('pointermove', 300, 600);
    expect(s.container.title).toBe(noticeHint(TARGET, true));
    s.fire('pointerdown', 300, 600);
    s.fire('pointerup', 300, 600);
    expect(s.editor.ui.pendingNotice.value?.key).toBe('arrival:I2');
  });

  it('read-only: the message only and no dialog', () => {
    const s = setup(true);
    cleanup = s.unbind;
    s.fire('pointermove', 300, 600);
    expect(s.container.title).toBe(TARGET.message);
    s.fire('pointerdown', 300, 600);
    s.fire('pointerup', 300, 600);
    expect(s.editor.ui.pendingNotice.value).toBeNull();
  });

  it('a click elsewhere raises nothing', () => {
    const s = setup();
    cleanup = s.unbind;
    s.fire('pointerdown', 900, 100);
    s.fire('pointerup', 900, 100);
    expect(s.editor.ui.pendingNotice.value).toBeNull();
  });
});
