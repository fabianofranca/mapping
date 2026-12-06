import { signal } from '@preact/signals';
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  setContainerDrawingMode,
  setProjectDrawingMode,
  type ComponentDrawings,
  type Project,
} from '../../src/model';
import { createEditorDerived } from '../../src/store/derived';
import { createProjectStore } from '../../src/store/history';
import { createEditorUi } from '../../src/store/ui';
import { textMeasurer } from '../../src/store/textMeasure';
import {
  DARK,
  LIGHT,
  viewCatalog,
  viewProject,
  withText,
} from '../support/viewDrawingFixtures';

const catalog = viewCatalog();

function setup(initial: Project) {
  const store = createProjectStore({ now: () => '2026-10-01T00:00:00.000Z' });
  store.load(initial);
  const ui = createEditorUi();
  const sources = { catalog: signal(catalog), fontsEpoch: signal(0) };
  const derived = createEditorDerived(store, ui, undefined, sources);
  return { store, ui, derived };
}

const fillOf = (drawings: ComponentDrawings, id: string): string =>
  JSON.stringify(drawings.get(id)?.root.fills[0]);

function screen(): Project {
  let p = viewProject();
  p = withText(p, catalog, 'T1', 'I1');
  p = withText(p, catalog, 'T2', 'I2');
  return p;
}

describe('derived.viewDrawingsOf: the person view and the project mode', () => {
  it('with no view, it is drawingsOf itself (the same Map)', () => {
    textMeasurer.value = approximateMeasurer;
    const { store, derived } = setup(screen());
    const p = store.committed.value as Project;
    expect(derived.viewDrawingsOf(p)).toBe(derived.drawingsOf(p));
  });

  it('a view equal to the project mode is also drawingsOf (zero extra work)', () => {
    textMeasurer.value = approximateMeasurer;
    const { store, ui, derived } = setup(screen());
    const p = store.committed.value as Project;
    ui.viewDrawingMode.value = { mode: { theme: 'light' }, lastAxis: 'theme' };
    expect(derived.viewDrawingsOf(p)).toBe(derived.drawingsOf(p));
  });

  it('with a dark view the drawing is dark while drawingsOf, the audit and the pending items keep light', () => {
    textMeasurer.value = approximateMeasurer;
    const { store, ui, derived } = setup(screen());
    const p = store.committed.value as Project;
    ui.viewDrawingMode.value = { mode: { theme: 'dark' }, lastAxis: 'theme' };
    expect(fillOf(derived.viewDrawingsOf(p), 'T1')).toContain(DARK);
    expect(fillOf(derived.drawingsOf(p), 'T1')).toContain(LIGHT);
    expect(fillOf(derived.componentScenes.value, 'T1')).toContain(LIGHT);
  });

  it('a container pin keeps its entry under the view', () => {
    textMeasurer.value = approximateMeasurer;
    const { store, ui, derived } = setup(
      setContainerDrawingMode(screen(), 'I1', { theme: 'light' }),
    );
    const p = store.committed.value as Project;
    ui.viewDrawingMode.value = { mode: { theme: 'dark' }, lastAxis: 'theme' };
    const drawings = derived.viewDrawingsOf(p);
    expect(fillOf(drawings, 'T1')).toContain(LIGHT);
    expect(fillOf(drawings, 'T2')).toContain(DARK);
  });

  it('switching back gives the light drawing and re-instantiates only the markings whose mode changed', () => {
    textMeasurer.value = approximateMeasurer;
    const { store, ui, derived } = setup(
      setContainerDrawingMode(screen(), 'I1', { theme: 'light' }),
    );
    const p = store.committed.value as Project;
    ui.viewDrawingMode.value = { mode: { theme: 'dark' }, lastAxis: 'theme' };
    const dark = derived.viewDrawingsOf(p);
    ui.viewDrawingMode.value = { mode: { theme: 'light' }, lastAxis: 'theme' };
    const light = derived.viewDrawingsOf(p);
    expect(light).toBe(derived.drawingsOf(p));
    ui.viewDrawingMode.value = { mode: { theme: 'dark' }, lastAxis: 'theme' };
    const again = derived.viewDrawingsOf(p);
    // T1 sits in the pinned container: its drawing never changed, so the same object comes back.
    expect(again.get('T1')).toBe(dark.get('T1'));
    expect(fillOf(again, 'T2')).toContain(DARK);
  });

  it('follows the project mode when the person has no view of that axis', () => {
    textMeasurer.value = approximateMeasurer;
    const { store, ui, derived } = setup(
      setProjectDrawingMode(screen(), { theme: 'dark' }),
    );
    const p = store.committed.value as Project;
    ui.viewDrawingMode.value = { mode: { contrast: 'high' }, lastAxis: 'contrast' };
    expect(fillOf(derived.viewDrawingsOf(p), 'T1')).toContain(DARK);
    expect(fillOf(derived.drawingsOf(p), 'T1')).toContain(DARK);
  });
});
