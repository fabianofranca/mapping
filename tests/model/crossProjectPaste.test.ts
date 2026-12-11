// The paste into another project, model side (stage #3869 XP1, decisions 4 to 10): what the copy uses (`specs`,
// `iconPacks`), what the target must have (`crossProjectNeeds`), and `pasteItems(..., { foreign: true })` with the
// layers, styles and references mapped. Fixture: the `styles` specialization (type `chip`) with an icon, a `ref`, a
// table and an object field, a source project holding the copied markings and an empty-ish target.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from 'vitest';
import {
  ModelError,
  addAnnotation,
  addLayer,
  applySpecialization,
  createIconPack,
  createMarking,
  type Annotation,
  type JsonValue,
  type Project,
} from '../../src/model';
import { materializedIds } from '../../src/model/nature';
import { ICONS_FORMAT, ICONS_FORMAT_VERSION } from '../../src/model/components/icons';
import { copySnapshot, duplicateSnapshot } from '../../src/model/copySnapshot';
import { crossProjectNeeds } from '../../src/model/crossProjectPaste';
import { pasteItems, type PasteTarget } from '../../src/model/pasteItems';
import { ids } from '../support/pasteWorld';
import { emptyProject } from './fixtures';
import {
  LAYER,
  SPEC_ID,
  addChip,
  addStyle,
  chipProject,
  chipSpec,
  counter,
} from './styleFixtures';

const link = { key: 'link', type: 'ref', accepts: { tags: ['x'] } };
const withIcons = (spec: Record<string, any>): void => {
  spec.formatVersion = 35;
  const chip = spec.layers[0].annotationTypes[0];
  chip.fields.push({
    key: 'form',
    type: 'object',
    fields: [{ key: 'icon', type: 'icon' }, link],
  });
  const rows = chip.fields.find((f: any) => f.key === 'rows');
  rows.columns.push({ key: 'icon', type: 'icon' }, link);
};
const spec = () => chipSpec(withIcons);

const square = { paths: [{ d: 'M0 0h24v24H0z' }] };
const pack = (id: string, name: string, icons: string[]) => ({
  id,
  name,
  icons: {
    format: ICONS_FORMAT,
    formatVersion: ICONS_FORMAT_VERSION,
    viewBox: [24, 24],
    icons: Object.fromEntries(icons.map((i) => [i, square])),
  } as any,
});

const PG = 'PG1';
const target = (): PasteTarget => ({
  kind: 'canvas',
  pageId: PG,
  point: { x: 900, y: 900 },
});

const set = (p: Project, id: string, values: Record<string, JsonValue>): Project => ({
  ...p,
  annotations: p.annotations.map((a) => (a.id === id ? { ...a, values } : a)),
});

const code = (fn: () => unknown): string | null => {
  try {
    fn();
  } catch (e) {
    if (e instanceof ModelError) return e.code;
    throw e;
  }
  return null;
};

/** The source: marking M1 (copied) with the typed A1 (style, icons, references) and A2, a free F1; M2 holds A3. */
function source(): Project {
  let p = chipProject(spec());
  p = createIconPack(p, pack('brand', 'Brand', ['bolt', 'star', 'home']));
  p = createIconPack(p, pack('other', 'Other', ['x']));
  p = addStyle(p, 'ST1', { tint: '#FF0000' }, 'Primary');
  p = addLayer(p, { id: 'LF', name: 'Notes', color: '#00AA00' });
  p = createMarking(p, {
    id: 'M2',
    containerId: null,
    rect: { x: 300, y: 0, width: 50, height: 50 },
  });
  p = addChip(p, 'A1', { style: 'ST1' });
  p = addChip(p, 'A2');
  p = addAnnotation(p, {
    id: 'F1',
    markingId: 'M1',
    layerId: 'LF',
    entries: [{ id: 'E1', key: 'k', value: 'v' }],
  });
  p = {
    ...p,
    annotations: [
      ...p.annotations,
      {
        ...(p.annotations.find((a) => a.id === 'A2') as Annotation),
        id: 'A3',
        markingId: 'M2',
      },
    ],
  };
  p = set(p, 'A2', { rows: [{ _id: 'R2', text: 'y' }] });
  return set(p, 'A1', {
    glyph: 'brand:bolt',
    target: { annotationId: 'A2' },
    form: { icon: 'brand:star', link: { annotationId: 'A3' } },
    rows: [
      {
        _id: 'R1',
        text: 'x',
        icon: 'brand:home',
        link: { annotationId: 'A2', key: 'rows', rowId: 'R2' },
      },
      { _id: 'R3', text: 'z', link: { annotationId: 'F1', entryId: 'E1' } },
    ],
  });
}

const M1 = [{ kind: 'm', id: 'M1' } as const];

/** A target with the specialization applied under another layer id, and what the test adds. */
function dest(edit: (p: Project) => Project = (p) => p, theSpec = spec()): Project {
  const applied = applySpecialization(emptyProject(), theSpec, { newId: () => 'TL' });
  const hasChip = theSpec.layers.some((l) =>
    l.annotationTypes.some((t) => t.id === 'chip'),
  );
  const styled = hasChip ? addStyleOf(applied, 'TS1', 'primary') : applied;
  return edit(createIconPack(styled, pack('brand', 'Brand', ['bolt', 'star', 'home'])));
}

function addStyleOf(p: Project, id: string, name: string): Project {
  return addStyle(p, id, { tint: '#00FF00' }, name);
}

const pasted = (p: Project, s = copySnapshot(source(), M1)) =>
  pasteItems(p, s, target(), ids(), new Map(), { foreign: true });

const annotationsOf = (p: Project): Annotation[] =>
  p.annotations.filter((a) => a.markingId.startsWith('copy'));
const byName = (list: Annotation[], type: string | null) =>
  list.filter((a) => (a.type?.typeId ?? null) === type);

describe('copySnapshot: what the copy uses (decision 4)', () => {
  it('lists the specializations the typed annotations, spec layers and styles use', () => {
    const snap = copySnapshot(source(), M1);
    expect(snap.specs).toEqual([{ id: SPEC_ID, name: 'Styles', version: 1 }]);
  });

  it('lists the project icon packs the annotations and styles cite, nested values included', () => {
    const snap = copySnapshot(source(), M1);
    // brand: glyph, form.icon and the table column; `other` is cited by nothing
    expect(snap.iconPacks).toEqual([{ id: 'brand', name: 'Brand' }]);
  });

  it('counts a pack cited only by a style, and ignores library icon names', () => {
    let p = source();
    p = set(p, 'A1', { glyph: 'check' });
    p = addStyle(p, 'ST2', { glyph: 'other:x' }, 'Other style');
    p = {
      ...p,
      annotations: p.annotations.map((a) => (a.id === 'A2' ? { ...a, style: 'ST2' } : a)),
    };
    expect(copySnapshot(p, M1).iconPacks).toEqual([{ id: 'other', name: 'Other' }]);
  });

  it('has no specs and no packs for a copy of free annotations only', () => {
    const p = addAnnotation(
      createMarking(emptyProject(), {
        id: 'M',
        containerId: null,
        rect: { x: 0, y: 0, width: 10, height: 10 },
      }),
      { id: 'F', markingId: 'M', layerId: 'L1' },
    );
    const snap = copySnapshot(p, [{ kind: 'm', id: 'M' }]);
    expect(snap.specs).toEqual([]);
    expect(snap.iconPacks).toEqual([]);
  });

  it('a duplicate snapshot keeps the lists consistent with its narrower annotations', () => {
    let p = source();
    p = createMarking(p, {
      id: 'M4',
      containerId: null,
      rect: { x: 0, y: 500, width: 20, height: 20 },
    });
    // a child of M1 using only a library icon: duplicating it needs no pack
    p = {
      ...p,
      markings: p.markings.map((m) => (m.id === 'M4' ? { ...m, parentId: 'M1' } : m)),
    };
    const dup = duplicateSnapshot(p, 'M4');
    expect(dup.specs).toEqual([]);
    expect(dup.iconPacks).toEqual([]);
    expect(duplicateSnapshot(p, 'M1').iconPacks).toEqual([
      { id: 'brand', name: 'Brand' },
    ]);
  });
});

describe('crossProjectNeeds (decision 5)', () => {
  const snap = () => copySnapshot(source(), M1);

  it('is null when the target has everything', () => {
    expect(crossProjectNeeds(dest(), snap())).toBeNull();
  });

  it('spec-missing: the target applies no specialization with that id', () => {
    expect(crossProjectNeeds(emptyProject(), snap())).toEqual({
      code: 'spec-missing',
      spec: 'Styles',
    });
  });

  it('type-missing: the target version lacks a type the copy uses', () => {
    const lacking = chipSpec((s) => {
      withIcons(s);
      s.version = 2;
      s.layers[0].annotationTypes = s.layers[0].annotationTypes.filter(
        (t: any) => t.id !== 'chip',
      );
    });
    expect(
      crossProjectNeeds(
        dest((p) => p, lacking),
        snap(),
      ),
    ).toEqual({
      code: 'type-missing',
      spec: 'Styles',
      item: 'chip',
    });
  });

  it('type-missing: a spec layer the target version lacks, after the types', () => {
    // a free-annotation-free copy that only has a spec layer in common: the layer is gone in the target
    const lacking = chipSpec((s) => {
      withIcons(s);
      s.layers[0].id = 'renamed';
    });
    const p = dest((x) => x, lacking);
    // the type `chip` still exists in the target (in layer `renamed`), the layer `ui` does not
    expect(crossProjectNeeds(p, snap())).toEqual({
      code: 'type-missing',
      spec: 'Styles',
      item: 'Interface',
    });
  });

  it('icon-pack-missing: a cited pack the target lacks', () => {
    const p = { ...dest(), iconPacks: [] };
    expect(crossProjectNeeds(p, snap())).toEqual({
      code: 'icon-pack-missing',
      pack: 'Brand',
    });
  });

  it('style-missing: a style with no match by id and type or by type and name', () => {
    const p = { ...dest(), styles: [] };
    expect(crossProjectNeeds(p, snap())).toEqual({
      code: 'style-missing',
      style: 'Primary',
      type: 'Chip',
    });
  });

  it('reports the first missing item in the order spec, type, layer, pack, style', () => {
    const noPackNoStyle = { ...dest(), iconPacks: [], styles: [] };
    expect(crossProjectNeeds(noPackNoStyle, snap())?.code).toBe('icon-pack-missing');
    // spec beats everything else
    expect(
      crossProjectNeeds({ ...emptyProject(), iconPacks: [], styles: [] }, snap())?.code,
    ).toBe('spec-missing');
  });
});

describe('pasteItems with foreign (decisions 5 to 8, 10)', () => {
  it('refuses with the code of the first missing resource and writes nothing', () => {
    expect(code(() => pasted(emptyProject()))).toBe('spec-missing');
    expect(code(() => pasted({ ...dest(), iconPacks: [] }))).toBe('icon-pack-missing');
    expect(code(() => pasted({ ...dest(), styles: [] }))).toBe('style-missing');
    const lacking = chipSpec((s) => {
      withIcons(s);
      s.layers[0].annotationTypes = s.layers[0].annotationTypes.filter(
        (t: any) => t.id !== 'chip',
      );
    });
    expect(code(() => pasted(dest((p) => p, lacking)))).toBe('type-missing');
  });

  it('pastes with the spec layer mapped to the target layer of the same spec', () => {
    const { project } = pasted(dest());
    const typed = byName(annotationsOf(project), 'chip');
    expect(typed.length).toBe(2);
    expect(new Set(typed.map((a) => a.layerId))).toEqual(new Set(['TL']));
    expect(LAYER).toBe('LSTYLE'); // the source layer id differs from the target's
  });

  it('a free layer maps by id, then by name ignoring case and spaces, then is created', () => {
    const byId = dest((p) =>
      addLayer(p, { id: 'LF', name: 'Whatever', color: '#112233' }),
    );
    expect(
      annotationsOf(pasted(byId).project).find((a) => a.type === null)?.layerId,
    ).toBe('LF');

    const byNameTarget = dest((p) =>
      addLayer(p, { id: 'LX', name: '  notes ', color: '#112233' }),
    );
    expect(
      annotationsOf(pasted(byNameTarget).project).find((a) => a.type === null)?.layerId,
    ).toBe('LX');

    const created = pasted(dest()).project;
    const layerId = annotationsOf(created).find((a) => a.type === null)?.layerId;
    const layer = created.layers.find((l) => l.id === layerId);
    expect(layer).toMatchObject({
      id: 'LF',
      name: 'Notes',
      color: '#00AA00',
      spec: null,
    });
  });

  it('a created free layer takes a new id when the target uses its id for a spec layer', () => {
    const clash = dest((p) => ({
      ...p,
      layers: p.layers.map((l) => (l.id === 'TL' ? { ...l, id: 'LF' } : l)),
      annotations: [],
    }));
    const { project } = pasted(clash);
    const free = annotationsOf(project).find((a) => a.type === null) as Annotation;
    expect(free.layerId).not.toBe('LF');
    expect(project.layers.find((l) => l.id === free.layerId)).toMatchObject({
      name: 'Notes',
      spec: null,
    });
  });

  it('links an annotation to the target style by id and type, else by type and name', () => {
    const byId = dest((p) => addStyle(p, 'ST1', { tint: '#0000FF' }, 'Renamed'));
    const a1 = (r: Project) =>
      byName(annotationsOf(r), 'chip').find((a) => a.style !== undefined);
    expect(a1(pasted(byId).project)?.style).toBe('ST1');
    // by name: "primary" in the target (TS1), spaces and case ignored
    expect(a1(pasted(dest()).project)?.style).toBe('TS1');
    // the style of an annotation never detaches: its stored values stay as they were
    expect(a1(pasted(dest()).project)?.values?.glyph).toBe('brand:bolt');
  });

  it('remaps a reference inside the copy to the copy, and clears one outside it', () => {
    const { project } = pasted(dest());
    const chips = byName(annotationsOf(project), 'chip');
    const a1 = chips.find((a) => a.style !== undefined) as Annotation;
    const a2 = chips.find((a) => a.style === undefined) as Annotation;
    const v = a1.values as any;
    expect(v.target).toEqual({ annotationId: a2.id });
    expect(v.form.link).toBeNull();
    const free = annotationsOf(project).find((a) => a.type === null) as Annotation;
    const [row1, row2] = v.rows;
    const a2Row = (a2.values as any).rows[0];
    expect(row1.link).toEqual({ annotationId: a2.id, key: 'rows', rowId: a2Row._id });
    expect(a2Row._id).not.toBe('R2');
    expect(row2.link).toEqual({ annotationId: free.id, entryId: free.entries[0]?.id });
    expect(free.entries[0]?.id).not.toBe('E1');
  });

  it('renews and remaps the rows of a table inside an object field', () => {
    const nested = chipSpec((sp) => {
      withIcons(sp);
      const chip = sp.layers[0].annotationTypes[0];
      chip.fields.push({
        key: 'deep',
        type: 'object',
        fields: [
          { key: 'inner', type: 'table', columns: [{ key: 'text', type: 'string' }] },
        ],
      });
    });
    let src = chipProject(nested);
    src = addChip(src, 'B1');
    src = addChip(src, 'B2');
    src = set(src, 'B1', { deep: { inner: [{ _id: 'N1', text: 'a' }] } });
    src = set(src, 'B2', { link: null, target: { annotationId: 'B1' } });
    src = {
      ...src,
      annotations: src.annotations.map((a) =>
        a.id === 'B2'
          ? {
              ...a,
              values: {
                form: { link: { annotationId: 'B1', key: 'deep.inner', rowId: 'N1' } },
              },
            }
          : a,
      ),
    };
    const snap = copySnapshot(src, M1);
    const target1 = dest((p) => p, nested);
    const { project } = pasteItems(target1, snap, target(), ids(), new Map(), {
      foreign: true,
    });
    const chips = annotationsOf(project).filter((a) => a.type?.typeId === 'chip');
    const b1 = chips[0] as Annotation;
    const b2 = chips[1] as Annotation;
    const row = ((b1.values as any).deep.inner as any[])[0];
    expect(row._id).not.toBe('N1');
    expect((b2.values as any).form.link).toEqual({
      annotationId: b1.id,
      key: 'deep.inner',
      rowId: row._id,
    });
  });

  it('keeps a reference outside the copy when the target has that annotation', () => {
    const withA3 = dest((p) => {
      const q = createMarking(p, {
        id: 'TM',
        containerId: null,
        rect: { x: 2000, y: 0, width: 10, height: 10 },
      });
      const a3: Annotation = {
        id: 'A3',
        markingId: 'TM',
        layerId: 'TL',
        name: null,
        parentAnnotationId: null,
        parentRole: null,
        type: { specId: SPEC_ID, typeId: 'chip' },
        values: {},
        entries: [],
      };
      return { ...q, annotations: [...q.annotations, a3] };
    });
    const chips = byName(annotationsOf(pasted(withA3).project), 'chip');
    const a1 = chips.find((a) => a.style !== undefined) as Annotation;
    expect((a1.values as any).form.link).toEqual({ annotationId: 'A3' });
  });

  it('the same-project paste (no foreign) keeps its references and ids as before', () => {
    const s = source();
    const result = pasteItems(s, copySnapshot(s, M1), target(), ids(), new Map());
    const chips = byName(annotationsOf(result.project), 'chip');
    const a1 = chips.find((a) => a.style !== undefined) as Annotation;
    expect((a1.values as any).target).toEqual({ annotationId: 'A2' });
    expect((a1.values as any).form.link).toEqual({ annotationId: 'A3' });
  });

  it('one project change: the result holds the pasted roots and the original is untouched', () => {
    const t = dest();
    const result = pasted(t);
    expect(result.roots).toHaveLength(1);
    expect(t.markings).toHaveLength(0);
    expect(counter('x')()).toBe('x1');
  });
});

describe('the nature of a copied marking follows the target version (decision 9)', () => {
  const withComponent = (declared: boolean) =>
    chipSpec((sp) => {
      withIcons(sp);
      if (declared) sp.layers[0].annotationTypes[0].component = 'components/chip.json';
    });

  it('is materialized only where the target version declares a component', () => {
    const root = (target: Project) => {
      const { project, roots } = pasted(target);
      return materializedIds(project).has(roots[0]?.id as string);
    };
    expect(root(dest((p) => p, withComponent(true)))).toBe(true);
    expect(root(dest((p) => p, withComponent(false)))).toBe(false);
  });
});
