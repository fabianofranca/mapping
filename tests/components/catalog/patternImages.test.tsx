import { cleanup, render } from '@testing-library/preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  approximateMeasurer,
  buildCatalog,
  type CatalogPattern,
  type TextMeasurer,
} from '../../../src/model';
import {
  usePatternImages,
  type PatternImages,
} from '../../../src/ui/catalog/patternImages';
import { createCatalogRenderer } from '../../../src/ui/catalog/renderer';
import {
  SCREEN_LIBRARIES,
  libraryFiles,
  type ScreenLibrary,
} from '../../support/screenLibraries';

// A2 (stage #3658, decision 16): the images of the open pattern are drawn one per frame, the main tree first, and
// cached: reopening the same pattern in the same mode and epochs draws nothing new; another mode draws again.

const UI = SCREEN_LIBRARIES.find((l) => l.id === 'ui') as ScreenLibrary;
const catalog = buildCatalog(libraryFiles(UI), { proofs: false });
const patternOf = (id: string) =>
  catalog.patterns.find((p) => p.pattern.id === id) as CatalogPattern;
const TREES = 1 + (patternOf('team-list').file?.states.length ?? 0);

let counter = 0;
const rasterize = vi.fn(() => `data:image/png;base64,fake${counter++}`);

/** A renderer whose frames run only when the test says so. */
function manualRenderer(measurer: TextMeasurer = approximateMeasurer) {
  const renderer = createCatalogRenderer(measurer, rasterize);
  const queue = new Map<number, () => void>();
  let next = 0;
  const frame = (callback: () => void) => {
    const id = next++;
    queue.set(id, callback);
    return () => {
      queue.delete(id);
    };
  };
  const step = () => {
    const first = queue.entries().next();
    if (first.done) return false;
    const [id, callback] = first.value;
    queue.delete(id);
    act(() => callback());
    return true;
  };
  return { renderer: { ...renderer, frame }, step, pending: () => queue.size };
}

type Renderer = ReturnType<typeof manualRenderer>['renderer'];

interface Options {
  readonly renderer: Renderer;
  readonly id?: string;
  readonly mode?: { theme: string };
  readonly fontsEpoch?: number;
}

function Probe({ options, out }: { options: Options; out: { current?: PatternImages } }) {
  const { renderer, id = 'team-list', mode, fontsEpoch = 0 } = options;
  out.current = usePatternImages({
    catalog,
    pattern: patternOf(id),
    specId: 'ui',
    version: 1,
    renderer,
    fontsEpoch,
    imagesEpoch: 0,
    imageSource: undefined,
    mode,
    modeKey: mode === undefined ? '' : `theme=${mode.theme}`,
  });
  return null;
}

function mount(options: Options) {
  const out: { current?: PatternImages } = {};
  const view = render(<Probe options={options} out={out} />);
  return {
    out,
    view,
    again: (next: Options) => view.rerender(<Probe options={next} out={out} />),
  };
}

const drawn = (out: { current?: PatternImages }) =>
  out.current?.items.filter((item) => item.image !== null).length ?? 0;

beforeEach(() => {
  rasterize.mockClear();
});
afterEach(cleanup);

describe('usePatternImages', () => {
  it('first render: every tree pending, nothing rasterized yet', () => {
    const { renderer } = manualRenderer();
    const { out } = mount({ renderer });
    expect(TREES).toBeGreaterThan(1);
    expect(out.current?.items).toHaveLength(TREES);
    expect(out.current?.items.every((item) => item.pending)).toBe(true);
    expect(rasterize).not.toHaveBeenCalled();
  });

  it('draws one tree per frame, the main tree first', () => {
    const { renderer, step } = manualRenderer();
    const { out } = mount({ renderer });
    expect(step()).toBe(true);
    expect(rasterize).toHaveBeenCalledTimes(1);
    expect(out.current?.items[0]?.image).not.toBeNull();
    expect(out.current?.items[0]?.name).toBeNull();
    expect(drawn(out)).toBe(1);
    expect(step()).toBe(true);
    expect(rasterize).toHaveBeenCalledTimes(2);
    expect(drawn(out)).toBe(2);
    while (step());
    expect(drawn(out)).toBe(TREES);
    expect(rasterize).toHaveBeenCalledTimes(TREES);
    expect(out.current?.items.some((item) => item.pending)).toBe(false);
  });

  it('draws nothing new when the same pattern reopens in the same mode and epochs', () => {
    const { renderer, step } = manualRenderer();
    const first = mount({ renderer });
    while (step());
    expect(rasterize).toHaveBeenCalledTimes(TREES);
    first.view.unmount();
    const { out, pending } = (() => {
      const m = mount({ renderer });
      return { out: m.out, pending: () => m.out.current?.items.some((i) => i.pending) };
    })();
    expect(pending()).toBe(false);
    expect(drawn(out)).toBe(TREES);
    expect(rasterize).toHaveBeenCalledTimes(TREES);
  });

  it('draws again when the mode changes', () => {
    const { renderer, step } = manualRenderer();
    const { out, again } = mount({ renderer, mode: { theme: 'light' } });
    while (step());
    expect(rasterize).toHaveBeenCalledTimes(TREES);
    again({ renderer, mode: { theme: 'dark' } });
    expect(out.current?.items.every((item) => item.pending)).toBe(true);
    while (step());
    expect(rasterize).toHaveBeenCalledTimes(2 * TREES);
  });

  it('draws again when the fonts epoch changes', () => {
    const { renderer, step } = manualRenderer();
    const { again } = mount({ renderer });
    while (step());
    again({ renderer, fontsEpoch: 1 });
    while (step());
    expect(rasterize).toHaveBeenCalledTimes(2 * TREES);
  });

  it('lays the trees out again when the fonts epoch changes (the cached scenes were measured with the old fonts)', () => {
    const measure = vi.fn<TextMeasurer>((...args) => approximateMeasurer(...args));
    const { renderer, step } = manualRenderer(measure);
    const { again } = mount({ renderer });
    while (step());
    const before = measure.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    again({ renderer, fontsEpoch: 1 });
    while (step());
    expect(measure.mock.calls.length).toBeGreaterThan(before);
  });

  it('cancels the pending frame when it closes', () => {
    const { renderer, pending } = manualRenderer();
    const { view } = mount({ renderer });
    expect(pending()).toBe(1);
    act(() => view.unmount());
    expect(pending()).toBe(0);
  });

  it('gives the pattern problem and no tree for a file that did not load', () => {
    const { renderer, pending } = manualRenderer();
    const out: { current?: PatternImages } = {};
    const broken = { ...patternOf('team-list'), file: null };
    function Broken() {
      out.current = usePatternImages({
        catalog,
        pattern: broken,
        specId: 'ui',
        version: 1,
        renderer,
        fontsEpoch: 0,
        imagesEpoch: 0,
        imageSource: undefined,
        mode: undefined,
        modeKey: '',
      });
      return null;
    }
    render(<Broken />);
    expect(out.current?.preview.ok).toBe(false);
    expect(out.current?.items).toEqual([]);
    expect(pending()).toBe(0);
    expect(rasterize).not.toHaveBeenCalled();
  });
});
