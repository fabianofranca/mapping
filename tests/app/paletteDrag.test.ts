import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { draggedComponent } from '../../src/app/componentDrag';
import {
  cancelPaletteDrag,
  startPaletteDragPress,
  type PaletteDragHost,
} from '../../src/app/paletteDrag';

// T4 (stage #4733, decision 16): the Palette drag on pointer events, for the mouse, the pen and the finger.

const TYPE = {
  specId: 'material3',
  typeId: 'm3-button',
  name: 'Button',
  container: false,
};

interface Fake {
  readonly host: PaletteDragHost;
  readonly hover: Mock<(x: number, y: number) => void>;
  readonly clear: Mock<() => void>;
  readonly drop: Mock<(x: number, y: number) => void>;
  over: boolean;
  accepts: boolean;
}

function fakeHost(): Fake {
  const hover = vi.fn<(x: number, y: number) => void>();
  const clear = vi.fn<() => void>();
  const drop = vi.fn<(x: number, y: number) => void>();
  const fake: Fake = {
    over: true,
    accepts: true,
    hover,
    clear,
    drop,
    host: {
      accepts: () => fake.accepts,
      overCanvas: () => fake.over,
      hover,
      clear,
      drop,
    },
  };
  return fake;
}

function pointer(
  type: string,
  init: {
    x?: number;
    y?: number;
    id?: number;
    kind?: string;
    primary?: boolean;
    button?: number;
  },
  target: EventTarget = window,
): PointerEvent {
  const e = new Event(type, { bubbles: true, cancelable: true }) as PointerEvent;
  Object.defineProperties(e, {
    clientX: { value: init.x ?? 0 },
    clientY: { value: init.y ?? 0 },
    pointerId: { value: init.id ?? 1 },
    pointerType: { value: init.kind ?? 'mouse' },
    isPrimary: { value: init.primary ?? true },
    button: { value: init.button ?? 0 },
  });
  target.dispatchEvent(e);
  return e;
}

let row: HTMLElement;

function press(fake: Fake, kind = 'mouse', at = { x: 100, y: 100 }) {
  const e = pointer('pointerdown', { ...at, kind }, row);
  startPaletteDragPress(e, TYPE, fake.host);
}

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const ghost = () => document.querySelector<HTMLElement>('.palette-drag-ghost');

beforeEach(() => {
  row = document.createElement('li');
  document.body.appendChild(row);
});
afterEach(() => {
  cancelPaletteDrag();
  row.remove();
});

describe('starting the drag', () => {
  it('the mouse starts after 6 px in any direction, not before', () => {
    const fake = fakeHost();
    press(fake);
    pointer('pointermove', { x: 103, y: 103 });
    expect(ghost()).toBeNull();
    expect(draggedComponent()).toBeNull();
    pointer('pointermove', { x: 100, y: 106 });
    expect(ghost()).not.toBeNull();
    expect(draggedComponent()).toEqual({ specId: 'material3', typeId: 'm3-button' });
  });

  it('the pen starts like the mouse', () => {
    const fake = fakeHost();
    press(fake, 'pen');
    pointer('pointermove', { x: 94, y: 100 }, window);
    expect(ghost()).not.toBeNull();
  });

  it('a finger starts after 10 px of horizontal movement', () => {
    const fake = fakeHost();
    press(fake, 'touch');
    pointer('pointermove', { x: 106, y: 100, kind: 'touch' });
    expect(ghost()).toBeNull();
    pointer('pointermove', { x: 110, y: 101, kind: 'touch' });
    expect(ghost()).not.toBeNull();
  });

  it('a vertical move of a finger does not start it, and a pointercancel ends the press with nothing written', () => {
    const fake = fakeHost();
    press(fake, 'touch');
    pointer('pointermove', { x: 101, y: 120, kind: 'touch' });
    expect(ghost()).toBeNull();
    pointer('pointermove', { x: 160, y: 120, kind: 'touch' });
    expect(ghost()).toBeNull();
    pointer('pointercancel', { kind: 'touch' });
    pointer('pointerup', { x: 160, y: 120, kind: 'touch' });
    expect(fake.drop).not.toHaveBeenCalled();
    expect(draggedComponent()).toBeNull();
  });

  it('does not arm when the host does not accept (locked, View, review)', () => {
    const fake = fakeHost();
    fake.accepts = false;
    press(fake);
    pointer('pointermove', { x: 200, y: 200 });
    expect(ghost()).toBeNull();
    pointer('pointerup', { x: 200, y: 200 });
    expect(fake.drop).not.toHaveBeenCalled();
  });

  it('ignores a press with a secondary button', () => {
    const fake = fakeHost();
    const e = pointer('pointerdown', { x: 100, y: 100, button: 2 }, row);
    startPaletteDragPress(e, TYPE, fake.host);
    pointer('pointermove', { x: 200, y: 200 });
    expect(ghost()).toBeNull();
  });
});

describe('while dragging', () => {
  it('the ghost follows the pointer and shows the type name', () => {
    const fake = fakeHost();
    press(fake);
    pointer('pointermove', { x: 120, y: 100 });
    const el = ghost();
    expect(el?.textContent).toBe('Button');
    expect(el?.style.transform).toContain('120px');
    pointer('pointermove', { x: 300, y: 250 });
    expect(el?.style.transform).toContain('300px');
    expect(el?.style.transform).toContain('250px');
    expect(el?.hasAttribute('style')).toBe(true);
    expect(el?.getAttribute('aria-hidden')).toBe('true');
  });

  it('over the canvas the target lights up; outside it nothing lights', async () => {
    const fake = fakeHost();
    press(fake);
    pointer('pointermove', { x: 130, y: 100 });
    await frame();
    expect(fake.hover).toHaveBeenLastCalledWith(130, 100);
    fake.over = false;
    fake.clear.mockClear();
    pointer('pointermove', { x: 20, y: 20 });
    await frame();
    expect(fake.clear).toHaveBeenCalled();
    expect(fake.hover).toHaveBeenCalledTimes(1);
  });

  it('the target is recomputed once per frame, from the latest position', async () => {
    const fake = fakeHost();
    press(fake);
    for (const x of [120, 130, 140, 150]) pointer('pointermove', { x, y: 100 });
    expect(fake.hover).not.toHaveBeenCalled();
    await frame();
    expect(fake.hover).toHaveBeenCalledTimes(1);
    expect(fake.hover).toHaveBeenCalledWith(150, 100);
  });
});

describe('ending the drag', () => {
  it('a release over the canvas drops there, once, and removes the ghost', () => {
    const fake = fakeHost();
    press(fake);
    pointer('pointermove', { x: 150, y: 110 });
    pointer('pointerup', { x: 160, y: 115 });
    expect(fake.drop).toHaveBeenCalledTimes(1);
    expect(fake.drop).toHaveBeenCalledWith(160, 115);
    expect(ghost()).toBeNull();
    expect(draggedComponent()).toBeNull();
    expect(fake.clear).toHaveBeenCalled();
    // The listeners are gone: a later move does nothing.
    pointer('pointermove', { x: 300, y: 300 });
    expect(ghost()).toBeNull();
  });

  it('a finger drop works the same', () => {
    const fake = fakeHost();
    press(fake, 'touch');
    pointer('pointermove', { x: 140, y: 102, kind: 'touch' });
    pointer('pointerup', { x: 200, y: 140, kind: 'touch' });
    expect(fake.drop).toHaveBeenCalledWith(200, 140);
  });

  it('a release outside the canvas cancels with nothing written', () => {
    const fake = fakeHost();
    press(fake);
    pointer('pointermove', { x: 150, y: 110 });
    fake.over = false;
    pointer('pointerup', { x: 5, y: 5 });
    expect(fake.drop).not.toHaveBeenCalled();
    expect(ghost()).toBeNull();
    expect(draggedComponent()).toBeNull();
  });

  it('Esc cancels, does not reach the editor shortcuts and removes the ghost', () => {
    const fake = fakeHost();
    const shortcuts = vi.fn();
    window.addEventListener('keydown', shortcuts);
    try {
      press(fake);
      pointer('pointermove', { x: 150, y: 110 });
      const esc = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      document.body.dispatchEvent(esc);
      expect(esc.defaultPrevented).toBe(true);
      expect(shortcuts).not.toHaveBeenCalled();
      expect(ghost()).toBeNull();
      pointer('pointerup', { x: 160, y: 115 });
      expect(fake.drop).not.toHaveBeenCalled();
      // With no drag any more, Esc goes on to the shortcuts.
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
      expect(shortcuts).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('keydown', shortcuts);
    }
  });

  it('a second pointer cancels', () => {
    const fake = fakeHost();
    press(fake, 'touch');
    pointer('pointermove', { x: 140, y: 100, kind: 'touch' });
    pointer('pointerdown', { x: 30, y: 30, id: 2, kind: 'touch', primary: false });
    expect(ghost()).toBeNull();
    pointer('pointerup', { x: 200, y: 100, kind: 'touch' });
    expect(fake.drop).not.toHaveBeenCalled();
  });

  it('a pointercancel during the drag cancels', () => {
    const fake = fakeHost();
    press(fake, 'touch');
    pointer('pointermove', { x: 140, y: 100, kind: 'touch' });
    pointer('pointercancel', { kind: 'touch' });
    expect(ghost()).toBeNull();
    expect(fake.drop).not.toHaveBeenCalled();
  });

  it('ignores events of another pointer', () => {
    const fake = fakeHost();
    press(fake);
    pointer('pointermove', { x: 150, y: 100 });
    pointer('pointerup', { x: 300, y: 300, id: 7 });
    expect(fake.drop).not.toHaveBeenCalled();
    expect(ghost()).not.toBeNull();
  });

  it('a new press replaces the one in progress (one ghost at a time)', () => {
    const fake = fakeHost();
    press(fake);
    pointer('pointermove', { x: 150, y: 100 });
    press(fake, 'mouse', { x: 10, y: 10 });
    expect(document.querySelectorAll('.palette-drag-ghost')).toHaveLength(0);
  });

  it('another mouse button or a context menu cancels', () => {
    for (const cancel of [
      () => pointer('pointerdown', { x: 100, y: 100, button: 2 }),
      () => window.dispatchEvent(new Event('contextmenu')),
    ]) {
      const fake = fakeHost();
      press(fake);
      pointer('pointermove', { x: 150, y: 100 });
      expect(ghost()).not.toBeNull();
      cancel();
      expect(ghost()).toBeNull();
      pointer('pointerup', { x: 160, y: 100 });
      expect(fake.drop).not.toHaveBeenCalled();
    }
  });

  it('cancelPaletteDrag ends the drag and a pending frame never lights a target', async () => {
    const fake = fakeHost();
    press(fake);
    pointer('pointermove', { x: 150, y: 100 });
    cancelPaletteDrag();
    await frame();
    expect(ghost()).toBeNull();
    expect(fake.hover).not.toHaveBeenCalled();
  });
});
