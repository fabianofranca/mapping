import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  VIEW_DRAWING_START,
  attachViewDrawingModePersistence,
  nextViewEntry,
  viewWithEntry,
  viewWithoutAxis,
  readViewDrawingMode,
  withViewDrawingMode,
  type ViewDrawingMode,
} from '../../src/store/viewDrawingMode';
import { setContainerDrawingMode, setProjectDrawingMode } from '../../src/model';
import { createEditorUi } from '../../src/store/ui';
import { viewProject } from '../support/viewDrawingFixtures';

const KEY = 'mapping.viewDrawingMode';

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

const view = (
  mode: Record<string, string>,
  lastAxis: string | null = null,
): ViewDrawingMode => ({ mode, lastAxis });

describe('the person view: state', () => {
  it('starts empty, on the shared start value', () => {
    const ui = createEditorUi();
    expect(ui.viewDrawingMode.value).toBe(VIEW_DRAWING_START);
    expect(VIEW_DRAWING_START).toEqual({ mode: {}, lastAxis: null });
  });
});

describe('withViewDrawingMode', () => {
  it('returns the same object with no view', () => {
    const p = viewProject();
    expect(withViewDrawingMode(p, VIEW_DRAWING_START)).toBe(p);
    expect(withViewDrawingMode(p, view({}, 'theme'))).toBe(p);
  });

  it("returns the same object with a view equal to the project's effective entry", () => {
    const p = viewProject();
    // No project mode: the first entry of the axis is the effective one.
    expect(withViewDrawingMode(p, view({ theme: 'light' }))).toBe(p);
    const dark = setProjectDrawingMode(p, { theme: 'dark' });
    expect(withViewDrawingMode(dark, view({ theme: 'dark' }))).toBe(dark);
  });

  it('is stable: the same inputs give the same object', () => {
    const p = viewProject();
    const v = view({ theme: 'dark' });
    const first = withViewDrawingMode(p, v);
    expect(first).not.toBe(p);
    expect(withViewDrawingMode(p, v)).toBe(first);
  });

  it('the view wins over the project, per axis', () => {
    const p = setProjectDrawingMode(viewProject(), { theme: 'light', contrast: 'high' });
    const shown = withViewDrawingMode(p, view({ theme: 'dark' }));
    expect(shown.drawingMode).toEqual({ theme: 'dark', contrast: 'high' });
  });

  it('a pin on a container wins over the view and containers are never changed', () => {
    let p = viewProject();
    p = setContainerDrawingMode(p, 'I1', { theme: 'light' });
    const shown = withViewDrawingMode(p, view({ theme: 'dark' }));
    expect(shown.containers).toBe(p.containers);
    expect(shown.drawingMode).toEqual({ theme: 'dark' });
    expect(shown.containers.find((c) => c.id === 'I1')?.drawingMode).toEqual({
      theme: 'light',
    });
  });

  it('leaves the rest of the project untouched', () => {
    const p = viewProject();
    const shown = withViewDrawingMode(p, view({ theme: 'dark' }));
    expect(shown.markings).toBe(p.markings);
    expect(shown.specializations).toBe(p.specializations);
  });

  it('passes a missing project through', () => {
    expect(withViewDrawingMode(null, view({ theme: 'dark' }))).toBeNull();
  });
});

describe('the sanitizing read (decision 14)', () => {
  it('drops an undeclared axis or entry', () => {
    const p = viewProject();
    expect(
      readViewDrawingMode(p, view({ theme: 'dark', shade: 'x', contrast: 'loud' })),
    ).toEqual({ theme: 'dark' });
  });

  it("drops an axis equal to the project's effective entry", () => {
    const p = setProjectDrawingMode(viewProject(), { theme: 'dark' });
    expect(readViewDrawingMode(p, view({ theme: 'dark', contrast: 'high' }))).toEqual({
      contrast: 'high',
    });
    // Without a project entry the first entry of the axis counts.
    expect(readViewDrawingMode(viewProject(), view({ contrast: 'normal' }))).toEqual({});
  });

  it('is the empty map for the start view and returns the same empty map', () => {
    const p = viewProject();
    expect(readViewDrawingMode(p, VIEW_DRAWING_START)).toEqual({});
  });

  it('a project with no declared axis reads nothing', () => {
    const none = { ...viewProject(), specializations: [] };
    expect(readViewDrawingMode(none, view({ theme: 'dark' }))).toEqual({});
    expect(withViewDrawingMode(none, view({ theme: 'dark' }))).toBe(none);
  });
});

describe('nextViewEntry (decision 19)', () => {
  it('moves to the next and to the previous entry of lastAxis, with wrap', () => {
    const p = viewProject();
    expect(nextViewEntry(p, view({}, 'theme'), 1)).toEqual({
      axis: 'theme',
      entry: 'dark',
    });
    expect(nextViewEntry(p, view({ theme: 'dark' }, 'theme'), 1)).toEqual({
      axis: 'theme',
      entry: 'light',
    });
    expect(nextViewEntry(p, view({}, 'theme'), -1)).toEqual({
      axis: 'theme',
      entry: 'dark',
    });
    expect(nextViewEntry(p, view({ theme: 'dark' }, 'theme'), -1)).toEqual({
      axis: 'theme',
      entry: 'light',
    });
  });

  it('starts from the project entry when the view has none', () => {
    const p = setProjectDrawingMode(viewProject(), { contrast: 'high' });
    expect(nextViewEntry(p, view({}, 'contrast'), 1)).toEqual({
      axis: 'contrast',
      entry: 'normal',
    });
  });

  it('uses the first axis when there is no lastAxis', () => {
    expect(nextViewEntry(viewProject(), VIEW_DRAWING_START, 1)).toEqual({
      axis: 'theme',
      entry: 'dark',
    });
  });

  it('uses the first axis when lastAxis is no longer declared', () => {
    expect(nextViewEntry(viewProject(), view({}, 'gone'), 1)).toEqual({
      axis: 'theme',
      entry: 'dark',
    });
  });

  it('does nothing without an axis of two or more entries', () => {
    const single = viewProject({
      axes: { theme: ['light'] },
      values: { bg: { $axis: 'theme', light: '#ffffff' } },
    });
    expect(nextViewEntry(single, VIEW_DRAWING_START, 1)).toBeNull();
    expect(
      nextViewEntry({ ...viewProject(), specializations: [] }, view({}), 1),
    ).toBeNull();
  });
});

describe('persistence per project copy (decision 12)', () => {
  const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null') as unknown;

  it('writes on a change and restores for the same copy', () => {
    const first = createEditorUi();
    const stop = attachViewDrawingModePersistence(first, 'copy-1');
    first.viewDrawingMode.value = view({ theme: 'dark' }, 'theme');
    stop();
    expect(stored()).toMatchObject({ v: 1 });

    const again = createEditorUi();
    attachViewDrawingModePersistence(again, 'copy-1')();
    expect(again.viewDrawingMode.value).toEqual(view({ theme: 'dark' }, 'theme'));

    const other = createEditorUi();
    attachViewDrawingModePersistence(other, 'copy-2')();
    expect(other.viewDrawingMode.value).toBe(VIEW_DRAWING_START);
  });

  it('writes nothing at attach time and nothing after the stop', () => {
    const ui = createEditorUi();
    const stop = attachViewDrawingModePersistence(ui, 'copy-1');
    expect(localStorage.getItem(KEY)).toBeNull();
    stop();
    ui.viewDrawingMode.value = view({ theme: 'dark' });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('keeps at most 20 copies, the most recent ones', () => {
    for (let i = 0; i < 25; i++) {
      const ui = createEditorUi();
      const stop = attachViewDrawingModePersistence(ui, `c${i}`);
      ui.viewDrawingMode.value = view({ theme: 'dark' });
      stop();
    }
    const blob = stored() as { copies: Record<string, unknown> };
    const keys = Object.keys(blob.copies);
    expect(keys).toHaveLength(20);
    expect(keys).toContain('c24');
    expect(keys).not.toContain('c0');
  });

  it('does nothing without a copyId', () => {
    const ui = createEditorUi();
    const stop = attachViewDrawingModePersistence(ui, undefined);
    ui.viewDrawingMode.value = view({ theme: 'dark' });
    stop();
    expect(localStorage.getItem(KEY)).toBeNull();
    const empty = createEditorUi();
    attachViewDrawingModePersistence(empty, '')();
    empty.viewDrawingMode.value = view({ theme: 'dark' });
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('survives a throwing localStorage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const ui = createEditorUi();
    const stop = attachViewDrawingModePersistence(ui, 'copy-1');
    expect(() => {
      ui.viewDrawingMode.value = view({ theme: 'dark' });
    }).not.toThrow();
    stop();
    expect(ui.viewDrawingMode.value.mode).toEqual({ theme: 'dark' });
  });

  it('ignores a corrupted or invalid blob and keeps the good copies', () => {
    localStorage.setItem(KEY, '{nope');
    const bad = createEditorUi();
    attachViewDrawingModePersistence(bad, 'copy-1')();
    expect(bad.viewDrawingMode.value).toBe(VIEW_DRAWING_START);

    localStorage.setItem(
      KEY,
      JSON.stringify({
        v: 1,
        copies: {
          bad: { mode: { theme: 3 }, lastAxis: null },
          good: { mode: { theme: 'dark' }, lastAxis: 'theme' },
        },
      }),
    );
    const one = createEditorUi();
    attachViewDrawingModePersistence(one, 'bad')();
    expect(one.viewDrawingMode.value).toBe(VIEW_DRAWING_START);
    const two = createEditorUi();
    attachViewDrawingModePersistence(two, 'good')();
    expect(two.viewDrawingMode.value).toEqual(view({ theme: 'dark' }, 'theme'));
  });
});

describe('viewWithEntry and viewWithoutAxis (stage #4347, VM2)', () => {
  it('picking the project entry clears the axis and keeps the others, lastAxis is the axis', () => {
    const p = viewProject();
    const next = viewWithEntry(
      p,
      view({ theme: 'dark', contrast: 'high' }),
      'theme',
      'light',
    );
    expect(next).toEqual({ mode: { contrast: 'high' }, lastAxis: 'theme' });
    const last = viewWithEntry(p, next, 'contrast', 'normal');
    expect(last.mode).toBe(VIEW_DRAWING_START.mode);
  });

  it('removing an axis the view does not hold returns the same object, even for an inherited name', () => {
    const held = view({ theme: 'dark' }, 'theme');
    expect(viewWithoutAxis(held, 'contrast')).toBe(held);
    expect(viewWithoutAxis(held, 'constructor')).toBe(held);
    expect(viewWithoutAxis(held, 'toString')).toBe(held);
    expect(viewWithoutAxis(held, 'theme')).toEqual({ mode: {}, lastAxis: 'theme' });
  });
});
