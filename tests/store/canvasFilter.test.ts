import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FILTER_START,
  attachCanvasFilterPersistence,
  isFiltered,
  setCanvasFilter,
  toggleDrawings,
  toggleMarkers,
} from '../../src/store/canvasFilter';
import { createEditorUi } from '../../src/store/ui';

const KEY = 'mapping.viewShow';

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('canvas filter: state', () => {
  const FLAGS = ['containers', 'markings', 'arrows', 'comments', 'notices'] as const;

  it('starts with everything checked', () => {
    const ui = createEditorUi();
    expect(ui.canvasFilter.value).toEqual({
      containers: true,
      markings: true,
      arrows: true,
      comments: true,
      notices: true,
      hiddenDrawings: new Set(),
      hiddenMarkers: new Set(),
    });
    expect(ui.canvasFilter.value).toBe(FILTER_START);
    expect(isFiltered(FILTER_START)).toBe(false);
  });

  it('there is no view mode signal nor comment pins signal any more', () => {
    expect('viewMode' in createEditorUi()).toBe(false);
    expect('commentPins' in createEditorUi()).toBe(false);
  });

  it('setCanvasFilter changes only the given flags', () => {
    const ui = createEditorUi();
    for (const key of FLAGS) {
      const before = ui.canvasFilter.value;
      setCanvasFilter(ui, { [key]: !before[key] });
      expect(ui.canvasFilter.value[key]).toBe(!before[key]);
      for (const other of FLAGS) {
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

  it('hiddenMarkers stores the unchecked layers, so a new layer starts checked', () => {
    const ui = createEditorUi();
    toggleMarkers(ui, 'L1');
    expect(ui.canvasFilter.value.hiddenMarkers).toEqual(new Set(['L1']));
    toggleMarkers(ui, 'L2');
    toggleMarkers(ui, 'L1');
    expect(ui.canvasFilter.value.hiddenMarkers).toEqual(new Set(['L2']));
    // Drawings are untouched.
    expect(ui.canvasFilter.value.hiddenDrawings.size).toBe(0);
  });

  it('isFiltered is true when a flag is off, a specialization is unchecked or a marker is unchecked', () => {
    for (const key of FLAGS) {
      expect(isFiltered({ ...FILTER_START, [key]: false }), key).toBe(true);
    }
    expect(isFiltered({ ...FILTER_START, hiddenDrawings: new Set(['S1']) })).toBe(true);
    expect(isFiltered({ ...FILTER_START, hiddenMarkers: new Set(['L1']) })).toBe(true);
    expect(isFiltered({ ...FILTER_START })).toBe(false);
  });
});

describe('canvas filter: the choice per project copy', () => {
  const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown;

  it('comes back for the same copy (hiddenDrawings included) and each copy has its own', () => {
    const first = createEditorUi();
    const stop = attachCanvasFilterPersistence(first, 'copy-1');
    setCanvasFilter(first, { arrows: false, markings: false, comments: false });
    toggleDrawings(first, 'S1');
    toggleMarkers(first, 'L1');
    stop();
    expect((stored() as { v: number }).v).toBe(3);

    const again = createEditorUi();
    attachCanvasFilterPersistence(again, 'copy-1')();
    expect(again.canvasFilter.value).toEqual({
      containers: true,
      markings: false,
      arrows: false,
      comments: false,
      notices: true,
      hiddenDrawings: new Set(['S1']),
      hiddenMarkers: new Set(['L1']),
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
    setCanvasFilter(ui, { markings: false });
    stop();
    const blob = stored() as { v: number; copies: Record<string, unknown> };
    expect(blob.v).toBe(3);
    expect(blob.copies['copy-1']).toEqual({
      containers: true,
      markings: false,
      arrows: true,
      comments: true,
      notices: true,
      hiddenDrawings: [],
      hiddenMarkers: [],
    });
  });

  describe('a version 2 copy is read as decision 27 says', () => {
    const v2 = (patch: Record<string, unknown>) =>
      localStorage.setItem(
        KEY,
        JSON.stringify({
          v: 2,
          copies: {
            'copy-1': {
              containers: true,
              images: true,
              outline: true,
              names: true,
              arrows: true,
              hiddenDrawings: [],
              ...patch,
            },
          },
        }),
      );
    const read = () => {
      const ui = createEditorUi();
      attachCanvasFilterPersistence(ui, 'copy-1')();
      return ui.canvasFilter.value;
    };

    it('containers = containers or images', () => {
      v2({ containers: false, images: true });
      expect(read().containers).toBe(true);
      v2({ containers: true, images: false });
      expect(read().containers).toBe(true);
      v2({ containers: false, images: false });
      expect(read().containers).toBe(false);
    });

    it('markings = outline or names', () => {
      v2({ outline: false, names: true });
      expect(read().markings).toBe(true);
      v2({ outline: true, names: false });
      expect(read().markings).toBe(true);
      v2({ outline: false, names: false });
      expect(read().markings).toBe(false);
    });

    it('arrows and hiddenDrawings stay; notices and comments are checked, hiddenMarkers is empty', () => {
      v2({ arrows: false, hiddenDrawings: ['S1'] });
      expect(read()).toEqual({
        containers: true,
        markings: true,
        arrows: false,
        comments: true,
        notices: true,
        hiddenDrawings: new Set(['S1']),
        hiddenMarkers: new Set(),
      });
    });

    it('the next change writes it back as version 3', () => {
      v2({ outline: false, names: false });
      const ui = createEditorUi();
      const stop = attachCanvasFilterPersistence(ui, 'copy-1');
      setCanvasFilter(ui, { arrows: false });
      stop();
      expect((stored() as { v: number }).v).toBe(3);
    });
  });

  it('without copyId it only holds for the session: nothing is read or written', () => {
    localStorage.setItem(
      KEY,
      JSON.stringify({ v: 2, copies: { '': { markings: false } } }),
    );
    const ui = createEditorUi();
    const stop = attachCanvasFilterPersistence(ui, undefined);
    expect(ui.canvasFilter.value).toEqual(FILTER_START);
    setCanvasFilter(ui, { arrows: false });
    stop();
    expect(stored()).toEqual({ v: 2, copies: { '': { markings: false } } });
  });

  it('a corrupted blob or one from another version becomes empty', () => {
    for (const text of [
      '{not json',
      JSON.stringify({ v: 9, copies: {} }),
      JSON.stringify({ v: 1, copies: {} }),
      '[]',
    ]) {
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
        v: 3,
        copies: {
          bad: { containers: 'yes' },
          good: {
            containers: true,
            markings: false,
            arrows: true,
            comments: true,
            notices: true,
            hiddenDrawings: [],
            hiddenMarkers: [],
          },
        },
      }),
    );
    const bad = createEditorUi();
    attachCanvasFilterPersistence(bad, 'bad')();
    expect(bad.canvasFilter.value).toEqual(FILTER_START);
    const good = createEditorUi();
    attachCanvasFilterPersistence(good, 'good')();
    expect(good.canvasFilter.value.markings).toBe(false);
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
