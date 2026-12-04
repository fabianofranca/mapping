import { describe, expect, it } from 'vitest';
import {
  EMPTY_CATALOG,
  applySpecialization,
  approximateMeasurer,
  createMarking,
  layoutChanged,
  layoutDelta,
  layoutTrees,
  moveMarking,
  removeMarking,
  setMarkingAnchor,
  setMarkingRect,
  setFieldValue,
  setProjectDirection,
  setProjectDrawingAxis,
  type ComponentCatalog,
  type Project,
  type Rect,
  type TextMeasurer,
} from '../../src/model';
import { int, pick, rng } from './proposalFuzzSupport';
import {
  A_ID,
  B_ID,
  C_ID,
  FAMILY_ONE,
  FAMILY_TWO,
  TREE_IDS,
  catalogWith,
  catalogWithout,
  crossMeasurer,
  crossState,
  libraryA,
  reordered,
  rectsOf,
  tokenLibrary,
  withLibrary,
  withoutLibrary,
} from '../support/crossLibraryTokens';
import {
  SPEC_ID,
  addSized,
  libraryWith,
  withoutTexts,
  rectOf,
  sizeBase,
  sizeCatalog,
  type SizeLibrary,
} from '../support/materializedSizeLibrary';

// The trees whose inputs changed (stage #3136, MZ1, decision 9): `layoutDelta` names the roots of the
// materialized trees to lay out again, by identity of the markings, annotations, specializations and containers.

const std: SizeLibrary = { catalog: sizeCatalog, base: sizeBase };
const r = (x: number, y: number, width: number, height: number): Rect => ({
  x,
  y,
  width,
  height,
});
const full = (lib: SizeLibrary, p: Project): Project =>
  layoutTrees(p, lib.catalog, approximateMeasurer).project;
const roots = (before: Project, after: Project): string[] =>
  [...layoutDelta(before, after)].sort();

/** Two trees (box `B1` with a label, box `B2` with a label), a loose label `F` and an observation `O`. */
function scene(): Project {
  let p = createMarking(std.base, {
    id: 'O',
    containerId: 'I1',
    rect: r(600, 500, 300, 250),
  });
  p = addSized(std, p, 'B1', 'box', r(20, 20, 10, 10));
  p = addSized(std, p, 'L1', 'label', r(28, 28, 5, 5), { parentId: 'B1' });
  p = addSized(std, p, 'B2', 'box', r(300, 20, 10, 10));
  p = addSized(std, p, 'L2', 'label', r(308, 28, 5, 5), { parentId: 'B2' });
  p = addSized(std, p, 'F', 'label', r(20, 300, 5, 5));
  p = addSized(std, p, 'IN', 'label', r(620, 520, 5, 5), { parentId: 'O' });
  return full(std, p);
}

describe('layoutDelta: each input of decision 9 marks its tree', () => {
  const base = scene();

  it('marks nothing for the same project', () => {
    expect(roots(base, base)).toEqual([]);
  });

  it('a value of a member marks the root of its tree', () => {
    expect(roots(base, setFieldValue(base, 'A_L1', 'text', 'changed'))).toEqual(['B1']);
    expect(roots(base, setFieldValue(base, 'A_B2', 'padding', 3))).toEqual(['B2']);
    expect(roots(base, setFieldValue(base, 'A_F', 'text', 'x'))).toEqual(['F']);
  });

  it('a parent change marks the tree that lost the child and the one that got it', () => {
    const moved: Project = {
      ...base,
      markings: base.markings.map((m) => (m.id === 'L1' ? { ...m, parentId: 'B2' } : m)),
    };
    expect(roots(base, moved)).toEqual(['B1', 'B2']);
  });

  it('a new member, a removed member and a different order mark the tree', () => {
    const added = addSized(std, base, 'L3', 'label', r(40, 28, 5, 5), { parentId: 'B1' });
    expect(roots(base, added)).toEqual(['B1']);
    expect(roots(added, removeMarking(added, 'L3'))).toEqual(['B1']);
    const swapped: Project = {
      ...added,
      markings: [...added.markings].sort((a, b) =>
        a.id === 'L3' ? -1 : b.id === 'L3' ? 1 : 0,
      ),
    };
    expect(roots(added, swapped)).toEqual(['B1']);
  });

  it('the position of the root marks the tree', () => {
    expect(roots(base, moveMarking(base, 'B2', 5, 5))).toEqual(['B2']);
  });

  it('the container size and density mark the trees of the container', () => {
    const wider: Project = {
      ...base,
      containers: base.containers.map((c) => ({ ...c, width: c.width + 10 })),
    };
    expect(roots(base, wider)).toEqual(['B1', 'B2', 'F', 'IN']);
    const dense: Project = {
      ...base,
      containers: base.containers.map((c) => ({ ...c, density: 2 })),
    };
    expect(roots(base, dense)).toEqual(['B1', 'B2', 'F', 'IN']);
  });

  it('a change of the observation parent box marks the tree under it', () => {
    expect(roots(base, setMarkingRect(base, 'O', r(600, 500, 280, 250)))).toEqual(['IN']);
  });

  it('a library version change marks the trees of that library', () => {
    const bumped: Project = {
      ...base,
      specializations: base.specializations.map((s) => ({
        ...s,
        spec: s.spec === null ? s.spec : { ...s.spec, version: s.spec.version + 1 },
      })),
    };
    expect(roots(base, bumped)).toEqual(['B1', 'B2', 'F', 'IN']);
  });

  it('the project direction and drawing mode mark every tree', () => {
    const all = ['B1', 'B2', 'F', 'IN'];
    expect(roots(base, setProjectDirection(base, 'rtl'))).toEqual(all);
    expect(roots(base, setProjectDrawingAxis(base, 'theme', 'dark'))).toEqual(all);
  });

  it('a change of the box of an anchor target marks the trees anchored to it', () => {
    const anchored = setMarkingAnchor(base, 'F', {
      to: 'O',
      side: 'top',
      align: 'center',
    });
    expect(roots(anchored, setMarkingRect(anchored, 'O', r(600, 500, 280, 250)))).toEqual(
      ['F', 'IN'],
    );
  });

  it('a change outside every tree marks none', () => {
    const outside = createMarking(base, {
      id: 'O2',
      containerId: 'I1',
      rect: r(5, 700, 40, 40),
    });
    expect(roots(base, outside)).toEqual([]);
    const renamed: Project = {
      ...base,
      markings: base.markings.map((m) => (m.id === 'O' ? { ...m, name: 'renamed' } : m)),
    };
    expect(roots(base, renamed)).toEqual([]);
  });
});

describe('layoutChanged equals laying out the marked trees of the new project', () => {
  const base = scene();

  it('on a value edit', () => {
    const after = setFieldValue(base, 'A_L1', 'text', 'a much longer text for the label');
    const result = layoutChanged(base, after, std.catalog, approximateMeasurer).project;
    expect(result).toEqual(
      layoutTrees(after, std.catalog, approximateMeasurer, [...layoutDelta(base, after)])
        .project,
    );
    expect(rectOf(result, 'L2').x).toBe(rectOf(base, 'L2').x);
    expect(rectOf(result, 'B1').width).toBeGreaterThan(rectOf(base, 'B1').width);
  });

  it('laid out in full, the project does not move (an edit that changes nothing)', () => {
    const after = setFieldValue(base, 'A_L1', 'text', 'Label');
    const same = layoutChanged(base, after, std.catalog, approximateMeasurer).project;
    expect(layoutTrees(same, std.catalog, approximateMeasurer).project).toBe(same);
  });
});

describe('laying out a laid-out project is the identity, on random sequences of operations', () => {
  const TEXTS = ['', 'Ok', 'A longer label', 'An even longer label that goes on and on'];

  it.each([3, 17, 91])(
    'seed %i: incremental equals full, and a second pass changes nothing',
    (seed) => {
      const next = rng(seed);
      let p = scene();
      let count = 0;
      for (let step = 0; step < 40; step++) {
        const before = p;
        const ids = p.markings.map((m) => m.id);
        const labels = ids.filter((id) => id.startsWith('L') || id === 'F');
        const boxes = ids.filter((id) => id.startsWith('B'));
        let after: Project;
        switch (int(next, 6)) {
          case 0:
            after = setFieldValue(
              p,
              `A_${pick(next, labels)}`,
              'text',
              pick(next, TEXTS),
            );
            break;
          case 1:
            after = setFieldValue(p, `A_${pick(next, boxes)}`, 'padding', int(next, 20));
            break;
          case 2:
            after = moveMarking(p, pick(next, boxes), int(next, 9) - 4, int(next, 9) - 4);
            break;
          case 3:
            count += 1;
            after = addSized(std, p, `L_n${count}`, 'label', r(30, 30, 5, 5), {
              parentId: pick(next, boxes),
            });
            break;
          case 4:
            after = labels.length > 2 ? removeMarking(p, pick(next, labels)) : p;
            break;
          default:
            after = setFieldValue(p, `A_${pick(next, boxes)}`, 'spacing', int(next, 12));
        }
        const incremental = layoutChanged(
          before,
          after,
          std.catalog,
          approximateMeasurer,
        ).project;
        const whole = layoutTrees(after, std.catalog, approximateMeasurer).project;
        expect(incremental.markings.map((m) => [m.id, m.rect])).toEqual(
          whole.markings.map((m) => [m.id, m.rect]),
        );
        expect(layoutTrees(incremental, std.catalog, approximateMeasurer).project).toBe(
          incremental,
        );
        p = incremental;
      }
    },
  );
});

describe('a library with another version', () => {
  it('keeps the helper honest', () => {
    expect(libraryWith().base.containers).toHaveLength(1);
  });
});

// An update of the library with the catalog it had and the one it has (stage #3883, LU1, decisions 1 to 3 and 6):
// only the trees of the types the new version changes are laid out again, and the result is the same.
describe('layoutDelta with the two catalogs', () => {
  type Json = Record<string, unknown>;
  const before = scene();
  const wide = (c: Json): Json => ({ ...c, size: { width: 140, height: 60 } });
  const bigText = (c: Json): Json => ({
    ...c,
    template: {
      ...(c.template as Json),
      children: [
        {
          type: 'text',
          name: 'text',
          text: { $field: 'text', default: '' },
          width: 'fill',
          height: 'hug',
          font: { size: 16, lineHeight: 24 },
        },
      ],
    },
  });
  /** `before` with the library variant put in its place: the project of the update. */
  const updated = (lib: SizeLibrary, p: Project = before): Project => ({
    ...p,
    specializations: p.specializations.map((s) =>
      s.id === SPEC_ID ? (lib.base.specializations[0] ?? s) : s,
    ),
  });
  const deltaOf = (lib: SizeLibrary): string[] =>
    [
      ...layoutDelta(before, updated(lib), {
        before: std.catalog,
        after: lib.catalog,
      }),
    ].sort();
  /** `layoutChanged` with the catalog before gives the layout of every tree with the new catalog. */
  const sameResults = (lib: SizeLibrary): void => {
    const after = updated(lib);
    const lazy = layoutChanged(
      before,
      after,
      lib.catalog,
      approximateMeasurer,
      undefined,
      std.catalog,
    ).project;
    const whole = layoutTrees(after, lib.catalog, approximateMeasurer).project;
    expect(lazy.markings.map((m) => [m.id, m.rect])).toEqual(
      whole.markings.map((m) => [m.id, m.rect]),
    );
  };

  it('a version-only bump marks no tree', () => {
    const v2 = libraryWith({}, { version: 2 });
    const after = updated(v2);
    expect(deltaOf(v2)).toEqual([]);
    expect(
      layoutChanged(
        before,
        after,
        v2.catalog,
        approximateMeasurer,
        undefined,
        std.catalog,
      ).project,
    ).toBe(after);
  });

  it('an update that changes only `sized` (and the version) marks no tree', () => {
    const v2 = libraryWith(
      {
        sized: (c) => ({ ...c, template: { ...(c.template as Json), fill: '#000000' } }),
      },
      { version: 2 },
    );
    expect(deltaOf(v2)).toEqual([]);
    sameResults(v2);
  });

  it('a new label component marks the trees that hold a label', () => {
    const v2 = libraryWith({ label: bigText }, { version: 2 });
    expect(deltaOf(v2)).toEqual(['B1', 'B2', 'F', 'IN']);
    sameResults(v2);
  });

  it('a new box component marks only the Boxes trees', () => {
    const v2 = libraryWith({ box: wide }, { version: 2 });
    expect(deltaOf(v2)).toEqual(['B1', 'B2']);
    sameResults(v2);
  });

  it('a field default of a type marks the trees of that type', () => {
    const v2 = libraryWith(
      {},
      {
        version: 2,
        spec: (spec) => ({
          ...spec,
          layers: (spec.layers as Json[]).map((layer) => ({
            ...layer,
            annotationTypes: (layer.annotationTypes as Json[]).map((t) =>
              t.id === 'box'
                ? {
                    ...t,
                    fields: [
                      { key: 'padding', type: 'number', default: 12 },
                      { key: 'spacing', type: 'number', default: 8 },
                    ],
                  }
                : t,
            ),
          })),
        }),
      },
    );
    expect(deltaOf(v2)).toEqual(['B1', 'B2']);
    sameResults(v2);
  });

  it('a change to a library key (tokens) marks every tree of the library', () => {
    const v2 = libraryWith(
      {},
      {
        version: 2,
        spec: (spec) => ({
          ...spec,
          tokens: { modes: ['light'], values: { unused: '#123456' } },
        }),
      },
    );
    expect(deltaOf(v2)).toEqual(['B1', 'B2', 'F', 'IN']);
    sameResults(v2);
  });

  it('a missing catalog entry, or one without the component texts, marks every tree', () => {
    const v2 = libraryWith({}, { version: 2 });
    const after = updated(v2);
    const everything = ['B1', 'B2', 'F', 'IN'];
    const roots = (catalogs: { before: ComponentCatalog; after: ComponentCatalog }) =>
      [...layoutDelta(before, after, catalogs)].sort();
    expect(roots({ before: std.catalog, after: EMPTY_CATALOG })).toEqual(everything);
    expect(roots({ before: EMPTY_CATALOG, after: v2.catalog })).toEqual(everything);
    expect(roots({ before: withoutTexts(std.catalog), after: v2.catalog })).toEqual(
      everything,
    );
    expect(roots({ before: std.catalog, after: withoutTexts(v2.catalog) })).toEqual(
      everything,
    );
  });

  it('a catalog entry of another version than the specialization marks every tree', () => {
    // The project says v2 but the catalog it was laid out with is the v1 one: it drew nothing (`markingComponent`).
    const v2 = libraryWith({}, { version: 2 });
    const after = updated(v2);
    const stale = { before: std.catalog, after: libraryWith().catalog };
    const everything = ['B1', 'B2', 'F', 'IN'];
    expect([...layoutDelta(before, after, stale)].sort()).toEqual(everything);
    const wasStale: Project = {
      ...before,
      specializations: before.specializations.map((s) => ({ ...s, version: 7 })),
    };
    expect(
      [
        ...layoutDelta(wasStale, after, { before: std.catalog, after: v2.catalog }),
      ].sort(),
    ).toEqual(everything);
  });

  it('with no catalogs the rule is the whole library, as before', () => {
    const v2 = libraryWith({}, { version: 2 });
    expect([...layoutDelta(before, updated(v2))].sort()).toEqual(['B1', 'B2', 'F', 'IN']);
  });

  it('the trees of another library are not touched by the update of this one', () => {
    const second = libraryWith(
      {},
      { spec: (spec) => ({ ...spec, id: 'second', name: 'Second' }) },
    );
    const secondSpec = second.base.specializations[0]?.spec;
    if (secondSpec === null || secondSpec === undefined) throw new Error('no spec');
    let n = 0;
    let p = applySpecialization(before, secondSpec, { newId: () => `SL${++n}` });
    const merged: ComponentCatalog = new Map([
      ...std.catalog,
      ['second', second.catalog.get(SPEC_ID) as never],
    ]);
    const other = { ...std, catalog: merged };
    p = addSized(other, p, 'X', 'label', r(20, 500, 5, 5), { specId: 'second' });
    p = layoutTrees(p, merged, approximateMeasurer).project;
    const v2 = libraryWith({ label: bigText }, { version: 2 });
    const after: Project = {
      ...p,
      specializations: p.specializations.map((s) =>
        s.id === SPEC_ID ? (v2.base.specializations[0] ?? s) : s,
      ),
    };
    const afterCatalog: ComponentCatalog = new Map([
      ...merged,
      [SPEC_ID, v2.catalog.get(SPEC_ID) as never],
    ]);
    const got = [...layoutDelta(p, after, { before: merged, after: afterCatalog })];
    expect(got.sort()).toEqual(['B1', 'B2', 'F', 'IN']);
    expect(got).not.toContain('X');
  });
});

// The inputs across libraries (stage #2966, PF1, decisions 1 to 4 and 10): one library's `tokens` and `fonts` are inputs
// of the trees of the other libraries that read them (a token named through `$tokenNamed`, a font family).
describe('layoutDelta: the tokens and fonts of another library', () => {
  const A = libraryA();
  const sorted = (ids: ReadonlySet<string>): string[] => [...ids].sort();

  /**
   * What the continuous layout leaves after `change` is made to the laid out project, against the layout of every tree
   * of the project that results.
   */
  function lazyAndWhole(
    was: { project: Project; catalog: ComponentCatalog },
    change: (laid: Project) => Project,
    catalogAfter: ComponentCatalog,
    measures: { before: TextMeasurer; after: TextMeasurer },
  ) {
    const laidBefore = layoutTrees(was.project, was.catalog, measures.before).project;
    const after = change(laidBefore);
    const lazy = layoutChanged(
      laidBefore,
      after,
      catalogAfter,
      measures.after,
      undefined,
      was.catalog,
    ).project;
    const whole = layoutTrees(after, catalogAfter, measures.after).project;
    return { laidBefore, after, lazy, whole };
  }

  it('(i) a change to the font token another library names lays out the trees that name it', () => {
    const v1 = tokenLibrary(B_ID, { brand: FAMILY_ONE });
    const v2 = tokenLibrary(B_ID, { version: 2, brand: FAMILY_TWO });
    const was = crossState([A, v1]);
    const measure = crossMeasurer();
    const { laidBefore, lazy, whole } = lazyAndWhole(
      was,
      (laid) => withLibrary(laid, v2),
      catalogWith(was.catalog, v2),
      { before: measure, after: measure },
    );
    // The token is a real input: the trees that name it measure differently with v2.
    expect(rectsOf(whole)).not.toEqual(rectsOf(laidBefore));
    expect(rectsOf(lazy)).toEqual(rectsOf(whole));
  });

  it('(ii) a change to the fonts of another library lays out the trees that use a literal family', () => {
    const v1 = tokenLibrary(B_ID, { brand: FAMILY_ONE });
    const v2 = tokenLibrary(B_ID, { version: 2, brand: FAMILY_ONE, fonts: ['Brand'] });
    const was = crossState([A, v1]);
    const { laidBefore, lazy, whole } = lazyAndWhole(
      was,
      (laid) => withLibrary(laid, v2),
      catalogWith(was.catalog, v2),
      { before: crossMeasurer(false), after: crossMeasurer(true) },
    );
    expect(rectsOf(whole)).not.toEqual(rectsOf(laidBefore));
    expect(rectsOf(lazy)).toEqual(rectsOf(whole));
  });

  describe('which trees an update, an apply or a removal of another library touches', () => {
    const READERS = ['N1', 'N2', 'N3'];
    const everyTree = [...TREE_IDS].sort();
    const withB = (options: Parameters<typeof tokenLibrary>[1]) => {
      const lib = tokenLibrary(B_ID, options);
      return { lib, ...crossState([A, lib]) };
    };
    const delta = (
      before: Project,
      after: Project,
      catalogs?: { before?: ComponentCatalog; after: ComponentCatalog },
    ) => sorted(layoutDelta(before, after, catalogs as never));

    it("an update of B that changes neither `tokens` nor `fonts` touches none of A's trees", () => {
      const was = withB({ brand: FAMILY_ONE, fonts: ['Brand'] });
      const v2 = tokenLibrary(B_ID, { version: 2, brand: FAMILY_ONE, fonts: ['Brand'] });
      const after = withLibrary(was.project, v2);
      const catalogs = { before: was.catalog, after: catalogWith(was.catalog, v2) };
      expect(delta(was.project, after, catalogs)).toEqual([]);
    });

    it('a change to the `tokens` of B touches the trees whose component reads a token by name', () => {
      const was = withB({ brand: FAMILY_ONE });
      // Any token: the rule looks at what the component reads, not at the token it names.
      const v2 = tokenLibrary(B_ID, { version: 2, brand: FAMILY_ONE, other: '#101010' });
      const catalogs = { before: was.catalog, after: catalogWith(was.catalog, v2) };
      expect(delta(was.project, withLibrary(was.project, v2), catalogs)).toEqual(READERS);
    });

    it('a change to the `fonts` of B touches every tree', () => {
      const was = withB({ brand: FAMILY_ONE });
      const v2 = tokenLibrary(B_ID, { version: 2, brand: FAMILY_ONE, fonts: ['Brand'] });
      const catalogs = { before: was.catalog, after: catalogWith(was.catalog, v2) };
      expect(delta(was.project, withLibrary(was.project, v2), catalogs)).toEqual(
        everyTree,
      );
    });

    it('applying and removing a B that declares `tokens` touches the reading trees only', () => {
      const alone = crossState([A]);
      const b = tokenLibrary(B_ID, { brand: FAMILY_ONE });
      const applied = withLibrary(alone.project, b);
      const catalogs = { before: alone.catalog, after: catalogWith(alone.catalog, b) };
      expect(delta(alone.project, applied, catalogs)).toEqual(READERS);
      const back = { before: catalogs.after, after: alone.catalog };
      expect(delta(applied, withoutLibrary(applied, B_ID), back)).toEqual(READERS);
    });

    it('applying and removing a B that declares `fonts` touches every tree', () => {
      const alone = crossState([A]);
      const b = tokenLibrary(B_ID, { fonts: ['Brand'] });
      const applied = withLibrary(alone.project, b);
      const catalogs = { before: alone.catalog, after: catalogWith(alone.catalog, b) };
      expect(delta(alone.project, applied, catalogs)).toEqual(everyTree);
      const back = { before: catalogs.after, after: alone.catalog };
      expect(delta(applied, withoutLibrary(applied, B_ID), back)).toEqual(everyTree);
    });

    it("applying a B that declares neither `tokens` nor `fonts` touches none of A's trees", () => {
      const alone = crossState([A]);
      const b = tokenLibrary(B_ID);
      const catalogs = { before: alone.catalog, after: catalogWith(alone.catalog, b) };
      expect(delta(alone.project, withLibrary(alone.project, b), catalogs)).toEqual([]);
    });

    it('two token libraries in the other order touch the reading trees', () => {
      const b = tokenLibrary(B_ID, { brand: FAMILY_ONE });
      const c = tokenLibrary(C_ID, { brand: FAMILY_TWO });
      const was = crossState([A, b, c]);
      const swapped = reordered(was.project, [A_ID, C_ID, B_ID]);
      const catalogs = { before: was.catalog, after: was.catalog };
      expect(delta(was.project, swapped, catalogs)).toEqual(READERS);
      const measure = crossMeasurer();
      const { laidBefore, lazy, whole } = lazyAndWhole(
        was,
        (laid) => reordered(laid, [A_ID, C_ID, B_ID]),
        was.catalog,
        { before: measure, after: measure },
      );
      expect(rectsOf(whole)).not.toEqual(rectsOf(laidBefore));
      expect(rectsOf(lazy)).toEqual(rectsOf(whole));
    });

    it('two libraries that declare no tokens in the other order touch no tree', () => {
      const b = tokenLibrary(B_ID);
      const c = tokenLibrary(C_ID);
      const was = crossState([A, b, c]);
      const catalogs = { before: was.catalog, after: was.catalog };
      const swapped = reordered(was.project, [A_ID, C_ID, B_ID]);
      expect(delta(was.project, swapped, catalogs)).toEqual([]);
    });

    it('with no catalogs a token or font change touches every materialized marking', () => {
      const was = withB({ brand: FAMILY_ONE });
      const v2 = tokenLibrary(B_ID, { version: 2, brand: FAMILY_TWO });
      expect(delta(was.project, withLibrary(was.project, v2))).toEqual(everyTree);
    });

    it('without `before` the cross-library rule reads the `after` catalog', () => {
      const was = withB({ brand: FAMILY_ONE });
      const v2 = tokenLibrary(B_ID, { version: 2, brand: FAMILY_TWO });
      const after = catalogWith(was.catalog, v2);
      expect(delta(was.project, withLibrary(was.project, v2), { after })).toEqual(
        READERS,
      );
    });

    it('a type whose library has no catalog entry cannot be ruled out', () => {
      const was = withB({ brand: FAMILY_ONE });
      const v2 = tokenLibrary(B_ID, { version: 2, brand: FAMILY_TWO });
      const after = catalogWithout(catalogWith(was.catalog, v2), A_ID);
      expect(delta(was.project, withLibrary(was.project, v2), { after })).toEqual(
        everyTree,
      );
    });
  });
});
