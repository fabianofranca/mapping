// Phase CL1 (#4699, finding 1.1 of the #4525 round, R12.12a): a fixed 200 × 120 Box (Width and Height
// `fixed`) takes Buttons added one at a time. A `fixed` axis gets its px from a field, so it does not
// follow the children: the slot area is the Box, the 4th Button fills the 2 × 2 grid and the 5th, with no
// room, reports `free: false` (the toast "No free space"). Before, the Box counted as hugging, its area grew
// to the image's edge and the 4th Button was born below the Box, with no warning for the 5th.
import { describe, expect, it, vi } from 'vitest';
import type { CanvasController } from '../../src/canvas/CanvasController';
import { addContainer, parseSpecText, type Rect } from '../../src/model';
import { emptyProject } from '../model/fixtures';
import { createHarness } from './harness';
import { SPEC_FILE, files, text } from '../support/material3Library';

const within = (inner: Rect, outer: Rect): boolean =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

describe('R12.12a: Buttons added to a fixed Box', () => {
  it('the 4th Button stays inside the Box and the 5th reports no free space', async () => {
    const harness = createHarness(
      addContainer(emptyProject(), {
        id: 'I1',
        file: 'images/screen.png',
        width: 800,
        height: 600,
      }),
    );
    const parsed = parseSpecText(text(SPEC_FILE));
    if (!parsed.ok) throw new Error('material3 spec invalid');
    const specId = parsed.spec.id;
    const pkg = new Map<string, string | Blob>(
      files.flatMap((f) => (f.text === undefined ? [] : [[f.path, f.text] as const])),
    );
    const applied = harness.actions.applySpecialization(parsed.spec, pkg);
    if (!applied.ok) throw new Error(applied.error);
    await harness.context.session.components.whenIdle();
    harness.context.canvas.current = {
      viewportCenter: vi.fn(() => ({ x: 400, y: 300 })),
    } as unknown as CanvasController;

    const box = harness.actions.addComponent({
      containerId: 'I1',
      parentId: null,
      specId,
      typeId: 'box',
    });
    if (!box.ok) throw new Error(box.error);
    const annotation = harness
      .project()
      .annotations.find((a) => a.markingId === box.value.markingId);
    const fixed = harness.actions.setFieldValues(annotation!.id, {
      width: 'fixed',
      fixedWidth: 200,
      height: 'fixed',
      fixedHeight: 120,
    });
    expect(fixed.ok).toBe(true);
    const rectOf = (id: string): Rect =>
      harness.project().markings.find((m) => m.id === id)!.rect;
    const boxRect = rectOf(box.value.markingId);
    expect(boxRect).toMatchObject({ width: 200, height: 120 });

    const born: { rect: Rect; free: boolean }[] = [];
    for (let i = 0; i < 5; i += 1) {
      const r = harness.actions.addComponent({
        containerId: 'I1',
        parentId: box.value.markingId,
        specId,
        typeId: 'button',
      });
      if (!r.ok) throw new Error(r.error);
      born.push({ rect: rectOf(r.value.markingId), free: r.value.free });
    }
    // The first four fill the 2 × 2 grid inside the Box, with no warning.
    for (const b of born.slice(0, 4)) {
      expect(within(b.rect, boxRect)).toBe(true);
      expect(b.free).toBe(true);
    }
    expect(born[3]!.rect).toEqual({
      x: boxRect.x + 88,
      y: boxRect.y + 48,
      width: 80,
      height: 40,
    });
    // The 5th has no free spot: it still lands in the Box and says so.
    expect(within(born[4]!.rect, boxRect)).toBe(true);
    expect(born[4]!.free).toBe(false);
  });
});
