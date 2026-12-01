import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FILTER_START,
  attachCanvasFilterPersistence,
  isFiltered,
  setCanvasFilter,
  toggleDrawings,
} from '../../src/store/canvasFilter';
import { createEditorUi } from '../../src/store/ui';

const KEY = 'mapping.viewShow';

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('canvas filter: state', () => {
  it('starts with everything checked, outline included', () => {
    const ui = createEditorUi();
    expect(ui.canvasFilter.value).toEqual({
      containers: true,
      images: true,
      outline: true,
      names: true,
      arrows: true,
      hiddenDrawings: new Set(),
    });
    expect(ui.canvasFilter.value).toBe(FILTER_START);
    expect(isFiltered(FILTER_START)).toBe(false);
  });

  it('there is no view mode signal any more', () => {
    expect('viewMode' in createEditorUi()).toBe(false);
  });

  it('setCanvasFilter changes only the given flags', () => {
    const ui = createEditorUi();
    for (const key of ['containers', 'images', 'outline', 'names', 'arrows'] as const) {
      const before = ui.canvasFilter.value;
      setCanvasFilter(ui, { [key]: !before[key] });
      expect(ui.canvasFilter.value[key]).toBe(!before[key]);
      for (const other of [
        'containers',
        'images',
        'outline',
        'names',
        'arrows',
      ] as const) {
        if (other !== key) expect(ui.canvasFilter.value[other]).toBe(before[other]);
      }
      setCanvasFilter(ui, { [key]: before[key] });
    }
  });

  it('toggleDrawings unchecks and checks a specialization by id', () => {
    const ui = createEditorUi();
    toggleDrawings(ui, 'S1');
    expect(ui.canvasFilter.value.hiddenDrawings).toEqual(new Set(['S1']));
    toggleDrawings(ui, 'S2');
    expect(ui.canvasFilter.value.hiddenDrawings).toEqual(new Set(['S1', 'S2']));
    toggleDrawings(ui, 'S1');
    expect(ui.canvasFilter.value.hiddenDrawings).toEqual(new Set(['S2']));
  });

  it('isFiltered is true when a flag is off or a specialization is unchecked', () => {
    expect(isFiltered({ ...FILTER_START, outline: false })).toBe(true);
    expect(isFiltered({ ...FILTER_START, arrows: false })).toBe(true);
    expect(isFiltered({ ...FILTER_START, hiddenDrawings: new Set(['S1']) })).toBe(true);
    expect(isFiltered({ ...FILTER_START })).toBe(false);
  });
});

describe('canvas filter: the choice per project copy', () => {
  const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown;

  it('comes back for the same copy (hiddenDrawings included) and each copy has its own', () => {
    const first = createEditorUi();
    const stop = attachCanvasFilterPersistence(first, 'copy-1');
    setCanvasFilter(first, { arrows: false, outline: false });
    toggleDrawings(first, 'S1');
    stop();
    expect((stored() as { v: number }).v).toBe(2);

    const again = createEditorUi();
    attachCanvasFilterPersistence(again, 'copy-1')();
    expect(again.canvasFilter.value).toEqual({
      containers: true,
      images: true,
      outline: false,
      names: true,
      arrows: false,
      hiddenDrawings: new Set(['S1']),
    });

    const other = createEditorUi();
    attachCanvasFilterPersistence(other, 'copy-2')();
    expect(other.canvasFilter.value).toEqual(FILTER_START);
  });

  it('a version 1 blob is ignored and overwritten on the next change', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        v: 1,
        copies: {
          'copy-1': {
            containers: true,
            images: false,
            outline: false,
            names: true,
            arrows: true,
            hiddenLayers: ['L1'],
          },
        },
      }),
    );
    const ui = createEditorUi();
    const stop = attachCanvasFilterPersistence(ui, 'copy-1');
    expect(ui.canvasFilter.value).toEqual(FILTER_START);
    setCanvasFilter(ui, { names: false });
    stop();
    const blob = stored() as { v: number; copies: Record<string, unknown> };
    expect(blob.v).toBe(2);
    expect(blob.copies['copy-1']).toEqual({
      containers: true,
      images: true,
      outline: true,
      names: false,
      arrows: true,
      hiddenDrawings: [],
    });
  });

  it('without copyId it only holds for the session: nothing is read or written', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ v: 2, copies: { '': { outline: false } } }),
    );
    const ui = createEditorUi();
    const stop = attachCanvasFilterPersistence(ui, undefined);
    expect(ui.canvasFilter.value).toEqual(FILTER_START);
    setCanvasFilter(ui, { arrows: false });
    stop();
    expect(stored()).toEqual({ v: 2, copies: { '': { outline: false } } });
  });

  it('a corrupted blob or one from another version becomes empty', () => {
    for (const text of ['{not json', JSON.stringify({ v: 9, copies: {} }), '[]']) {
      localStorage.setItem(KEY, text);
      const ui = createEditorUi();
      attachCanvasFilterPersistence(ui, 'copy-1')();
      expect(ui.canvasFilter.value).toEqual(FILTER_START);
    }
  });

  it('a copy with an invalid field is discarded, without spoiling the others', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        v: 2,
        copies: {
          bad: { containers: 'yes' },
          good: {
            containers: true,
            images: true,
            outline: false,
            names: true,
            arrows: true,
            hiddenDrawings: [],
          },
        },
      }),
    );
    const bad = createEditorUi();
    attachCanvasFilterPersistence(bad, 'bad')();
    expect(bad.canvasFilter.value).toEqual(FILTER_START);
    const good = createEditorUi();
    attachCanvasFilterPersistence(good, 'good')();
    expect(good.canvasFilter.value.outline).toBe(false);
  });

  it('keeps only the most recent copies', () => {
    for (let i = 0; i < 30; i++) {
      const ui = createEditorUi();
      const stop = attachCanvasFilterPersistence(ui, `c${i}`);
      setCanvasFilter(ui, { arrows: false });
      stop();
    }
    const copies = Object.keys((stored() as { copies: object }).copies);
    expect(copies.length).toBeLessThanOrEqual(20);
    expect(copies).toContain('c29');
    expect(copies).not.toContain('c0');
  });

  it('a failing localStorage breaks nothing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    const ui = createEditorUi();
    const stop = attachCanvasFilterPersistence(ui, 'copy-1');
    expect(() => setCanvasFilter(ui, { arrows: false })).not.toThrow();
    expect(ui.canvasFilter.value.arrows).toBe(false);
    expect(stop).not.toThrow();
  });
});

describe('canvas filter: wired to the editor', () => {
  it('the editor context restores and stores the choice of the project copy', async () => {
    const { createHarness } = await import('../components/harness');
    const { sampleProject } = await import('../model/fixtures');
    // The harness opens the `harness` copy: what is chosen in one opening comes back in the next.
    const first = createHarness(sampleProject());
    setCanvasFilter(first.ui, { arrows: false });
    toggleDrawings(first.ui, 'S1');
    first.context.stopCanvasFilter();
    const again = createHarness(sampleProject());
    expect(again.ui.canvasFilter.value.arrows).toBe(false);
    expect(again.ui.canvasFilter.value.hiddenDrawings).toEqual(new Set(['S1']));
    again.context.stopCanvasFilter();
  });
});
