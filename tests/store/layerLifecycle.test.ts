import { describe, expect, it } from 'vitest';
import { addLayer, proposalFilePath, serializeProposal } from '../../src/model';
import { createProjectStore } from '../../src/store/history';
import { createProjectActions } from '../../src/store/project';
import { NOW, sampleProject } from '../model/fixtures';
import { openHarness } from './proposalHarness';
import { changeOf, propose } from '../model/proposalFixtures';
import { addAnnotation, createMarking } from '../../src/model';

function setup(
  prepare: (p: ReturnType<typeof sampleProject>) => ReturnType<typeof sampleProject> = (
    p,
  ) => p,
) {
  const store = createProjectStore({ now: () => NOW });
  let seq = 0;
  const actions = createProjectActions(store, { newId: () => `n${++seq}` });
  store.load(prepare(sampleProject()));
  return { store, actions };
}

const project = (store: ReturnType<typeof createProjectStore>) => {
  const p = store.project.peek();
  if (!p) throw new Error('no project');
  return p;
};

/** `sampleProject` plus a free layer `LX` whose only annotation is `AX` on `M4`. */
const withLayerX = (p: ReturnType<typeof sampleProject>) =>
  addAnnotation(addLayer(p, { id: 'LX', name: 'Extra', color: '#43A047' }), {
    id: 'AX',
    markingId: 'M4',
    layerId: 'LX',
  });

describe('store: free layers leave with their last annotation', () => {
  it('deleting the last annotation of a free layer is one entry that removes the layer; undo and redo move both', () => {
    const { store, actions } = setup(withLayerX);
    expect(actions.removeAnnotation('AX')).toEqual({ ok: true, value: undefined });
    expect(project(store).layers.map((l) => l.id)).toEqual(['L1', 'L2']);
    expect(project(store).annotations.some((a) => a.id === 'AX')).toBe(false);

    expect(store.undo()).toBe(true);
    expect(project(store).layers.map((l) => l.id)).toContain('LX');
    expect(project(store).annotations.some((a) => a.id === 'AX')).toBe(true);
    expect(store.canUndo.value).toBe(false);

    expect(store.redo()).toBe(true);
    expect(project(store).layers.map((l) => l.id)).not.toContain('LX');
    expect(project(store).annotations.some((a) => a.id === 'AX')).toBe(false);
  });

  it('deleting a marking whose annotation is the last of a free layer drops the layer in the same entry', () => {
    const { store, actions } = setup(withLayerX);
    expect(actions.removeMarking('M4').ok).toBe(true);
    expect(project(store).layers.map((l) => l.id)).not.toContain('LX');
    expect(store.undo()).toBe(true);
    expect(project(store).layers.map((l) => l.id)).toContain('LX');
    expect(store.canUndo.value).toBe(false);
  });

  it('an operation that only adds an empty free layer makes no entry', () => {
    const { store } = setup();
    const before = project(store);
    const revision = store.revision.value;
    store.apply((p) => addLayer(p, { id: 'LE', name: 'Empty', color: '#43A047' }));
    expect(project(store)).toBe(before);
    expect(store.canUndo.value).toBe(false);
    expect(store.revision.value).toBe(revision);
  });

  it('a free layer already empty before an unrelated operation stays', () => {
    const { store, actions } = setup((p) =>
      addLayer(p, { id: 'LE', name: 'Empty', color: '#43A047' }),
    );
    expect(actions.renameLayer('L1', 'Other').ok).toBe(true);
    expect(project(store).layers.map((l) => l.id)).toContain('LE');
    expect(store.canUndo.value).toBe(true);
  });

  it('a proposal apply that accepts a layer without its annotation leaves no layer', async () => {
    const base = sampleProject();
    const after = addLayer(base, { id: 'LN', name: 'New', color: '#43A047' });
    const proposal = propose(base, after);
    const h = await openHarness({ proposals: [proposal] });
    h.review.open('P1');
    await h.review.decide({ level: 'proposal', id: null }, 'accepted');
    const result = await h.review.apply();
    expect(result?.ok).toBe(true);
    expect(h.session.store.project.peek()?.layers.map((l) => l.id)).not.toContain('LN');
    expect(changeOf(proposal, 'layer', 'LN')).toBeDefined();
  });

  it('a review apply that makes no entry leaves the older entry and the project alone', async () => {
    const h = await openHarness({ skipProposals: true });
    expect(h.session.store.apply((p) => addMarkingless(p)).ok).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 20)); // the autosave settles
    const older = h.session.store.project.peek();
    if (!older) throw new Error('no project');
    const after = addLayer(older, { id: 'LN', name: 'New', color: '#43A047' });
    h.root.put(proposalFilePath('P1'), serializeProposal(propose(older, after)));
    await h.session.proposals.scan();
    h.review.open('P1');
    await h.review.decide({ level: 'proposal', id: null }, 'accepted');
    expect(await h.review.apply()).toMatchObject({ ok: true });
    expect(h.session.store.project.peek()).toBe(older);
  });
});

function addMarkingless(p: ReturnType<typeof sampleProject>) {
  return createMarking(p, {
    id: 'MZ',
    containerId: 'I2',
    rect: { x: 500, y: 500, width: 50, height: 50 },
  });
}

describe('store: addLayerWithAnnotation', () => {
  it('is one entry, returns the annotation id and puts the layer at the end', () => {
    const { store, actions } = setup();
    const result = actions.addLayerWithAnnotation('M4', 'Notes', '#43A047');
    expect(result).toEqual({ ok: true, value: 'n2' });
    const p = project(store);
    expect(p.layers.at(-1)).toMatchObject({ id: 'n1', name: 'Notes', color: '#43A047' });
    const a = p.annotations.find((x) => x.id === 'n2');
    expect(a).toMatchObject({ layerId: 'n1', markingId: 'M4', name: null });
    expect(a?.entries).toEqual([]);
    expect(store.undo()).toBe(true);
    expect(store.canUndo.value).toBe(false);
    expect(project(store).layers.map((l) => l.id)).not.toContain('n1');
  });

  it('refuses an empty name and a bad color without an entry', () => {
    const { store, actions } = setup();
    expect(actions.addLayerWithAnnotation('M4', '  ', '#43A047')).toEqual({
      ok: false,
      error: 'invalid-name',
    });
    expect(actions.addLayerWithAnnotation('M4', 'Notes', 'red')).toEqual({
      ok: false,
      error: 'invalid-color',
    });
    expect(store.canUndo.value).toBe(false);
  });

  it('works on an arrow too', () => {
    const { store, actions } = setup();
    const arrow = actions.addArrow('M1', 'M2');
    if (!arrow.ok) throw new Error(arrow.error);
    const result = actions.addLayerWithAnnotation(arrow.value, 'Notes', '#43A047');
    expect(result.ok).toBe(true);
    const p = project(store);
    expect(p.annotations.find((a) => a.layerId === p.layers.at(-1)?.id)?.markingId).toBe(
      arrow.value,
    );
  });
});

describe('store: free layer icon', () => {
  it('setLayerIcon is one undo entry; undo and redo move the icon', () => {
    const { store, actions } = setup((p) =>
      addLayer(p, { id: 'LI', name: 'Icon', color: '#43A047' }),
    );
    const icon = { pack: 'pk', name: 'flag' };
    expect(actions.setLayerIcon('LI', icon).ok).toBe(true);
    expect(project(store).layers.find((l) => l.id === 'LI')?.icon).toEqual(icon);
    store.undo();
    expect(project(store).layers.find((l) => l.id === 'LI')?.icon).toBeUndefined();
    store.redo();
    expect(project(store).layers.find((l) => l.id === 'LI')?.icon).toEqual(icon);
    expect(actions.setLayerIcon('LI', null).ok).toBe(true);
    expect(project(store).layers.find((l) => l.id === 'LI')?.icon).toBeUndefined();
  });

  it('an unknown layer refuses an icon and makes no entry', () => {
    const { store, actions } = setup();
    expect(actions.setLayerIcon('nope', { pack: 'pk', name: 'flag' }).ok).toBe(false);
    expect(store.canUndo.value).toBe(false);
  });
});
