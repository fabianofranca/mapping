import { cleanup, render, screen, waitFor, within } from '@testing-library/preact';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../src/i18n';
import { signal } from '@preact/signals';
import { annotationsOf, roleLabelOf, typeName } from '../../src/model';
import { locale } from '../../src/store/settings';
import { LAYER_ADD_REQUEST_TTL } from '../../src/store/ui';
import { AnnotationsPanel } from '../../src/ui/AnnotationsPanel';
import { EditorContext } from '../../src/ui/EditorContext';
import { LayerMarkerPopover } from '../../src/ui/LayerMarkerPopover';
import { annotationSummary } from '../../src/ui/typedText';
import { addChild, roleProject, withRoles } from '../model/roleFixtures';
import { layerOf } from '../model/specFixtures';
import { createHarness, type Harness } from './harness';

// The layer marker's popover (stage #5127, LM6, decisions 17, 33 and 34): the items of a layer on one marking, a row
// opens one in Details, the add button only in Edit.

beforeEach(() => {
  locale.value = 'en-US';
});
afterEach(cleanup);

const BOX = { x: 300, y: 200, width: 120, height: 80 };

function setup(options: { editing?: boolean; readOnly?: boolean } = {}) {
  let p = roleProject(withRoles);
  p = addChild(p, 'C1', 'A1', 'click');
  p = addChild(p, 'C2', 'A2', 'hold');
  const harness = createHarness(p, options.readOnly ?? false, {
    editing: options.editing ?? true,
  });
  const layerId = layerOf(p, 's', 'eventos');
  harness.ui.layerMarkerPopover.value = {
    markingId: 'M1',
    layerIds: [layerId],
    box: BOX,
  };
  const view = render(
    <EditorContext.Provider value={harness.context}>
      <LayerMarkerPopover />
    </EditorContext.Provider>,
  );
  return { harness, layerId, project: p, view, user: userEvent.setup() };
}

function rowText(h: Harness, id: string): string {
  const p = h.project();
  const a = p.annotations.find((x) => x.id === id)!;
  return [roleLabelOf(p, a), typeName(p, a), annotationSummary(p, a)]
    .filter((s) => s)
    .join(' · ');
}

describe('LayerMarkerPopover', () => {
  it('shows the layer name and the count, then one row per item with role, type and summary', () => {
    const { harness, layerId } = setup();
    const p = harness.project();
    const layer = p.layers.find((l) => l.id === layerId)!;
    const panel = screen.getByRole('dialog');
    expect(within(panel).getByText(layer.name)).toBeTruthy();
    expect(
      within(panel).getByText(t('layerMarker.popover.count', { count: 2 })),
    ).toBeTruthy();
    const rows = within(panel).getAllByRole('button', { name: /·/ });
    expect(rows.map((r) => r.textContent)).toEqual([
      rowText(harness, 'C1'),
      rowText(harness, 'C2'),
    ]);
    expect(rows[0]?.textContent).toMatch(/^Clique · /);
    expect(rows[1]?.textContent).toMatch(/^Pressionar · /);
  });

  it('a row selects the marking, opens Details on that annotation and closes', async () => {
    const { harness, user } = setup();
    await user.click(screen.getAllByRole('button', { name: /Pressionar/ })[0]!);
    expect(harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M1' });
    expect(harness.ui.focusAnnotation.value).toBe('C2');
    expect(harness.ui.layerMarkerPopover.value).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('the add button names the layer, selects the marking and asks Details to add', async () => {
    const { harness, layerId, user } = setup();
    const layer = harness.project().layers.find((l) => l.id === layerId)!;
    await user.click(
      screen.getByRole('button', {
        name: t('layerMarker.popover.add', { layer: layer.name }),
      }),
    );
    expect(harness.ui.selection.value).toEqual({ kind: 'marking', id: 'M1' });
    expect(harness.ui.pendingLayerAdd.value).toEqual({
      markingId: 'M1',
      layerId,
      at: expect.any(Number),
    });
    expect(harness.ui.layerMarkerPopover.value).toBeNull();
  });

  it.each([
    ['View', { editing: false }],
    ['a read-only project', { readOnly: true }],
  ])('has no add button in %s', (_name, options) => {
    setup(options);
    expect(screen.queryByRole('button', { name: /^Add to/ })).toBeNull();
    expect(screen.getAllByRole('button', { name: /·/ })).toHaveLength(2);
  });

  it('has no add button in a review', () => {
    const { harness } = setup();
    cleanup();
    const reviewing = {
      ...harness.context,
      review: { ...harness.context.review, proposalId: signal<string | null>('p1') },
    };
    render(
      <EditorContext.Provider value={reviewing}>
        <LayerMarkerPopover />
      </EditorContext.Provider>,
    );
    expect(screen.queryByRole('button', { name: /^Add to/ })).toBeNull();
  });

  it('Esc closes and gives the focus back to the canvas', async () => {
    const canvas = document.createElement('div');
    canvas.dataset.canvasArea = '';
    canvas.tabIndex = 0;
    document.body.append(canvas);
    const { harness, user } = setup();
    await user.keyboard('{Escape}');
    expect(harness.ui.layerMarkerPopover.value).toBeNull();
    expect(document.activeElement).toBe(canvas);
    canvas.remove();
  });

  it('focus enters on open, the arrows move between rows and Enter opens one', async () => {
    const { harness, user } = setup();
    const rows = screen.getAllByRole('button');
    expect(document.activeElement).toBe(rows[0]);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(rows[1]);
    await user.keyboard('{Enter}');
    expect(harness.ui.focusAnnotation.value).toBe('C2');
  });

  it('closes on a click outside and on a change of mode', async () => {
    const { harness, layerId, user } = setup();
    harness.ui.editing.value = false;
    await waitFor(() => expect(harness.ui.layerMarkerPopover.value).toBeNull());
    harness.ui.layerMarkerPopover.value = {
      markingId: 'M1',
      layerIds: [layerId],
      box: BOX,
    };
    await screen.findByRole('dialog');
    await user.click(document.body);
    expect(harness.ui.layerMarkerPopover.value).toBeNull();
  });

  it('closes when the layers listed have no item on the marking any more', async () => {
    const { harness } = setup();
    harness.actions.removeAnnotation('C1');
    harness.actions.removeAnnotation('C2');
    await waitFor(() => expect(harness.ui.layerMarkerPopover.value).toBeNull());
  });

  it('closes on a window resize', async () => {
    const { harness } = setup();
    globalThis.dispatchEvent(new Event('resize'));
    await waitFor(() => expect(harness.ui.layerMarkerPopover.value).toBeNull());
  });

  it('closes when the marking leaves the drawn project', async () => {
    const { harness } = setup();
    harness.ui.layerMarkerPopover.value = { markingId: 'GONE', layerIds: [], box: BOX };
    await waitFor(() => expect(harness.ui.layerMarkerPopover.value).toBeNull());
  });

  it('sits to the right of the marking, to the left without room, never over it', () => {
    const { view } = setup();
    const panel = view.container.querySelector<HTMLElement>('.layer-marker-popover')!;
    // The jsdom layout has no size: only the side the placement picks is read.
    expect(panel.dataset.side).toBe('right');
    expect(parseFloat(panel.style.left)).toBeGreaterThanOrEqual(BOX.x + BOX.width);
    cleanup();
    const owners = roleProject(withRoles);
    const h = createHarness(owners);
    const wide = globalThis.innerWidth;
    h.ui.layerMarkerPopover.value = {
      markingId: 'M1',
      layerIds: [layerOf(owners, 's', 'componentes')],
      box: { x: wide - 150, y: 10, width: 140, height: 40 },
    };
    const again = render(
      <EditorContext.Provider value={h.context}>
        <LayerMarkerPopover />
      </EditorContext.Provider>,
    );
    const left = again.container.querySelector<HTMLElement>('.layer-marker-popover')!;
    expect(left.dataset.side).toBe('left');
  });
});

describe('the add flow of Details with a layer chosen', () => {
  it('opens the type step of a specialization layer', async () => {
    const p = roleProject(withRoles);
    const harness = createHarness(p);
    const layerId = layerOf(p, 's', 'eventos');
    harness.ui.pendingLayerAdd.value = {
      markingId: 'M1',
      layerId,
      at: performance.now(),
    };
    render(
      <EditorContext.Provider value={harness.context}>
        <AnnotationsPanel
          project={p}
          marking={p.markings.find((m) => m.id === 'M1')!}
          readOnly={false}
          onGoToAnnotation={vi.fn()}
          focusAnnotation={null}
          onFocusDone={vi.fn()}
        />
      </EditorContext.Provider>,
    );
    await screen.findByRole('dialog');
    expect(harness.ui.pendingLayerAdd.value).toBeNull();
  });

  it('ignores a request nobody acted on in time', async () => {
    const p = roleProject(withRoles);
    const harness = createHarness(p);
    harness.ui.pendingLayerAdd.value = {
      markingId: 'M1',
      layerId: layerOf(p, 's', 'eventos'),
      at: performance.now() - LAYER_ADD_REQUEST_TTL - 1,
    };
    render(
      <EditorContext.Provider value={harness.context}>
        <AnnotationsPanel
          project={p}
          marking={p.markings.find((m) => m.id === 'M1')!}
          readOnly={false}
          onGoToAnnotation={vi.fn()}
          focusAnnotation={null}
          onFocusDone={vi.fn()}
        />
      </EditorContext.Provider>,
    );
    await waitFor(() => expect(harness.ui.pendingLayerAdd.value).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('creates the annotation of a free layer', async () => {
    const p = roleProject(withRoles);
    const harness = createHarness(p);
    const free = harness.project().layers.find((l) => !l.spec);
    if (!free) return;
    harness.ui.pendingLayerAdd.value = {
      markingId: 'M1',
      layerId: free.id,
      at: performance.now(),
    };
    const before = annotationsOf(p, 'M1', free.id).length;
    render(
      <EditorContext.Provider value={harness.context}>
        <AnnotationsPanel
          project={p}
          marking={p.markings.find((m) => m.id === 'M1')!}
          readOnly={false}
          onGoToAnnotation={vi.fn()}
          focusAnnotation={null}
          onFocusDone={vi.fn()}
        />
      </EditorContext.Provider>,
    );
    await waitFor(() =>
      expect(annotationsOf(harness.project(), 'M1', free.id).length).toBe(before + 1),
    );
  });
});
