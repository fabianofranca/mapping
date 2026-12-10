import { signal } from '@preact/signals';
import { describe, expect, it } from 'vitest';
import {
  approximateMeasurer,
  layoutTrees,
  NO_FILTERS,
  setFieldValue,
  setMarkingRect,
  type ComponentCatalog,
  type Project,
  type Proposal,
  type Rect,
} from '../../src/model';
import type { PeopleLookup } from '../../src/model/mentions';
import { propose } from '../model/proposalFixtures';
import { createReviewDerived, type ReviewView } from '../../src/store/derived';
import { createProjectStore, type ProjectStore } from '../../src/store/history';
import { createLayoutHook } from '../../src/store/layoutHook';
import { createProjectActions } from '../../src/store/project';
import { addCard, peopleLibrary } from '../support/peopleMentionsLibrary';
import {
  addSized,
  libraryWith,
  rectOf,
  sizeBase,
  sizeCatalog,
} from '../support/materializedSizeLibrary';

// The continuous layout in the store (stage #3136, MZ2, decision 10): every operation, and every gesture
// preview, leaves each touched materialized tree at its materialization, in the same undo entry. Load, undo and
// redo lay out nothing.

const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});
const LONG = 'A much longer label that makes its box and its sibling move';

/** A laid-out `box` with two labels, a `bar` loose at x 40 and a `sized`; the images are 1000 × 800. */
function laidProject(): Project {
  let p = addSized(
    { catalog: sizeCatalog, base: sizeBase },
    sizeBase,
    'B',
    'box',
    r(20, 20, 10, 10),
  );
  const lib = { catalog: sizeCatalog, base: sizeBase };
  p = addSized(lib, p, 'L1', 'label', r(28, 28, 5, 5), { parentId: 'B' });
  p = addSized(lib, p, 'L2', 'label', r(40, 28, 5, 5), { parentId: 'B' });
  p = addSized(lib, p, 'BAR', 'bar', r(40, 300, 10, 10));
  return layoutTrees(p, sizeCatalog, approximateMeasurer).project;
}

function setup(initial: Project = laidProject(), withHook = true) {
  const store = createProjectStore({
    now: () => '2026-11-29T00:00:00.000Z',
    ...(withHook
      ? {
          layout: createLayoutHook({
            catalog: () => sizeCatalog,
            measure: () => approximateMeasurer,
          }),
        }
      : {}),
  });
  let n = 0;
  const actions = createProjectActions(store, {
    newId: () => `N${++n}`,
    components: () => sizeCatalog,
    measure: () => approximateMeasurer,
  });
  store.load(initial);
  return { store, actions };
}

const current = (store: ProjectStore): Project => store.project.value as Project;

function undoDepth(store: ProjectStore): number {
  let depth = 0;
  while (store.undo()) depth++;
  for (let i = 0; i < depth; i++) store.redo();
  return depth;
}

describe('the store lays out after every operation', () => {
  it('a value edit lays out its tree in the same entry, and one undo restores every rectangle', () => {
    const { store, actions } = setup();
    const before = current(store);
    expect(actions.setFieldValue('A_L1', 'text', LONG).ok).toBe(true);
    const after = current(store);
    expect(rectOf(after, 'L1').width).toBeGreaterThan(rectOf(before, 'L1').width);
    expect(rectOf(after, 'B').width).toBeGreaterThan(rectOf(before, 'B').width);
    expect(rectOf(after, 'L2').x).toBe(
      rectOf(after, 'L1').x + rectOf(after, 'L1').width + 8,
    );
    expect(undoDepth(store)).toBe(1);
    store.undo();
    for (const id of ['B', 'L1', 'L2', 'BAR'])
      expect(rectOf(current(store), id)).toEqual(rectOf(before, id));
  });

  it('without the hook, a value edit leaves every rectangle where it was', () => {
    const { store, actions } = setup(laidProject(), false);
    const before = current(store);
    actions.setFieldValue('A_L1', 'text', LONG);
    expect(rectOf(current(store), 'L1')).toEqual(rectOf(before, 'L1'));
    expect(rectOf(current(store), 'B')).toEqual(rectOf(before, 'B'));
  });

  it('a move gesture of the bar makes one entry, and the preview already shows the new width', () => {
    const { store, actions } = setup();
    const before = current(store);
    expect(rectOf(before, 'BAR').width).toBe(960);
    store.beginGesture();
    actions.previewMarkingMove('BAR', 100, 0);
    expect(rectOf(current(store), 'BAR')).toMatchObject({ x: 140, width: 860 });
    actions.previewMarkingMove('BAR', 200, 0);
    expect(rectOf(current(store), 'BAR')).toMatchObject({ x: 240, width: 760 });
    expect(actions.finishMarkingMove('BAR', 200, 0).ok).toBe(true);
    store.commitGesture();
    expect(rectOf(current(store), 'BAR')).toMatchObject({ x: 240, width: 760 });
    expect(undoDepth(store)).toBe(1);
    store.undo();
    expect(rectOf(current(store), 'BAR')).toEqual(rectOf(before, 'BAR'));
  });

  it('typing X for a fill bar moves it right and the width follows the room, in one entry (CL1 8.1)', () => {
    const { store, actions } = setup();
    const before = current(store);
    expect(rectOf(before, 'BAR')).toMatchObject({ x: 40, width: 960 });
    expect(actions.adjustMarkingRect('BAR', 'x', 100).ok).toBe(true);
    expect(rectOf(current(store), 'BAR')).toMatchObject({ x: 100, width: 900 });
    expect(undoDepth(store)).toBe(1);
    store.undo();
    expect(rectOf(current(store), 'BAR')).toEqual(rectOf(before, 'BAR'));
  });

  it('a move through an action (not a gesture) of the bar stays in its container with the new width', () => {
    const { store, actions } = setup();
    const before = current(store);
    expect(actions.moveMarking('BAR', 300, 0).ok).toBe(true);
    const moved = current(store).markings.find((m) => m.id === 'BAR')!;
    expect(moved.containerId).toBe(
      before.markings.find((m) => m.id === 'BAR')!.containerId,
    );
    expect(moved.rect).toMatchObject({ x: 340, width: 660 });
    expect(undoDepth(store)).toBe(1);
  });

  it('a non-geometry action on a project with materialized markings is one entry and moves nothing', () => {
    const { store, actions } = setup();
    const before = current(store);
    expect(actions.renameMarking('BAR', 'Progress').ok).toBe(true);
    const after = current(store);
    expect(after.markings.map((m) => [m.id, m.containerId, m.rect])).toEqual(
      before.markings.map((m) => [m.id, m.containerId, m.rect]),
    );
    expect(undoDepth(store)).toBe(1);
  });

  it('a child is created inside an empty hug container that the layout shrank to its floor', () => {
    // The box hugs its (empty) slot, so after its creation it is as small as its padding; the child has a floor
    // larger than that, and the room it is clamped to must not be the shrunk slot.
    const lib = libraryWith({
      label: (c) => ({
        ...c,
        size: { width: 60, height: 40 },
        minSize: { width: 60, height: 40 },
      }),
    });
    const store = createProjectStore({
      now: () => '2026-11-29T00:00:00.000Z',
      layout: createLayoutHook({
        catalog: () => lib.catalog,
        measure: () => approximateMeasurer,
      }),
    });
    let n = 0;
    const actions = createProjectActions(store, {
      newId: () => `N${++n}`,
      components: () => lib.catalog,
      measure: () => approximateMeasurer,
    });
    store.load(lib.base);
    const box = actions.addComponent({
      containerId: 'I1',
      parentId: null,
      specId: 'materialized-size',
      typeId: 'box',
      center: { x: 300, y: 300 },
    });
    if (!box.ok) throw new Error(box.error);
    const label = actions.addComponent({
      containerId: 'I1',
      parentId: box.value.markingId,
      specId: 'materialized-size',
      typeId: 'label',
    });
    expect(label.ok, JSON.stringify(label)).toBe(true);
    if (!label.ok) return;
    const after = current(store);
    const [b, l] = [box.value.markingId, label.value.markingId];
    expect(rectOf(after, l)).toMatchObject({ width: 60, height: 40 });
    expect(rectOf(after, b).width).toBe(8 + 60 + 8);
    expect(rectOf(after, l).x).toBe(rectOf(after, b).x + 8);
  });

  it('loading, undo, redo and a reload change no rectangle', () => {
    const laid = laidProject();
    // A rectangle left by hand (an old project): nothing lays it out until one of its inputs changes.
    const stale = setMarkingRect(laid, 'L2', r(300, 300, 30, 30));
    const { store, actions } = setup(stale);
    expect(current(store)).toBe(stale);
    // An edit of another tree leaves it alone.
    actions.moveMarking('BAR', 10, 0);
    expect(rectOf(current(store), 'L2')).toEqual(r(300, 300, 30, 30));
    actions.setFieldValue('A_L1', 'text', LONG);
    const edited = current(store);
    expect(rectOf(edited, 'L2')).not.toEqual(r(300, 300, 30, 30));
    store.undo();
    store.undo();
    expect(current(store).markings).toBe(stale.markings);
    store.redo();
    store.redo();
    expect(current(store).markings).toBe(edited.markings);
    // A reload (an external change) goes through `load`: the same project comes back untouched.
    store.load(stale);
    expect(current(store)).toBe(stale);
  });

  it('an operation whose laid-out result equals the project makes no entry', () => {
    const { store } = setup();
    const before = current(store);
    // A nudge of a label in a row slot: the layout puts it back where it was.
    const moved = store.apply((p) =>
      setMarkingRect(p, 'L2', { ...rectOf(p, 'L2'), y: rectOf(p, 'L2').y + 3 }),
    );
    expect(moved.ok).toBe(true);
    expect(current(store)).toBe(before);
    expect(store.canUndo.value).toBe(false);
    expect(store.revision.value).toBe(0);
  });
});

describe('the Proposed view and the apply of a proposal', () => {
  const proposalOf = (base: Project): Proposal =>
    propose(base, setFieldValue(base, 'A_L1', 'text', LONG));

  function reviewed(
    base: Project,
    withComponents = true,
    view: ReviewView = 'both',
    catalog: ComponentCatalog = sizeCatalog,
    layoutCatalog?: ComponentCatalog,
  ) {
    const store = createProjectStore({ now: () => '2026-11-29T00:00:00.000Z' });
    store.load(base);
    const derived = createReviewDerived(store, {
      proposals: signal([proposalOf(base)]),
      proposalId: signal('P1'),
      view: signal<ReviewView>(view),
      filters: signal(NO_FILTERS),
      seen: signal(new Set<string>()),
      ...(withComponents
        ? {
            components: {
              catalog: signal(catalog),
              ...(layoutCatalog ? { layoutCatalog: signal(layoutCatalog) } : {}),
              fontsEpoch: signal(0),
            },
          }
        : {}),
    });
    return derived;
  }

  it('shows the laid-out tree of a proposal that edits a text', () => {
    const base = laidProject();
    const shown = reviewed(base).proposedProject.value as Project;
    expect(rectOf(shown, 'L1').width).toBeGreaterThan(rectOf(base, 'L1').width);
    expect(rectOf(shown, 'B').width).toBeGreaterThan(rectOf(base, 'B').width);
    expect(rectOf(shown, 'L2').x).toBe(
      rectOf(shown, 'L1').x + rectOf(shown, 'L1').width + 8,
    );
  });

  it('is the project the apply gives, rectangle by rectangle', () => {
    const base = laidProject();
    const shown = reviewed(base).proposedProject.value as Project;
    const { store } = setup(base);
    store.apply(() => setFieldValue(base, 'A_L1', 'text', LONG));
    for (const id of ['B', 'L1', 'L2', 'BAR'])
      expect(rectOf(current(store), id)).toEqual(rectOf(shown, id));
  });

  it('lays the full preview out with the proposal catalog even when the view shows the Current one', () => {
    const base = laidProject();
    const derived = reviewed(base, true, 'before', new Map(), sizeCatalog);
    const full = derived.fullPreview.value as Project;
    expect(rectOf(full, 'L1').width).toBeGreaterThan(rectOf(base, 'L1').width);
    expect(rectOf(full, 'B').width).toBeGreaterThan(rectOf(base, 'B').width);
  });

  it('without components it is the plain preview', () => {
    const base = laidProject();
    const shown = reviewed(base, false).proposedProject.value as Project;
    expect(rectOf(shown, 'B')).toEqual(rectOf(base, 'B'));
  });
});

// The people's names in the layout (stage #4149, MN2, decision 13): a `hug` card's width follows the text it draws, so a
// mention measures as `@Name` and a `person` field as its names, with the lookup the app hands to the layout hook.
describe('the layout measures the names of the people', () => {
  const lib = peopleLibrary({ hug: true });
  const WITH_ANA: PeopleLookup = new Map([['ana@example.com', 'Ana']]);
  const MENTION = 'Ask @[ana@example.com] to review';

  function peopleSetup(people: () => PeopleLookup | undefined) {
    const store = createProjectStore({
      now: () => '2026-12-08T00:00:00.000Z',
      layout: createLayoutHook({
        catalog: () => lib.catalog,
        measure: () => approximateMeasurer,
        people,
      }),
    });
    let n = 0;
    const actions = createProjectActions(store, {
      newId: () => `N${++n}`,
      components: () => lib.catalog,
      measure: () => approximateMeasurer,
      people,
    });
    store.load(addCard(lib, lib.base, 'C1', r(20, 20, 10, 10)));
    return { store, actions };
  }

  const width = (store: ProjectStore): number => rectOf(current(store), 'C1').width;

  it('lays a hug card with a mention out to the width of @Name with the lookup', () => {
    const named = peopleSetup(() => WITH_ANA);
    const bare = peopleSetup(() => undefined);
    expect(named.actions.setFieldValue('A_C1', 'summary', MENTION).ok).toBe(true);
    expect(bare.actions.setFieldValue('A_C1', 'summary', MENTION).ok).toBe(true);
    expect(width(named.store)).toBeLessThan(width(bare.store));
    expect(undoDepth(named.store)).toBe(1);
  });

  it('lays a hug card with a person field out to the width of the names', () => {
    const named = peopleSetup(() => WITH_ANA);
    const bare = peopleSetup(() => undefined);
    const long = 'someone.with.a.long.address@example.com';
    for (const { actions } of [named, bare]) {
      actions.setFieldValue('A_C1', 'summary', 'x');
      actions.setFieldValue('A_C1', 'owner', 'ana@example.com');
      actions.setFieldValue('A_C1', 'watchers', [long, 'ana@example.com']);
    }
    expect(width(named.store)).toBeLessThan(width(bare.store));
  });

  it('reads the lookup at the time of use: a rename lays the next operation out again', () => {
    let people: PeopleLookup = WITH_ANA;
    const { store, actions } = peopleSetup(() => people);
    actions.setFieldValue('A_C1', 'summary', MENTION);
    const short = width(store);
    people = new Map([['ana@example.com', 'Ana Beatriz de Albuquerque Souza']]);
    // An unrelated edit of the same tree measures the mention again, now with the new name.
    actions.setFieldValue('A_C1', 'owner', 'ana@example.com');
    expect(width(store)).toBeGreaterThan(short);
  });

  it('without a lookup the layout is the one of the email', () => {
    const none = peopleSetup(() => undefined);
    const empty = peopleSetup(() => new Map());
    none.actions.setFieldValue('A_C1', 'summary', MENTION);
    empty.actions.setFieldValue('A_C1', 'summary', MENTION);
    expect(width(none.store)).toBe(width(empty.store));
  });

  it('shows the Proposed view laid out with the lookup the review reads', () => {
    const base = addCard(lib, lib.base, 'C1', r(20, 20, 10, 10));
    const proposalOf = (): Proposal =>
      propose(base, setFieldValue(base, 'A_C1', 'summary', MENTION));
    const shown = (people: PeopleLookup | undefined): Project => {
      const store = createProjectStore({ now: () => '2026-12-08T00:00:00.000Z' });
      store.load(base);
      return createReviewDerived(store, {
        proposals: signal([proposalOf()]),
        proposalId: signal('P1'),
        view: signal<ReviewView>('both'),
        filters: signal(NO_FILTERS),
        seen: signal(new Set<string>()),
        components: {
          catalog: signal(lib.catalog),
          fontsEpoch: signal(0),
          ...(people === undefined ? {} : { people: signal(people) }),
        },
      }).proposedProject.value as Project;
    };
    expect(rectOf(shown(WITH_ANA), 'C1').width).toBeLessThan(
      rectOf(shown(undefined), 'C1').width,
    );
  });
});
