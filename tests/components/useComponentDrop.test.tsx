import { cleanup, render } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setDraggedComponent } from '../../src/app/componentDrag';
import type { PaletteDragHost } from '../../src/app/paletteDrag';
import { useComponentDrop } from '../../src/app/useComponentDrop';
import { locale } from '../../src/store/settings';
import { EditorContext } from '../../src/ui/EditorContext';
import { libraryHarness } from './libraryHarness';

// ME2 (T4, stage #4733): dropping on the canvas, at a client point, a type dragged from the palette.

beforeEach(() => {
  locale.value = 'en-US';
  setDraggedComponent({ specId: 'material3', typeId: 'm3-button' });
});
afterEach(() => {
  cleanup();
  setDraggedComponent(null);
});

async function setup(options: { readOnly?: boolean } = {}) {
  const harness = await libraryHarness(options);
  const setDropTarget = vi.fn();
  const canvasPointAt = vi.fn((x: number, y: number) => ({ x, y }));
  Object.assign(harness.canvas, { setDropTarget, canvasPointAt });
  let drop: PaletteDragHost | undefined;
  const setMessage = vi.fn();
  const Probe = () => {
    drop = useComponentDrop({ setMessage });
    return null;
  };
  render(
    <EditorContext.Provider value={harness.context}>
      <Probe />
    </EditorContext.Provider>,
  );
  const handlers = () => {
    if (!drop) throw new Error('hook did not mount');
    return drop;
  };
  return { harness, setDropTarget, canvasPointAt, handlers, setMessage };
}

describe('dropping a palette type on the canvas', () => {
  it('over the container: creates in it, centered on the pointer, and selects', async () => {
    const s = await setup();
    const image = s.harness.project().containers[0];
    const point = {
      x: (image?.placement.x ?? 0) + 200,
      y: (image?.placement.y ?? 0) + 150,
    };
    const before = s.harness.project().markings.length;
    s.handlers().hover(point.x, point.y);
    expect(s.setDropTarget).toHaveBeenLastCalledWith({ containerId: 'I1' });

    s.handlers().drop(point.x, point.y);
    const project = s.harness.project();
    expect(project.markings).toHaveLength(before + 1);
    const created = project.markings.at(-1);
    expect(created?.containerId).toBe('I1');
    expect(s.setDropTarget).toHaveBeenLastCalledWith(null);
    expect(s.harness.ui.selection.value).toEqual({ kind: 'marking', id: created?.id });
  });

  it('the drop carries the app drawings, as the palette Add does (CL1, P9)', async () => {
    const s = await setup();
    const add = vi.spyOn(s.harness.actions, 'addComponent');
    const image = s.harness.project().containers[0];
    const point = {
      x: (image?.placement.x ?? 0) + 200,
      y: (image?.placement.y ?? 0) + 150,
    };
    s.handlers().drop(point.x, point.y);
    expect(add).toHaveBeenCalledTimes(1);
    expect(add.mock.calls[0]?.[0].drawings).toBeDefined();
  });

  it('in the empty space far from everything: canvas marking', async () => {
    const s = await setup();
    s.handlers().drop(-5000, -5000);
    const created = s.harness.project().markings.at(-1);
    expect(created?.containerId).toBeNull();
    expect(s.harness.ui.selection.value).toEqual({ kind: 'marking', id: created?.id });
  });

  it('over a component with a slot: goes into the slot and lights up the marking', async () => {
    const s = await setup();
    setDraggedComponent({ specId: 'material3', typeId: 'm3-column' });
    const image = s.harness.project().containers[0];
    const point = {
      x: (image?.placement.x ?? 0) + 200,
      y: (image?.placement.y ?? 0) + 150,
    };
    s.handlers().drop(point.x, point.y);
    const column = s.harness.project().markings.at(-1);
    expect(column).toBeDefined();
    const rect = column?.rect;
    const scale = image?.placement.scale ?? 1;
    const inside = {
      x: (image?.placement.x ?? 0) + ((rect?.x ?? 0) + (rect?.width ?? 0) / 2) * scale,
      y: (image?.placement.y ?? 0) + ((rect?.y ?? 0) + (rect?.height ?? 0) / 2) * scale,
    };

    setDraggedComponent({ specId: 'material3', typeId: 'm3-button' });
    s.handlers().hover(inside.x, inside.y);
    expect(s.setDropTarget).toHaveBeenLastCalledWith(
      expect.objectContaining({
        containerId: column?.containerId,
        markingId: column?.id,
      }),
    );
    s.handlers().drop(inside.x, inside.y);
    expect(s.harness.project().markings.at(-1)?.parentId).toBe(column?.id);
  });

  it('read-only: does not accept', async () => {
    const s = await setup({ readOnly: true });
    const before = s.harness.project().markings.length;
    expect(s.handlers().accepts()).toBe(false);
    s.handlers().drop(0, 0);
    expect(s.harness.project().markings).toHaveLength(before);
  });

  it('View (editing off): does not accept (stage #3181, VE1)', async () => {
    const s = await setup();
    s.harness.ui.editing.value = false;
    const before = s.harness.project().markings.length;
    expect(s.handlers().accepts()).toBe(false);
    s.handlers().drop(0, 0);
    expect(s.harness.project().markings).toHaveLength(before);
  });

  it('a refused library call tells the message and writes nothing', async () => {
    const s = await setup();
    vi.spyOn(s.harness.actions, 'addComponent').mockReturnValue({
      ok: false,
      error: 'no-such-type',
    } as never);
    const before = s.harness.project().markings.length;
    s.handlers().drop(-5000, -5000);
    expect(s.setMessage).toHaveBeenCalledTimes(1);
    expect(s.setMessage.mock.calls[0]?.[0]).toEqual(expect.any(String));
    expect(s.harness.project().markings).toHaveLength(before);
  });

  it('without a dragged type: nothing is written', async () => {
    const s = await setup();
    setDraggedComponent(null);
    const before = s.harness.project().markings.length;
    s.handlers().drop(-5000, -5000);
    expect(s.harness.project().markings).toHaveLength(before);
  });

  it('a drop is one undo entry', async () => {
    const s = await setup();
    const before = s.harness.project().markings.length;
    s.handlers().drop(-5000, -5000);
    expect(s.harness.project().markings).toHaveLength(before + 1);
    s.harness.store.undo();
    expect(s.harness.project().markings).toHaveLength(before);
  });
});
