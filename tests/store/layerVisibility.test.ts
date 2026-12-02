import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { addLayer, addPerspective, type Project } from '../../src/model';
import { createEditorContextValue } from '../../src/ui/EditorContext';
import { canvasProject } from '../canvas/harness';
import { openHarness } from './proposalHarness';
import { viewOf } from './perspectiveHarness';
import type { OpenProject } from '../../src/app/controller';

// Layer visibility (stage #956, CE2; stage #3180, L2): the interface's `ui.hiddenLayers`, the same
// in every perspective. Opening a perspective does not change which layers are hidden.

function projectWithView(): Project {
  let p = addLayer(canvasProject(), { id: 'L2', name: 'Painting', color: '#00AA00' });
  p = addPerspective(p, viewOf(p, { root: 'I2', at: { x: 0, y: 2000 } }));
  return p;
}

beforeEach(() => localStorage.clear());
afterEach(() => localStorage.clear());

async function setup() {
  const harness = await openHarness({ project: projectWithView(), proposals: [] });
  const { session } = harness;
  const editor = createEditorContextValue({ session } as unknown as OpenProject);
  const visible = () => editor.derived.visibleLayers.value.map((l) => l.id);
  return { session, editor, visible };
}

describe('layer visibility', () => {
  it('hidden() is ui.hiddenLayers.value, with or without a perspective open', async () => {
    const { session, editor } = await setup();
    expect(editor.layers.hidden()).toBe(editor.ui.hiddenLayers.value);
    editor.layers.toggle('L1');
    expect(editor.layers.hidden()).toBe(editor.ui.hiddenLayers.value);
    expect(editor.layers.hidden().has('L1')).toBe(true);
    session.perspective.open('V');
    expect(editor.layers.hidden()).toBe(editor.ui.hiddenLayers.value);
    expect(editor.layers.hidden().has('L1')).toBe(true);
    editor.review.dispose();
  });

  it('opening and closing a perspective does not change the hidden layers', async () => {
    const { session, editor, visible } = await setup();
    editor.layers.toggle('L2');
    const before = [...editor.ui.hiddenLayers.value];
    expect(visible()).toEqual(['L1']);
    session.perspective.open('V');
    expect([...editor.ui.hiddenLayers.value]).toEqual(before);
    expect(visible()).toEqual(['L1']);
    session.perspective.open(null);
    expect([...editor.ui.hiddenLayers.value]).toEqual(before);
    expect(visible()).toEqual(['L1']);
    editor.review.dispose();
  });

  it('toggling, showing and showing all touch ui.hiddenLayers and not the project', async () => {
    const { session, editor } = await setup();
    session.perspective.open('V');
    editor.layers.toggle('L2');
    expect([...editor.ui.hiddenLayers.value]).toEqual(['L2']);
    editor.layers.show('L2');
    expect(editor.ui.hiddenLayers.value.size).toBe(0);
    editor.layers.toggle('L1');
    editor.layers.showAll();
    expect(editor.ui.hiddenLayers.value.size).toBe(0);
    expect(session.store.canUndo.value).toBe(false);
    editor.review.dispose();
  });
});
