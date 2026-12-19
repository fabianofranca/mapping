import { signal } from '@preact/signals';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  CanvasController,
  type MentionRingSource,
} from '../../src/canvas/CanvasController';
import type { MentionRingRenderer } from '../../src/canvas/renderers/mentionRings';
import { approximateMeasurer, type PersonColor } from '../../src/model';
import { setCanvasFilter } from '../../src/store/canvasFilter';
import { createDisplayImages } from '../../src/store/displayImages';
import { textMeasurer } from '../../src/store/textMeasure';
import { canvasProject, editorFor, installFakeCanvas, TOKENS } from './harness';

// The rings in CanvasController (stage #4149, MN7, decision 24): one per marking with a new item, until it is seen,
// and no cost on pan and zoom.

describe('CanvasController: mention rings', () => {
  const frames: FrameRequestCallback[] = [];
  let rafCalls = 0;
  const flush = () => {
    while (frames.length > 0) for (const frame of frames.splice(0)) frame(0);
  };

  beforeAll(() => {
    installFakeCanvas();
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafCalls++;
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
  });
  afterAll(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  afterEach(() => {
    textMeasurer.value = approximateMeasurer;
  });

  function setup(ids: readonly string[] = ['M1']) {
    const base = editorFor(canvasProject());
    const ringMarkings = signal<ReadonlySet<string>>(new Set(ids));
    const color = signal<PersonColor>('teal');
    const mentions: MentionRingSource = { ringMarkings, colorName: color };
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 1200 });
    Object.defineProperty(container, 'clientHeight', { value: 900 });
    document.body.append(container);
    const controller = new CanvasController({
      container,
      display: createDisplayImages<ImageBitmap>(() => new Promise(() => undefined)),
      ...base,
      mentions,
    });
    flush();
    const internals = controller as unknown as { mentionLayer: MentionRingRenderer };
    return { ...base, controller, internals, container, ringMarkings, color };
  }

  it('a marking with a new item gets one ring, in the person color and the token width', () => {
    const { controller, internals, container } = setup();
    const ring = internals.mentionLayer.node('M1');
    expect(internals.mentionLayer.size).toBe(1);
    expect(ring?.stroke()).toBe(TOKENS.mentionRing.colors.teal);
    // Constant on the screen: the token width over the zoom.
    const { scale } = (
      controller as unknown as { frame: { peek(): { viewport: { scale: number } } } }
    ).frame.peek().viewport;
    expect(ring?.strokeWidth()).toBeCloseTo(TOKENS.mentionRing.width / scale);
    expect(container.dataset.mentionRings).toBe('1');
    controller.destroy();
  });

  it('seeing it (the id leaves the set) removes the ring on the next frame', () => {
    const { controller, internals, ringMarkings, container } = setup();
    ringMarkings.value = new Set();
    flush();
    expect(internals.mentionLayer.size).toBe(0);
    expect(container.dataset.mentionRings).toBe('0');
    controller.destroy();
  });

  it('the Markings item of the filter takes the rings with it', () => {
    const { controller, internals, ui, container } = setup();
    expect(internals.mentionLayer.size).toBe(1);
    setCanvasFilter(ui, { markings: false });
    flush();
    expect(internals.mentionLayer.size).toBe(0);
    expect(container.dataset.mentionRings).toBe('0');
    setCanvasFilter(ui, { markings: true });
    flush();
    expect(internals.mentionLayer.size).toBe(1);
    controller.destroy();
  });

  it('follows the color of the person', () => {
    const { controller, internals, color } = setup();
    color.value = 'red';
    flush();
    expect(internals.mentionLayer.node('M1')?.stroke()).toBe(
      TOKENS.mentionRing.colors.red,
    );
    controller.destroy();
  });

  it('an id the canvas does not draw (another page, an arrow) gets no ring', () => {
    const { controller, internals } = setup(['nowhere', 'AR1']);
    expect(internals.mentionLayer.size).toBe(0);
    controller.destroy();
  });

  it('pan and zoom do not recompute the ring list and keep one draw per frame', () => {
    const { controller, internals } = setup();
    const list = (
      controller as unknown as { frame: { peek(): { mentionRings: unknown } } }
    ).frame.peek().mentionRings;
    rafCalls = 0;
    controller.zoomBy(1.2);
    expect(rafCalls).toBe(1);
    flush();
    const after = (
      controller as unknown as { frame: { peek(): { mentionRings: unknown } } }
    ).frame.peek().mentionRings;
    expect(after).toBe(list);
    expect(internals.mentionLayer.size).toBe(1);
    controller.destroy();
  });
});
