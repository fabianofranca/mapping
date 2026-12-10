import { describe, expect, it } from 'vitest';
import {
  addComponentMarking,
  addTypedAnnotation,
  applyFormatResult,
  approximateMeasurer,
  componentMinSize,
  componentTypes,
  laidOutRect,
  layoutAfterOperation,
  projectIndex,
  projectLayerFor,
  readTrees,
  slotAssignment,
  updateBatchMarking,
  type MarkingContext,
  type PeopleLookup,
  type Project,
  type Rect,
} from '../../src/model';
import {
  BAR_LOOKUP as LOOKUP,
  BAR_MENTION as MENTION,
  BAR_SPEC as SPEC,
  barLibrary,
} from '../support/barNamesLibrary';

// The MCP batch and the intent tree measure with the people's names (stage #4752, B1, decision 8). The test-local
// `bar` component (`tests/support/barNamesLibrary.ts`) hugs a `mentions` text field and keeps a minimum width that
// follows the text it draws; the lookup names the person `Ana`, so the drawing shows `@Ana`. Every size or layout read
// of the batch rules takes the lookup the context carries: the rectangle `laidOutRect` quotes, the minimum a move
// clamps to and the slot assignment of the tree reader are the ones the drawing shows. Without a lookup every result
// is what it was before.

const lib = barLibrary();

const rect = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});

const rectOf = (p: Project, id: string): Rect => projectIndex(p).markings.get(id)!.rect;

/** The project with the bar `B1`, as the model's operations leave it (nothing laid out yet). */
function barWithMention(): Project {
  return addComponentMarking(
    lib.base,
    lib.catalog,
    {
      markingId: 'B1',
      annotationId: 'A_B1',
      containerId: 'I1',
      parentId: null,
      specId: SPEC,
      typeId: 'bar',
      rect: rect(20, 20, 10, 10),
      values: { note: MENTION },
    },
    approximateMeasurer,
  );
}

/** The bar laid out the way the batch ends an operation; `people` is the lookup the drawing reads. */
function laidOut(people: PeopleLookup | undefined): Project {
  return layoutAfterOperation(
    lib.base,
    barWithMention(),
    lib.catalog,
    approximateMeasurer,
    true,
    undefined,
    people,
  ).project;
}

function context(people: PeopleLookup | undefined): MarkingContext {
  return {
    catalog: lib.catalog,
    measurer: approximateMeasurer,
    refs: {
      marking: (ref) => ref,
      container: (ref) => ref,
      layer: (ref) => {
        throw new Error(`no layer ${ref}`);
      },
      type: (ref) => {
        const [specId, typeId] = ref.split('/');
        return { specId: specId!, typeId: typeId! };
      },
      nearTarget: (ref) => ({ kind: 'marking', id: ref }),
      pageFor: () => undefined,
      componentType: (p, type) =>
        componentTypes(p, lib.catalog).find(
          (t) => t.specId === type.specId && t.typeId === type.typeId,
        ) ?? null,
      markingLabel: (_p, id) => id,
      containerLabel: (_p, id) => id,
      guardMinSize: (_minSize, _what, run) => run(),
    },
    annotate: {
      typed: (p, id, markingId, args) =>
        addTypedAnnotation(p, {
          id,
          markingId,
          layerId: projectLayerFor(p, args.type.specId, 'ui')!.id,
          type: args.type,
          name: args.name ?? null,
          parentAnnotationId: null,
        }),
      setValues: (p) => p,
    },
    ...(people === undefined ? {} : { people }),
  };
}

describe('the batch measures a materialized component with the names', () => {
  it('the fixture is a case where the names matter: the email is wider than @Ana', () => {
    const p = barWithMention();
    const named = componentMinSize(p, lib.catalog, 'B1', undefined, LOOKUP)!;
    const emails = componentMinSize(p, lib.catalog, 'B1')!;
    expect(named.width).toBeLessThan(emails.width);
    expect(rectOf(laidOut(LOOKUP), 'B1').width).toBeLessThan(
      rectOf(laidOut(undefined), 'B1').width,
    );
  });

  it('laidOutRect gives the rect that layoutAfterOperation gives with the same people', () => {
    const expected = rectOf(laidOut(LOOKUP), 'B1');
    expect(laidOutRect(context(LOOKUP), barWithMention(), 'B1')).toEqual(expected);
  });

  it('a batch move clamps to the minimum componentMinSize gives with the names', () => {
    const p = laidOut(LOOKUP);
    const kept = rectOf(p, 'B1');
    const named = componentMinSize(p, lib.catalog, 'B1', undefined, LOOKUP)!;
    const emails = componentMinSize(p, lib.catalog, 'B1')!;
    const image = projectIndex(p).containers.get('I1')!;
    // Asked at the far edge of the image: the box takes the room that is left, never below the component's minimum.
    const asked = rect(image.width - 5, 30, 10, 10);
    const widthWith = (min: { width: number }): number =>
      Math.max(min.width, Math.min(kept.width, image.width - asked.x));
    expect(widthWith(named)).not.toBe(widthWith(emails));
    const { project } = updateBatchMarking(context(LOOKUP), p, 'B1', { rect: asked });
    const moved = rectOf(project, 'B1');
    expect(moved.width).toBe(widthWith(named));
    expect(moved.x).toBe(image.width - moved.width);
  });

  it('a batch move with the children keeps the laid out size', () => {
    const p = laidOut(LOOKUP);
    const before = rectOf(p, 'B1');
    const { project } = updateBatchMarking(context(LOOKUP), p, 'B1', {
      move: { dx: 40, dy: 10 },
    });
    expect(rectOf(project, 'B1')).toEqual({
      ...before,
      x: before.x + 40,
      y: before.y + 10,
    });
  });

  it('without people, every result is what it was before', () => {
    const p = laidOut(undefined);
    const kept = rectOf(p, 'B1');
    const min = componentMinSize(p, lib.catalog, 'B1')!;
    const image = projectIndex(p).containers.get('I1')!;
    expect(laidOutRect(context(undefined), barWithMention(), 'B1')).toEqual(kept);
    const asked = rect(image.width - 5, 30, 10, 10);
    const { project } = updateBatchMarking(context(undefined), p, 'B1', { rect: asked });
    expect(rectOf(project, 'B1').width).toBe(
      Math.max(min.width, Math.min(kept.width, image.width - asked.x)),
    );
  });
});

describe('the intent tree reader measures with the names', () => {
  /** The laid out bar with a child bar (no stored slot) over the second slot, as the names place it. */
  function withChild(): Project {
    const p = laidOut(LOOKUP);
    const bar = rectOf(p, 'B1');
    // As the names draw the bar (111 wide) its second slot is the last 40; the email's width would push it far past.
    const x = bar.x + bar.width - 20;
    const added = addComponentMarking(
      p,
      lib.catalog,
      {
        markingId: 'K1',
        annotationId: 'A_K1',
        containerId: 'I1',
        parentId: 'B1',
        specId: SPEC,
        typeId: 'bar',
        rect: rect(x - 5, bar.y + 5, 10, 10),
        values: { note: 'x' },
      },
      approximateMeasurer,
      LOOKUP,
    );
    // A file written by hand has no stored slot: the geometry decides, with the width the names give.
    return {
      ...added,
      markings: added.markings.map((m) => {
        const { slot, ...rest } = m;
        void slot;
        return m.id === 'K1' ? rest : m;
      }),
    };
  }

  const read = (p: Project, people: PeopleLookup | undefined) =>
    readTrees(
      p,
      {
        catalog: lib.catalog,
        measurer: approximateMeasurer,
        annotationRef: (id) => `a/${id}`,
        ...(people === undefined ? {} : { people }),
      },
      { kind: 'marking', id: 'B1' },
    );

  it('reads the slot assignment of the drawing, with the names', () => {
    const p = withChild();
    const expected = slotAssignment(p, lib.catalog, approximateMeasurer, 'B1', LOOKUP);
    expect(expected.get('K1')).toBe('after');
    const entries = read(p, LOOKUP);
    expect(entries).toHaveLength(1);
    expect(JSON.stringify(entries[0]!.tree)).toContain('"slot":"after"');
  });

  it('without people it reads what it read before', () => {
    const p = withChild();
    const bare = slotAssignment(p, lib.catalog, approximateMeasurer, 'B1');
    const entries = read(p, undefined);
    expect(entries).toHaveLength(1);
    expect(JSON.stringify(entries[0]!.tree).includes('"slot":"after"')).toBe(
      bare.get('K1') === 'after',
    );
  });
});

describe('a format plugin result', () => {
  function widthAfterFormat(people: PeopleLookup | undefined): number {
    const outcome = applyFormatResult(
      lib.base,
      {
        operations: [
          {
            op: 'create_marking',
            as: '$bar',
            container: 'I1',
            rect: rect(20, 20, 10, 10),
            annotation: { type: `${SPEC}/bar`, values: { note: MENTION } },
          },
        ],
      },
      {
        input: { project: { name: 'Demo' } },
        catalog: lib.catalog,
        measure: approximateMeasurer,
        ...(people ? { people } : {}),
      },
    );
    if (!outcome.ok) throw new Error(JSON.stringify(outcome.error));
    return projectIndex(outcome.project).markings.get(outcome.created[0]!.id)!.rect.width;
  }

  it('lays out the component with the width of the names', () => {
    expect(widthAfterFormat(LOOKUP)).toBeLessThan(widthAfterFormat(undefined));
  });
});
