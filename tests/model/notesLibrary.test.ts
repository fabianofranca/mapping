// The bundled notes library (`libraries/notes/`, Spatial markings stage, ME3): the package
// is valid, `index.ts` lists every file in the folder and applying it by default uses the
// common path of any library (`applySpecialization`).
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  NOTES_FILES,
  NOTES_ID,
  NOTES_LIBRARY,
  NOTES_SPEC_FILE,
} from '../../libraries/notes';
import {
  applyBundledLibrary,
  bundledLibraryDiskFiles,
  hasBundledLibrary,
} from '../../src/model/bundledLibrary';
import { validateLibrary } from '../../src/model/library';
import { parseSpecText } from '../../src/model/spec';
import { contrastRatio, rgbOf } from '../../src/model/design/audit/colorMath';
import { ModelError } from '../../src/model/errors';
import {
  addTableRow,
  addTypedAnnotation,
  applySpecialization,
  checkSpecApply,
  addComponentMarking,
  createDrawingCache,
  createMarking,
  drawingValues,
  getAnnotationIssues,
  moveContainer,
  moveMarking,
  setContainerDensity,
  setContainerDrawingMode,
  setFieldValue,
  setTableCell,
  sizeFieldsOf,
  specializationUpdateImpact,
  updateSpecialization,
  type Project,
  type Spec,
} from '../../src/model';
import { approximateMeasurer, instantiate } from '../../src/model/components/instantiate';
import { fitComponentSize } from '../../src/model/components/sizing';
import type { FrameNode, SceneNode, TextNode } from '../../src/model/components/scene';
import { buildCatalog, drawEntry, findEntry } from '../../src/model/catalog';
import { projectNamedLookup } from '../../src/model/projectTokens';
import { frozenNotesSpec, notesCatalog, notesProject } from './notesFixtures';
import { projectWithLayer } from '../support/projectWithLayer';

/** The `formatVersion` of the bundled notes library: the number `suggestions` of the Text's Size need 48 (#5789). */
const NOTES_FORMAT_VERSION = 48;

const ROOT = join(__dirname, '../../libraries/notes');

function listDisk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = join(dir, e.name);
    if (e.isDirectory()) return listDisk(full);
    return [relative(ROOT, full).split('\\').join('/')];
  });
}

function expectCode(fn: () => unknown, code: string): void {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ModelError);
    expect((e as ModelError).code).toBe(code);
    return;
  }
  throw new Error(`expected error ${code}`);
}

/** The package files other than the specialization, sorted. */
const PACKAGE_FILES = [
  'components/bracket.json',
  'components/frame.json',
  'components/line.json',
  'components/note.json',
  'components/text.json',
  'docs/bracket.md',
  'docs/frame.md',
  'docs/line.md',
  'docs/note.md',
  'docs/text.md',
  'icons.json',
];

const project = () =>
  projectWithLayer({
    name: 'P',
    now: '2026-10-22T00:00:00.000Z',
    firstLayer: { id: 'L1', name: 'Layer 1', color: '#336699' },
  });

describe('package libraries/notes', () => {
  it('index.ts lists every file in the folder except index.ts itself', () => {
    const onDisk = listDisk(ROOT)
      .filter((p) => p !== 'index.ts')
      .sort();
    expect([...NOTES_FILES.keys()].sort()).toEqual(onDisk);
  });

  it("the bundled text is the file's text", () => {
    for (const [path, text] of NOTES_FILES) {
      expect(text, path).toBe(readFileSync(join(ROOT, path), 'utf8'));
    }
  });

  it('validates with no error and no warning at the three levels (a bundled library does not open with a warning)', () => {
    const files = [...NOTES_FILES].map(([path, text]) => ({ path, text }));
    const report = validateLibrary({ files, specPath: NOTES_SPEC_FILE });
    expect(report.errors).toEqual([]);
    // The `minSize` (160 × 96) fits the `preview` and the example with short text.
    expect(report.warnings).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary).toMatchObject({ level: 3, types: 5, components: 5, docs: 5 });
  });

  it('the specialization has the floating note first, a component each', () => {
    const parsed = parseSpecText(NOTES_FILES.get(NOTES_SPEC_FILE) ?? '');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.spec.id).toBe('notes');
    const [layer] = parsed.spec.layers;
    expect(layer?.name).toBe('Notes');
    expect(layer?.annotationTypes.map((t) => t.id).slice(0, 2)).toEqual(['note', 'text']);
    const [type] = layer?.annotationTypes ?? [];
    expect(type).toMatchObject({
      id: 'note',
      floating: true,
      labelField: 'title',
      component: 'components/note.json',
      doc: 'docs/note.md',
    });
  });

  it('the note fields, in order: title, tags, text, rows, details, links, noteType, theme, color, accent, icon, author, width, height; none required', () => {
    const type = notesV2().layers[0]!.annotationTypes.find((t) => t.id === 'note')!;
    expect(type.fields.map((f) => f.key)).toEqual([
      'title',
      'tags',
      'text',
      'rows',
      'details',
      'links',
      'noteType',
      'theme',
      'color',
      'accent',
      'icon',
      'author',
      'width',
      'height',
    ]);
    for (const field of type.fields) expect(field.required, field.key).toBeUndefined();
    const field = (key: string) => type.fields.find((f) => f.key === key)!;
    expect(field('details')).toMatchObject({ type: 'string', label: 'Details' });
    expect(field('color')).toMatchObject({
      type: 'color',
      label: 'Color',
      default: '#FFF1A8',
      swatches: ['#FFF1A8', '#D6E8FF', '#D7F5DC', '#FFD9E8', '#FFE0C2', '#E9EAEC'],
    });
    for (const key of ['width', 'height']) {
      expect(field(key), key).toMatchObject({ type: 'number' });
      expect('default' in field(key), key).toBe(false);
    }
    expect(field('width').label).toBe('Width');
    expect(field('height').label).toBe('Height');
    const rows = field('rows');
    expect(rows).toMatchObject({ customColumns: true, sections: true });
    expect(rows.type === 'table' && rows.columns).toMatchObject([
      { key: 'key', type: 'string' },
      { key: 'value', type: 'string' },
    ]);
  });

  it('the note component is formatVersion 4 (repeat and a sizing expression) and the table type, component and document are gone', () => {
    const component = JSON.parse(NOTES_FILES.get('components/note.json') ?? '{}') as {
      formatVersion: number;
    };
    expect(component.formatVersion).toBe(4);
    expect(NOTES_FILES.has('components/tabela.json')).toBe(false);
    expect(NOTES_FILES.has('docs/tabela.md')).toBe(false);
  });

  it('the note document says the table goes beside a screen and is linked by an arrow', () => {
    expect(NOTES_FILES.get('docs/note.md')).toMatch(/arrow/);
    expect(NOTES_FILES.get('docs/note.md')).toMatch(/Rows/);
  });
});

describe('applyBundledLibrary', () => {
  it('applies like any library: copy in specs/notes/, Notes layer and package without the specialization', () => {
    const base = project();
    expect(hasBundledLibrary(base, NOTES_LIBRARY)).toBe(false);
    const applied = applyBundledLibrary(base, NOTES_LIBRARY, { newId: () => 'LN' });
    expect(hasBundledLibrary(applied.project, NOTES_LIBRARY)).toBe(true);
    expect(applied.project.specializations).toEqual([
      expect.objectContaining({
        id: 'notes',
        version: 14,
        file: 'specs/notes/notes.spec.json',
      }),
    ]);
    expect(applied.project.layers.map((l) => l.name)).toEqual(['Layer 1', 'Notes']);
    expect(applied.project.layers[1]?.spec).toEqual({
      specId: 'notes',
      layerId: 'notes',
    });
    expect([...applied.packageFiles.keys()].sort()).toEqual(PACKAGE_FILES);
  });

  it('applying twice fails like any library', () => {
    const { project: once } = applyBundledLibrary(project(), NOTES_LIBRARY);
    expectCode(() => applyBundledLibrary(once, NOTES_LIBRARY), 'spec-already-applied');
  });

  it('bundledLibraryDiskFiles gives every file with the project path', () => {
    const { project: applied } = applyBundledLibrary(project(), NOTES_LIBRARY);
    const files = bundledLibraryDiskFiles(applied, NOTES_LIBRARY);
    expect([...files.keys()].sort()).toEqual(
      ['notes.spec.json', ...PACKAGE_FILES].sort().map((f) => `specs/notes/${f}`),
    );
    expect(JSON.parse(files.get('specs/notes/notes.spec.json') ?? '{}')).toMatchObject({
      id: 'notes',
      formatVersion: NOTES_FORMAT_VERSION,
    });
  });

  it('bundledLibraryDiskFiles without the library applied fails', () => {
    expectCode(() => bundledLibraryDiskFiles(project(), NOTES_LIBRARY), 'not-found');
  });
});

// ---------------------------------------------------------------------------------------------
// The update of an old copy (version 1) takes the project to the current version.

/** The version 1 specialization: version 5 without the table and the text (and `version: 1`). */
function notesV1(): Spec {
  const v5 = frozenNotesSpec(5);
  const layers = v5.layers.map((layer) => ({
    ...layer,
    annotationTypes: layer.annotationTypes.filter(
      (t) => t.id !== 'tabela' && t.id !== 'texto',
    ),
  }));
  return { ...v5, version: 1, layers };
}

function notesV2(): Spec {
  const parsed = parseSpecText(NOTES_FILES.get(NOTES_SPEC_FILE) ?? '');
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

describe('update of the notes library from version 1 to 14', () => {
  function withV1(): Project {
    let p = applySpecialization(project(), notesV1(), { newId: () => 'LN' });
    p = createMarking(p, {
      id: 'N1',
      containerId: null,
      rect: { x: 0, y: 0, width: 240, height: 120 },
      floating: true,
    });
    p = addTypedAnnotation(p, {
      id: 'AN1',
      markingId: 'N1',
      layerId: 'LN',
      type: { specId: NOTES_ID, typeId: 'nota' },
    });
    return setFieldValue(p, 'AN1', 'texto', 'A version 1 note');
  }

  it('v8 breaks nothing for a v1 project: no missing migration, no loss, no new layer, no pending item', () => {
    const p = withV1();
    expect(checkSpecApply(p, notesV2())).toBe('update');
    const impact = specializationUpdateImpact(p, notesV2());
    expect(impact).toMatchObject({
      refused: false,
      comparable: true,
      brokenRefs: 0,
      converted: 0,
      deleted: 0,
    });
    expect(impact.missingMigrations).toEqual([]);
    expect(impact.addedLayers).toEqual([]);
    expect(impact.freedLayers).toEqual([]);
    expect(impact.losses).toEqual([]);
    expect(impact.pending).toEqual([]);
    expect(impact.changes.map((c) => c.code)).toContain('added-type');
  });

  it('updates: the version goes up and the note moves to the English ids with its text', () => {
    const p = withV1();
    const next = updateSpecialization(p, notesV2(), { newId: () => 'X' });
    expect(next.specializations[0]).toMatchObject({ id: NOTES_ID, version: 14 });
    expect(next.layers.map((l) => l.id)).toEqual(p.layers.map((l) => l.id));
    const note = next.annotations.find((a) => a.id === 'AN1')!;
    expect(note.type).toEqual({ specId: NOTES_ID, typeId: 'note' });
    expect(note.values).toMatchObject({ text: 'A version 1 note' });
    expect(note.values?.title ?? null).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// The Note: the annotation and the drawing (colors, rows, the order of the parts).

const NOTE_BOX = { x: 0, y: 0, width: 240, height: 200 };
const NOTE_COLORS = {
  yellow: ['#FFF1A8', '#3B3200'],
  blue: ['#D6E8FF', '#0B2E59'],
  green: ['#D7F5DC', '#0E3B17'],
  pink: ['#FFD9E8', '#5A0F2E'],
  orange: ['#FFE0C2', '#5A2A00'],
  gray: ['#E9EAEC', '#26282B'],
} as const;

describe('Note type', () => {
  const catalog = notesCatalog();
  const component = catalog.get(NOTES_ID)!.byType.get('note')!;
  const type = notesV2().layers[0]!.annotationTypes.find((t) => t.id === 'note')!;

  // As the app hands the values: every field present, empty ones null.
  const empty = {
    title: null,
    tags: null,
    text: null,
    rows: null,
    details: null,
    links: null,
    noteType: null,
    theme: null,
    color: null,
    accent: null,
    icon: null,
    author: null,
    // What the drawing adds to every table and tagSet: the resolved columns (Key, Value) and the tags.
    '$columns:rows': [
      {
        $column_name: 'Key',
        $column_id: 'key',
        $column_type: 'string',
        $column_index: 0,
      },
      {
        $column_name: 'Value',
        $column_id: 'value',
        $column_type: 'string',
        $column_index: 1,
      },
    ],
    '$tags:tags': [],
  };
  const draw = (values: Record<string, unknown>) =>
    instantiate(component, { ...empty, ...values } as never, NOTE_BOX, {
      measure: approximateMeasurer,
    });

  function noteProject(): Project {
    let p = notesProject();
    p = createMarking(p, {
      id: 'T1',
      containerId: null,
      rect: { x: 0, y: 0, width: 240, height: 200 },
      floating: true,
    });
    const layer = p.layers.find((l) => l.spec?.specId === NOTES_ID)!.id;
    p = addTypedAnnotation(p, {
      id: 'AT1',
      markingId: 'T1',
      layerId: layer,
      type: { specId: NOTES_ID, typeId: 'note' },
    });
    p = setFieldValue(p, 'AT1', 'title', 'checkout_started');
    for (const [id, key, value] of [
      ['R1', 'source', 'cart'],
      ['R2', 'total', '149.90'],
    ] as const) {
      p = addTableRow(p, 'AT1', 'rows', id);
      p = setTableCell(p, 'AT1', 'rows', id, 'key', key);
      p = setTableCell(p, 'AT1', 'rows', id, 'value', value);
    }
    return p;
  }

  it('the catalog finds the Note component at formatVersion 4', () => {
    expect(component.formatVersion).toBe(4);
    expect(catalog.get(NOTES_ID)?.byType.has('tabela')).toBe(false);
  });

  it('an empty note is valid, and so is an empty row (no column is required)', () => {
    let p = notesProject();
    p = createMarking(p, {
      id: 'T1',
      containerId: null,
      rect: { x: 0, y: 0, width: 240, height: 140 },
      floating: true,
    });
    const layer = p.layers.find((l) => l.spec?.specId === NOTES_ID)!.id;
    p = addTypedAnnotation(p, {
      id: 'AT1',
      markingId: 'T1',
      layerId: layer,
      type: { specId: NOTES_ID, typeId: 'note' },
    });
    expect(getAnnotationIssues(p, 'AT1')).toEqual([]);
    p = addTableRow(p, 'AT1', 'rows', 'R1');
    expect(getAnnotationIssues(p, 'AT1')).toEqual([]);
  });

  it('draws the title and one row per record, key on the left and value on the right', () => {
    const p = noteProject();
    const annotation = p.annotations.find((a) => a.id === 'AT1')!;
    const { values } = drawingValues(p, annotation, type);
    expect(values.rows).toMatchObject([
      { key: 'source', value: 'cart' },
      { key: 'total', value: '149.90' },
    ]);
    const { root, warnings } = draw(values);
    expect(warnings).toEqual([]);
    const texts = collectTexts(root);
    expect(texts.map((t) => t.text)).toEqual([
      'checkout_started',
      'source',
      'cart',
      'total',
      '149.90',
    ]);
    // Two stacked rows: the second below the first; the key to the left of the value.
    const [, key1, value1, key2] = texts;
    expect(key2!.y).toBeGreaterThan(key1!.y);
    expect(value1!.x).toBeGreaterThan(key1!.x);
    expect(value1!.y).toBe(key1!.y);
    // The value is right-aligned.
    expect(value1!.node.style.align).toBe('right');
  });

  it('with no rows and no texts draws only the title', () => {
    const { root } = draw({ title: 'checkout_started', rows: [] });
    expect(collectTexts(root).map((t) => t.text)).toEqual(['checkout_started']);
  });

  it('with only rows draws neither the title nor the two texts', () => {
    const { root, warnings } = draw({
      rows: [
        { key: 'source', value: 'cart' },
        { key: 'items', value: '3' },
      ],
    });
    expect(warnings).toEqual([]);
    expect(collectTexts(root).map((t) => t.text)).toEqual([
      'source',
      'cart',
      'items',
      '3',
    ]);
  });

  it('the order is title, text, rows, details', () => {
    const { root } = draw({
      title: 'Title',
      text: 'Before',
      rows: [{ key: 'k', value: 'v' }],
      details: 'After',
    });
    const texts = collectTexts(root);
    expect(texts.map((t) => t.text)).toEqual(['Title', 'Before', 'k', 'v', 'After']);
    const ys = texts.map((t) => t.y);
    expect(ys[1]).toBeGreaterThan(ys[0]!);
    expect(ys[2]).toBeGreaterThan(ys[1]!);
    expect(ys[4]).toBeGreaterThan(ys[2]!);
  });

  it('text and details alone: each is drawn when it has a value', () => {
    expect(collectTexts(draw({ text: 'Only text' }).root).map((t) => t.text)).toEqual([
      'Only text',
    ]);
    expect(collectTexts(draw({ details: 'Only after' }).root).map((t) => t.text)).toEqual(
      ['Only after'],
    );
  });

  it.each(Object.entries(NOTE_COLORS))(
    '%s: the fill is the color and every text uses one readable ink over it (decision 36)',
    (_name, [fill]) => {
      const { root } = draw({
        color: fill,
        title: 'T',
        text: 'x',
        rows: [{ key: 'k', value: 'v' }],
        details: 'y',
      });
      expect(root.fills).toEqual([{ type: 'solid', color: fill }]);
      const texts = collectTexts(root);
      expect(texts).toHaveLength(5);
      const inks = new Set(texts.map((t) => JSON.stringify(t.node.fills)));
      expect(inks.size).toBe(1);
      const ink = texts[0]!.node.fills[0] as { color: string };
      expect(contrastRatio(rgbOf(ink.color)!, rgbOf(fill)!)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('an empty color draws yellow, and the field default is the yellow', () => {
    const { root } = draw({ title: 'T', text: 'x' });
    expect(root.fills).toEqual([{ type: 'solid', color: '#FFF1A8' }]);
    const ink = collectTexts(root)[0]!.node.fills[0] as { color: string };
    expect(contrastRatio(rgbOf(ink.color)!, rgbOf('#FFF1A8')!)).toBeGreaterThanOrEqual(
      4.5,
    );
    const field = type.fields.find((f) => f.key === 'color')!;
    expect(field).toMatchObject({ default: '#FFF1A8' });
  });

  it('the color is the same in every drawing mode', () => {
    for (const mode of ['light', 'dark']) {
      let p = setContainerDrawingMode(noteProject(), 'I1', { mode });
      p = setFieldValue(p, 'AT1', 'color', '#D6E8FF');
      const { values } = drawingValues(
        p,
        p.annotations.find((a) => a.id === 'AT1')!,
        type,
      );
      expect(draw(values).root.fills).toEqual([{ type: 'solid', color: '#D6E8FF' }]);
    }
  });
});

interface PlacedText {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly node: TextNode;
}

/** The scene's texts in drawing order, with the absolute position. */
function collectTexts(root: FrameNode): PlacedText[] {
  const out: PlacedText[] = [];
  const visit = (node: SceneNode, ox: number, oy: number): void => {
    const x = ox + node.transform[4];
    const y = oy + node.transform[5];
    if (node.type === 'text') out.push({ text: node.text, x, y, node });
    if (node.type === 'frame') for (const child of node.children) visit(child, x, y);
  };
  visit(root, 0, 0);
  return out;
}

describe('Catalog with the Note', () => {
  const files = [...NOTES_FILES].map(([path, text]) => ({ path, text }));
  const catalog = buildCatalog(files);
  const entry = findEntry(catalog, 'note')!;

  it('the preview stays the title and the text', () => {
    expect(catalog.report.errors).toEqual([]);
    expect(entry.previewValues).toMatchObject({
      title: 'Title',
      text: 'Write your comment here.',
      rows: null,
      details: null,
    });
    expect(findEntry(catalog, 'tabela')).toBeUndefined();
  });

  it('the fields reach the Catalog with the rows column', () => {
    expect(entry.fields.find((f) => f.key === 'rows')).toMatchObject({
      type: 'table',
      columns: [{ key: 'key' }, { key: 'value' }],
    });
  });

  it('draws the Note preview with no warning', () => {
    const drawing = drawEntry(entry, entry.previewValues ?? {}, approximateMeasurer);
    expect(drawing?.warnings).toEqual([]);
    const texts: string[] = [];
    const visit = (node: SceneNode): void => {
      if (node.type === 'text') texts.push(node.text);
      if (node.type === 'frame') node.children.forEach(visit);
    };
    if (drawing) visit(drawing.root);
    expect(texts).toEqual(['Title', 'Write your comment here.']);
  });
});

// ---------------------------------------------------------------------------------------------
// The Text type: plain text, a non-floating type with a component.

describe('Text type: the specialization', () => {
  it('the package lists the 12 files of the folder', () => {
    expect([...NOTES_FILES.keys()].sort()).toEqual(
      ['notes.spec.json', ...PACKAGE_FILES].sort(),
    );
  });

  it('is not floating, its label is the text, and the fields and options are those of the decision', () => {
    const type = notesV2().layers[0]!.annotationTypes.find((t) => t.id === 'text')!;
    expect(type.floating).toBeUndefined();
    expect(type).toMatchObject({
      id: 'text',
      name: 'Text',
      labelField: 'text',
      component: 'components/text.json',
      doc: 'docs/text.md',
    });
    expect(type.fields.map((f) => f.key)).toEqual([
      'text',
      'size',
      'weight',
      'color',
      'width',
      'fixedWidth',
      'family',
      'align',
    ]);
    const field = (key: string) => type.fields.find((f) => f.key === key)!;
    expect(field('text')).toMatchObject({ type: 'string', required: true });
    expect(field('size')).toMatchObject({
      type: 'number',
      suggestions: [10, 12, 14, 16, 20, 24, 32, 48, 64],
      default: 14,
    });
    expect(field('color')).toMatchObject({ type: 'string' });
    for (const key of ['weight', 'color', 'width', 'fixedWidth', 'family', 'align']) {
      expect(field(key).required, key).toBeUndefined();
      expect('default' in field(key), key).toBe(false);
    }
    const options = (key: string) => (field(key) as { options?: string[] }).options;
    expect(field('weight').type).toBe('enum');
    expect(options('weight')).toEqual(['regular', 'medium', 'semibold', 'bold']);
    expect(field('width').type).toBe('enum');
    expect(options('width')).toEqual(['auto', 'fixed']);
    expect(field('fixedWidth')).toMatchObject({
      type: 'number',
      label: 'Fixed width',
      visibleWhen: { width: 'fixed' },
    });
    expect(field('family')).toMatchObject({ type: 'string', label: 'Family' });
    expect(field('align')).toMatchObject({ type: 'enum', label: 'Alignment' });
    expect(options('align')).toEqual(['start', 'center', 'end']);
    expect(field('color').description).not.toMatch(/not checked/);
    expect(type.examples).toEqual([
      {
        name: 'Column label',
        values: { text: 'enabled', size: 12, color: '#49454F' },
      },
    ]);
  });

  it('the component preview has only the text', () => {
    const component = JSON.parse(NOTES_FILES.get('components/text.json') ?? '{}') as {
      formatVersion: number;
      preview: Record<string, unknown>;
    };
    expect(component.formatVersion).toBe(4);
    expect(component.preview).toEqual({ text: 'Text' });
  });
});

describe('Text type: the drawing and the fit', () => {
  const catalog = notesCatalog();
  const component = catalog.get(NOTES_ID)!.byType.get('text')!;
  const type = notesV2().layers[0]!.annotationTypes.find((t) => t.id === 'text')!;
  const measure = { measure: approximateMeasurer };

  function textProject(values: Record<string, string | number>): Project {
    const p = addComponentMarking(
      notesProject(),
      catalog,
      {
        markingId: 'X1',
        annotationId: 'AX1',
        containerId: null,
        parentId: null,
        specId: NOTES_ID,
        typeId: 'text',
        rect: { x: 0, y: 0, width: 200, height: 40 },
        values,
      },
      approximateMeasurer,
    );
    return p;
  }

  function drawnText(values: Record<string, string | number>): TextNode {
    const p = textProject(values);
    const annotation = p.annotations.find((a) => a.id === 'AX1')!;
    const drawn = drawingValues(p, annotation, type).values;
    const { root, warnings } = instantiate(
      component,
      drawn,
      { x: 0, y: 0, width: 200, height: 40 },
      measure,
    );
    expect(warnings).toEqual([]);
    const [node] = collectTexts(root);
    return node!.node;
  }

  const fit = (
    values: Record<string, string | number>,
    base?: { width: number; height: number },
  ) =>
    fitComponentSize(component, values as never, measure, base ? { base } : {}) as {
      width: number;
      height: number;
    };

  it('the component is a bare frame: no fill, border, shadow or padding', () => {
    const { root } = instantiate(
      component,
      { text: 'Hello' },
      { x: 0, y: 0, width: 120, height: 20 },
      measure,
    );
    expect(root.fills).toEqual([]);
    expect(root.stroke).toBeUndefined();
    expect(root.effects).toEqual([]);
  });

  it('auto: the box fits one line of the text', () => {
    const one = fit({ text: 'enabled' });
    const measured = approximateMeasurer(
      'enabled',
      {
        family: '',
        size: 14,
        weight: 400,
        lineHeight: undefined,
        letterSpacing: 0,
      } as never,
      undefined,
    );
    expect(one.width).toBe(Math.ceil(measured.width - 1e-6));
    expect(one.height).toBeGreaterThan(0);
  });

  it('auto: two typed lines fit two lines, as wide as the longer one', () => {
    const one = fit({ text: 'Line 1' });
    const two = fit({ text: 'Line 1\nLine 2' });
    expect(two.width).toBe(one.width);
    expect(Math.abs(two.height - 2 * one.height)).toBeLessThanOrEqual(1);
    const uneven = fit({ text: 'Hi\nA longer line' });
    expect(uneven.width).toBe(fit({ text: 'A longer line' }).width);
  });

  it('auto: a long text does not wrap by itself', () => {
    const long = 'a long text that would wrap at any narrow width of the marking';
    const fitted = fit({ text: long }, { width: 60, height: 20 });
    expect(fitted.width).toBeGreaterThan(60);
    expect(fitted.height).toBe(fit({ text: 'x' }).height);
  });

  it('fixed: the width stays and the height follows the wrapped lines', () => {
    const long = 'a long text that wraps at the width of the marking when it is fixed';
    const fitted = fit({ text: long, width: 'fixed', fixedWidth: 100 });
    expect(fitted.width).toBe(100);
    expect(fitted.height).toBeGreaterThan(fit({ text: 'x' }).height * 2);
    const wider = fit({ text: long, width: 'fixed', fixedWidth: 400 });
    expect(wider.width).toBe(400);
    expect(wider.height).toBeLessThan(fitted.height);
  });

  it('draws the size and the weight written', () => {
    const node = drawnText({ text: 'Title', size: 20, weight: 'bold' });
    expect(node.style.fontSize).toBe(20);
    expect(node.style.fontWeight).toBe(700);
  });

  it('the weights are 400, 500, 600 and 700', () => {
    const weights = ['regular', 'medium', 'semibold', 'bold'].map(
      (weight) => drawnText({ text: 'T', weight }).style.fontWeight,
    );
    expect(weights).toEqual([400, 500, 600, 700]);
  });

  it('empty fields draw 14, 400 and #1F1F1F, with no wrap', () => {
    const node = drawnText({ text: 'Plain' });
    expect(node.style.fontSize).toBe(14);
    expect(node.style.fontWeight).toBe(400);
    expect(node.fills).toEqual([{ type: 'solid', color: '#1F1F1F' }]);
    expect(node.style.wrap).toBe('none');
  });

  it('the color written is the one drawn, and fixed wraps by word', () => {
    const node = drawnText({ text: 'Colored', color: '#49454F', width: 'fixed' });
    expect(node.fills).toEqual([{ type: 'solid', color: '#49454F' }]);
    expect(node.style.wrap).toBeUndefined();
  });

  it('with no library token of that name: a literal color is used as is, a name that resolves to nothing draws #1F1F1F', () => {
    expect(drawnText({ text: 'Odd', color: '#FF0000' }).fills).toEqual([
      { type: 'solid', color: '#FF0000' },
    ]);
    expect(drawnText({ text: 'Odd', color: 'banana' }).fills).toEqual([
      { type: 'solid', color: '#1F1F1F' },
    ]);
  });

  /** The text drawn with the notes project plus a library that declares tokens. */
  function withTokens(values: Record<string, string>): TextNode {
    const base = notesProject();
    const p: Project = {
      ...base,
      specializations: [
        ...base.specializations,
        {
          id: 'theme',
          spec: {
            layers: [],
            types: [],
            tokens: {
              values: {
                'on-surface': '#102030',
                'font-brand': '"Brand Sans", sans-serif',
              },
            },
          },
        } as never,
      ],
    };
    const all = {
      size: null,
      weight: null,
      color: null,
      width: null,
      family: null,
      align: null,
    };
    const { root, warnings } = instantiate(
      component,
      { ...all, ...values } as never,
      { x: 0, y: 0, width: 200, height: 40 },
      {
        measure: approximateMeasurer,
        tokenNamed: projectNamedLookup(p, component, null),
      },
    );
    expect(warnings).toEqual([]);
    return collectTexts(root)[0]!.node;
  }

  it('color names a color token of an applied library: on-surface draws its value', () => {
    expect(withTokens({ text: 'T', color: 'on-surface' }).fills).toEqual([
      { type: 'solid', color: '#102030' },
    ]);
    expect(withTokens({ text: 'T', color: '#FF0000' }).fills).toEqual([
      { type: 'solid', color: '#FF0000' },
    ]);
    expect(withTokens({ text: 'T', color: 'banana' }).fills).toEqual([
      { type: 'solid', color: '#1F1F1F' },
    ]);
  });

  it('family: empty draws font-sans, font-mono the embedded mono, a token of a library its value and a stack as it is', () => {
    expect(withTokens({ text: 'T' }).style.fontFamily).toBe(
      drawnText({ text: 'T' }).style.fontFamily,
    );
    expect(withTokens({ text: 'T', family: 'font-mono' }).style.fontFamily).toBe(
      '"Mapping Mono", monospace',
    );
    expect(withTokens({ text: 'T', family: 'font-brand' }).style.fontFamily).toBe(
      '"Brand Sans", sans-serif',
    );
    expect(withTokens({ text: 'T', family: 'Roboto Mono' }).style.fontFamily).toMatch(
      /Roboto Mono/,
    );
    expect(withTokens({ text: 'T', family: 'font-sans' }).style.fontFamily).toBe(
      withTokens({ text: 'T' }).style.fontFamily,
    );
  });

  it('align: center with a fixed width centers the lines; end goes right and start left', () => {
    const fixed = { text: 'Centered', width: 'fixed' };
    expect(drawnText({ ...fixed, align: 'center' }).style.align).toBe('center');
    expect(drawnText({ ...fixed, align: 'end' }).style.align).toBe('right');
    expect(drawnText({ ...fixed, align: 'start' }).style.align).toBe('left');
    expect(drawnText({ ...fixed }).style.align).toBe('left');
  });

  it('density 2 doubles the font size, as for any component', () => {
    let p = setContainerDensity(notesProject(), 'I1', 2);
    p = addComponentMarking(
      p,
      catalog,
      {
        markingId: 'X1',
        annotationId: 'AX1',
        containerId: 'I1',
        parentId: null,
        specId: NOTES_ID,
        typeId: 'text',
        rect: { x: 10, y: 10, width: 200, height: 40 },
        values: { text: 'Dense', size: 20 },
      },
      approximateMeasurer,
    );
    const scene = createDrawingCache()(p, catalog, approximateMeasurer, 0).get('X1')!;
    const [node] = collectTexts(scene.root);
    expect(node!.node.style.fontSize).toBe(20);
    expect(scene.root.transform.slice(0, 4)).toEqual([2, 0, 0, 2]);
    // The drawn size in image pixels: unit size times the scale of the root.
    expect(node!.node.style.fontSize * scene.root.transform[0]).toBe(40);
  });
});

describe('Text type: the space', () => {
  const catalog = notesCatalog();
  const add = (
    p: Project,
    id: string,
    containerId: string | null,
    rect?: { x: number; y: number; width: number; height: number },
  ): Project =>
    addComponentMarking(
      p,
      catalog,
      {
        markingId: id,
        annotationId: `A-${id}`,
        containerId,
        parentId: null,
        specId: NOTES_ID,
        typeId: 'text',
        ...(rect ? { rect } : {}),
        values: { text: 'Label' },
      },
      approximateMeasurer,
    );
  const get = (p: Project, id: string) => p.markings.find((m) => m.id === id)!;
  const area = (p: Project) => {
    const { placement, width, height } = p.containers.find((c) => c.id === 'I1')!;
    return {
      x: placement.x,
      y: placement.y,
      width: width * placement.scale,
      height: height * placement.scale,
    };
  };

  it('on the canvas it is born not floating', () => {
    const p = add(notesProject(), 'X1', null, {
      x: 5000,
      y: 5000,
      width: 80,
      height: 20,
    });
    expect(get(p, 'X1')).toMatchObject({ containerId: null, floating: false });
  });

  it('in I1 it is born in the container space, not floating', () => {
    const p = add(notesProject(), 'X1', 'I1', { x: 20, y: 30, width: 80, height: 20 });
    expect(get(p, 'X1')).toMatchObject({
      containerId: 'I1',
      floating: false,
      rect: { x: 20, y: 30, width: 80, height: 20 },
    });
  });

  it('a canvas text moved entirely inside I1 settles into I1', () => {
    const base = notesProject();
    const box = area(base);
    const start = { x: box.x + box.width + 400, y: box.y, width: 80, height: 20 };
    let p = add(base, 'X1', null, start);
    expect(get(p, 'X1').containerId).toBeNull();
    p = moveMarking(p, 'X1', box.x + 50 - start.x, 0);
    expect(get(p, 'X1')).toMatchObject({ containerId: 'I1', floating: false });
    expect(get(p, 'X1').rect.width).toBe(80);
  });

  it('a text inside I1 keeps its rect in container pixels when I1 is moved', () => {
    const rect = { x: 40, y: 60, width: 80, height: 20 };
    const p = add(notesProject(), 'X1', 'I1', rect);
    const { placement } = p.containers.find((c) => c.id === 'I1')!;
    const moved = moveContainer(p, 'I1', placement.x + 300, placement.y + 200);
    expect(get(moved, 'X1')).toMatchObject({ containerId: 'I1', rect });
  });
});

// ---------------------------------------------------------------------------------------------
// Frame, Bracket and Line: the decorative types (stage #2826, decision 11).

describe('Decorative notes types: the specialization', () => {
  const layerTypes = () => notesV2().layers[0]!.annotationTypes;
  const typeOf = (id: string) => layerTypes().find((t) => t.id === id);

  it('the package lists the 12 files of the folder and validates with no error and no warning', () => {
    const files = [...NOTES_FILES].map(([path, text]) => ({ path, text }));
    const report = validateLibrary({ files, specPath: NOTES_SPEC_FILE });
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.summary).toMatchObject({ level: 3, types: 5, components: 5, docs: 5 });
    for (const id of ['frame', 'bracket', 'line']) {
      expect(NOTES_FILES.has(`components/${id}.json`), id).toBe(true);
      expect(NOTES_FILES.has(`docs/${id}.md`), id).toBe(true);
    }
  });

  it('is version 14 at formatVersion 48, with the three types after the text', () => {
    const spec = notesV2();
    expect(spec.version).toBe(14);
    expect(spec.formatVersion).toBe(NOTES_FORMAT_VERSION);
    expect(layerTypes().map((t) => t.id)).toEqual([
      'note',
      'text',
      'frame',
      'bracket',
      'line',
    ]);
  });

  it('the note title, text and details accept mentions; no other field does', () => {
    const withMentions = (id: string) =>
      typeOf(id)!
        .fields.filter((f) => f.type === 'string' && f.mentions === true)
        .map((f) => f.key);
    expect(withMentions('note')).toEqual(['title', 'text', 'details']);
    for (const id of ['text', 'frame', 'bracket', 'line'])
      expect(withMentions(id), id).toEqual([]);
  });

  it('the three types are decorative, not floating and have no code', () => {
    for (const id of ['frame', 'bracket', 'line']) {
      const type = typeOf(id)!;
      expect(type.decorative, id).toBe(true);
      expect(type.floating, id).toBeFalsy();
      expect(type.code, id).toBeUndefined();
      expect(type.component, id).toBe(`components/${id}.json`);
      expect(type.doc, id).toBe(`docs/${id}.md`);
      expect(type.examples?.length, id).toBe(1);
    }
    expect(typeOf('note')!.decorative).toBeFalsy();
    expect(typeOf('text')!.decorative).toBeFalsy();
  });

  it('the fields, in order, none required', () => {
    const keys = (id: string) => typeOf(id)!.fields.map((f) => f.key);
    const size = ['width', 'height'];
    expect(keys('frame')).toEqual([
      'color',
      'thickness',
      'style',
      'radius',
      'fill',
      ...size,
    ]);
    expect(keys('bracket')).toEqual(['color', 'thickness', 'style', 'open', ...size]);
    expect(keys('line')).toEqual(['color', 'thickness', 'style', 'orientation', ...size]);
    for (const id of ['frame', 'bracket', 'line']) {
      expect(
        typeOf(id)!.fields.some((f) => f.required),
        id,
      ).toBe(false);
      const style = typeOf(id)!.fields.find((f) => f.key === 'style')!;
      expect((style as { options?: string[] }).options).toEqual(['solid', 'dashed']);
    }
    expect((typeOf('bracket')!.fields[3] as { options?: string[] }).options).toEqual([
      'right',
      'left',
      'bottom',
      'top',
    ]);
    expect((typeOf('line')!.fields[3] as { options?: string[] }).options).toEqual([
      'horizontal',
      'vertical',
    ]);
    expect(typeOf('frame')!.fields[4]!.label).toBe('Fill');
  });

  it('the default sizes are 160 × 120, 16 × 120 and 160 × 8', () => {
    const catalog = notesCatalog();
    const size = (id: string) => catalog.get(NOTES_ID)!.byType.get(id)!.size;
    expect(size('frame')).toEqual({ width: 160, height: 120 });
    expect(size('bracket')).toEqual({ width: 16, height: 120 });
    expect(size('line')).toEqual({ width: 160, height: 8 });
  });

  it('the update from version 6 renames the types and fields: no missing migration, no loss, no pending item', () => {
    let p = applySpecialization(project(), frozenNotesSpec(6), { newId: () => 'LN' });
    p = createMarking(p, {
      id: 'T1',
      containerId: null,
      rect: { x: 0, y: 0, width: 120, height: 20 },
    });
    p = addTypedAnnotation(p, {
      id: 'AT1',
      markingId: 'T1',
      layerId: 'LN',
      type: { specId: NOTES_ID, typeId: 'texto' },
    });
    p = setFieldValue(p, 'AT1', 'texto', 'Label');
    expect(checkSpecApply(p, notesV2())).toBe('update');
    const impact = specializationUpdateImpact(p, notesV2());
    expect(impact).toMatchObject({
      refused: false,
      comparable: true,
      brokenRefs: 0,
      converted: 0,
      deleted: 0,
    });
    expect(impact.missingMigrations).toEqual([]);
    expect(impact.losses).toEqual([]);
    expect(impact.pending).toEqual([]);
    const next = updateSpecialization(p, notesV2(), { newId: () => 'X' });
    expect(next.specializations[0]).toMatchObject({ id: NOTES_ID, version: 14 });
    const text = next.annotations.find((a) => a.id === 'AT1')!;
    expect(text.type).toEqual({ specId: NOTES_ID, typeId: 'text' });
    expect(text.values).toMatchObject({ text: 'Label' });
    expect(next.markings).toEqual(p.markings);
  });
});

describe('Decorative notes types: the drawing', () => {
  const catalog = notesCatalog();
  const BOX = { x: 0, y: 0, width: 160, height: 120 };
  const comp = (id: string) => catalog.get(NOTES_ID)!.byType.get(id)!;
  const emptyFields = {
    frame: { color: null, thickness: null, style: null, radius: null, fill: null },
    bracket: { color: null, thickness: null, style: null, open: null },
    line: { color: null, thickness: null, style: null, orientation: null },
  } as const;

  function draw(
    id: keyof typeof emptyFields,
    values: Record<string, unknown> = {},
    box = BOX,
    tokens?: Project,
  ) {
    const component = comp(id);
    const { root, warnings } = instantiate(
      component,
      { ...emptyFields[id], ...values } as never,
      box,
      {
        measure: approximateMeasurer,
        ...(tokens ? { tokenNamed: projectNamedLookup(tokens, component, null) } : {}),
      },
    );
    expect(warnings).toEqual([]);
    return root;
  }

  /** The stroke's color: `none` when there is no stroke or it has no paint. */
  const strokeColor = (node: FrameNode): string => {
    const paint = node.stroke?.paints[0];
    return paint?.type === 'solid' ? paint.color : 'none';
  };

  /** Every frame of the scene, root first. */
  function frames(node: SceneNode): FrameNode[] {
    if (node.type !== 'frame') return [];
    return [node, ...node.children.flatMap(frames)];
  }

  it('the Frame with empty fields: a stroke of 1 on the four sides, #79747E, solid, no fill', () => {
    const root = draw('frame');
    expect(root.fills).toEqual([]);
    expect(strokeColor(root)).toBe('#79747E');
    expect(root.stroke).toMatchObject({ width: 1, align: 'inside' });
    expect(root.stroke?.sides).toBeUndefined();
    expect(root.stroke?.dash ?? []).toEqual([]);
    expect(root.cornerRadius).toBe(0);
    expect([root.width, root.height]).toEqual([160, 120]);
  });

  it('the Frame draws what the fields say: color, width, dash and corner radius', () => {
    const root = draw('frame', {
      color: '#FF0000',
      thickness: 3,
      style: 'dashed',
      radius: 8,
    });
    expect(strokeColor(root)).toBe('#FF0000');
    expect(root.stroke).toMatchObject({ width: 3, dash: [6, 4] });
    expect(root.cornerRadius).toBe(8);
  });

  it('the Frame fill: a #RRGGBB fills the box; with no value or an unknown name there is no fill', () => {
    expect(draw('frame', { fill: '#E8F0FE' }).fills).toEqual([
      { type: 'solid', color: '#E8F0FE' },
    ]);
    expect(draw('frame', { fill: 'banana' }).fills).toEqual([]);
    expect(draw('frame', { fill: '' }).fills).toEqual([]);
  });

  it('the Frame fill and color name a color token of an applied library', () => {
    const base = notesProject();
    const p: Project = {
      ...base,
      specializations: [
        ...base.specializations,
        {
          id: 'theme',
          spec: {
            layers: [],
            types: [],
            tokens: { values: { surface: '#102030', line: '#405060' } },
          },
        } as never,
      ],
    };
    const root = draw('frame', { fill: 'surface', color: 'line' }, BOX, p);
    expect(root.fills).toEqual([{ type: 'solid', color: '#102030' }]);
    expect(strokeColor(root)).toBe('#405060');
  });

  it('thickness 0 draws no outline: the stroke color is none, not a width of 0', () => {
    const root = draw('frame', { fill: '#E8F0FE', thickness: 0 });
    expect(root.fills).toEqual([{ type: 'solid', color: '#E8F0FE' }]);
    expect(strokeColor(root)).toBe('none');
  });

  it('the Bracket with empty fields opens to the right: left, top and bottom', () => {
    const box = { x: 0, y: 0, width: 16, height: 120 };
    const root = draw('bracket', {}, box);
    expect(strokeColor(root)).toBe('#79747E');
    expect(root.stroke?.width).toBe(1);
    expect([...(root.stroke?.sides ?? [])].sort()).toEqual(['bottom', 'left', 'top']);
  });

  it.each([
    ['right', ['bottom', 'left', 'top']],
    ['left', ['bottom', 'right', 'top']],
    ['bottom', ['left', 'right', 'top']],
    ['top', ['bottom', 'left', 'right']],
  ])('the Bracket open %s strokes %j', (open, sides) => {
    const root = draw('bracket', { open }, { x: 0, y: 0, width: 16, height: 120 });
    expect([...(root.stroke?.sides ?? [])].sort()).toEqual(sides);
  });

  it('the Bracket is dashed with dashed and has no outline at thickness 0', () => {
    const box = { x: 0, y: 0, width: 16, height: 120 };
    expect(draw('bracket', { style: 'dashed' }, box).stroke?.dash).toEqual([6, 4]);
    expect(strokeColor(draw('bracket', { thickness: 0 }, box))).toBe('none');
  });

  /** The line node: the one frame with a stroke, other than the root. */
  function lineOf(root: FrameNode): FrameNode {
    const withStroke = frames(root).filter(
      (f) => f !== root && strokeColor(f) !== 'none',
    );
    expect(withStroke).toHaveLength(1);
    return withStroke[0]!;
  }

  it('the Line with empty fields is horizontal: along the whole width, through the middle', () => {
    const box = { x: 0, y: 0, width: 160, height: 8 };
    const line = lineOf(draw('line', {}, box));
    expect(line.width).toBe(160);
    expect(line.height).toBe(1);
    expect(line.transform[5] + line.height / 2).toBeCloseTo(4, 0);
    expect(strokeColor(line)).toBe('#79747E');
    expect(line.stroke?.width).toBe(1);
  });

  it('the Line vertical goes along the whole height, through the middle', () => {
    const box = { x: 0, y: 0, width: 8, height: 120 };
    const line = lineOf(draw('line', { orientation: 'vertical' }, box));
    expect(line.height).toBe(120);
    expect(line.width).toBe(1);
    expect(line.transform[4] + line.width / 2).toBeCloseTo(4, 0);
  });

  it('the Line is dashed with dashed, thicker with thickness and absent at 0', () => {
    const box = { x: 0, y: 0, width: 160, height: 8 };
    const dashed = lineOf(draw('line', { style: 'dashed', thickness: 2 }, box));
    expect(dashed.stroke).toMatchObject({ width: 2, dash: [6, 4] });
    const none = frames(draw('line', { thickness: 0 }, box)).filter(
      (f) => strokeColor(f) !== 'none',
    );
    expect(none).toEqual([]);
  });

  it('every decorative type draws with empty fields and no warning in the Catalog', () => {
    const entry = notesCatalog().get(NOTES_ID)!;
    for (const id of ['frame', 'bracket', 'line']) {
      expect(entry.byType.has(id), id).toBe(true);
    }
  });
});

describe('Decorative notes types: the markings they create', () => {
  const catalog = notesCatalog();

  it('adding a Frame, a Bracket and a Line creates decorative, non-floating markings at the back', () => {
    let p = notesProject();
    p = createMarking(p, {
      id: 'S1',
      containerId: 'I1',
      rect: { x: 100, y: 100, width: 50, height: 50 },
    });
    for (const [i, id] of ['frame', 'bracket', 'line'].entries()) {
      p = addComponentMarking(
        p,
        catalog,
        {
          markingId: `D${i}`,
          annotationId: `AD${i}`,
          containerId: 'I1',
          parentId: null,
          specId: NOTES_ID,
          typeId: id,
          rect: { x: 50, y: 50 + i * 200, width: 300, height: 100 },
          values: {},
        },
        approximateMeasurer,
      );
      const m = p.markings.find((x) => x.id === `D${i}`)!;
      expect(m.decorative, id).toBe(true);
      expect(m.floating ?? false, id).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Version 8: English ids (decision 28) and the size fields (stage #3136, MZ5).

/** Every Portuguese id, key or value the library had before version 8 (decision 28). */
const PORTUGUESE_IDS = [
  'nota',
  'notas',
  'texto',
  'moldura',
  'colchete',
  'linha',
  'titulo',
  'linhas',
  'chave',
  'valor',
  'textoDepois',
  'cor',
  'tamanho',
  'peso',
  'largura',
  'familia',
  'alinhamento',
  'espessura',
  'estilo',
  'raio',
  'fundo',
  'aberto',
  'orientacao',
  'fixa',
  'solido',
  'tracejado',
  'direita',
  'esquerda',
  'baixo',
  'cima',
];

describe('English ids of the notes library', () => {
  it('the package validates at formatVersion 48', () => {
    const spec = notesV2();
    expect(spec).toMatchObject({
      id: 'notes',
      version: 14,
      formatVersion: NOTES_FORMAT_VERSION,
    });
    const files = [...NOTES_FILES].map(([path, text]) => ({ path, text }));
    const report = validateLibrary({ files, specPath: NOTES_SPEC_FILE });
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(NOTES_ID).toBe('notes');
    expect(NOTES_SPEC_FILE).toBe('notes.spec.json');
    expect(NOTES_LIBRARY.formerIds).toEqual(['notas']);
  });

  it('keeps no Portuguese id, key or value in the spec, the components or the file names', () => {
    const found: string[] = [];
    const walk = (value: unknown, where: string): void => {
      if (typeof value === 'string') {
        if (PORTUGUESE_IDS.includes(value)) found.push(`${where} = ${value}`);
      } else if (Array.isArray(value)) {
        value.forEach((item, i) => walk(item, `${where}[${i}]`));
      } else if (value !== null && typeof value === 'object') {
        for (const [key, item] of Object.entries(value)) {
          if (PORTUGUESE_IDS.includes(key)) found.push(`${where}.${key}`);
          // `description`, `label` and the like are prose: only ids, keys and values count.
          // The migrations name the old ids on purpose (the old side of every step).
          if (!['description', 'label', 'name', 'migrations'].includes(key)) {
            walk(item, `${where}.${key}`);
          }
        }
      }
    };
    for (const [path, text] of NOTES_FILES) {
      expect(PORTUGUESE_IDS, path).not.toContain(path.replace(/^.*\/|\..*$/g, ''));
      if (path.endsWith('.json')) walk(JSON.parse(text), path);
    }
    expect(found).toEqual([]);
  });

  it('keeps no old key in the documents', () => {
    for (const [path, text] of NOTES_FILES) {
      if (!path.endsWith('.md')) continue;
      for (const word of PORTUGUESE_IDS) {
        expect(text, `${path}: ${word}`).not.toMatch(new RegExp(`\\b${word}\\b`));
      }
    }
  });

  it('declares one migration from each earlier version 1..7 to 10 and 10..12 to 13 and 13 to 14', () => {
    expect(notesV2().migrations?.map((m) => [m.from, m.to])).toEqual([
      ...[1, 2, 3, 4, 5, 6, 7].map((from) => [from, 10]),
      ...[10, 11, 12].map((from) => [from, 13]),
      [13, 14],
    ]);
  });
});

describe('Size fields of the notes library', () => {
  const catalog = notesCatalog();
  const spec = notesV2();
  const field = (typeId: string, key: string) =>
    spec.layers[0]!.annotationTypes.find((t) => t.id === typeId)!.fields.find(
      (f) => f.key === key,
    );

  it.each(['frame', 'bracket', 'line', 'note'])(
    '%s has Width and Height number fields with no default',
    (typeId) => {
      for (const [key, label] of [
        ['width', 'Width'],
        ['height', 'Height'],
      ] as const) {
        expect(field(typeId, key), `${typeId}.${key}`).toMatchObject({
          type: 'number',
          label,
        });
        expect('default' in (field(typeId, key) ?? {})).toBe(false);
      }
    },
  );

  it('Text has a Fixed width visible only while its width is fixed', () => {
    expect(field('text', 'fixedWidth')).toMatchObject({
      type: 'number',
      label: 'Fixed width',
      visibleWhen: { width: 'fixed' },
    });
    expect('default' in (field('text', 'fixedWidth') ?? {})).toBe(false);
  });

  it('the components size by their fields (the Text only while fixed, hug otherwise)', () => {
    const sizing = (id: string) =>
      catalog.get(NOTES_ID)!.byType.get(id)!.sizing as Record<string, unknown>;
    for (const id of ['frame', 'bracket', 'line']) {
      expect(sizing(id), id).toEqual({
        width: { $field: 'width' },
        height: { $field: 'height' },
      });
    }
    // The note follows its fields too, except the compact card, which is always 40 high.
    expect(sizing('note')).toEqual({
      width: { $field: 'width' },
      height: {
        $if: { $eq: ['noteType', 'compact card'] },
        then: 40,
        else: { $field: 'height' },
      },
    });
    expect(sizing('text')).toEqual({
      width: {
        $switch: 'width',
        cases: { fixed: { $field: 'fixedWidth' } },
        default: 'hug',
      },
      height: 'hug',
    });
  });

  function marked(typeId: string, values: Record<string, string | number>): Project {
    return addComponentMarking(
      notesProject(),
      catalog,
      {
        markingId: 'X1',
        annotationId: 'AX1',
        containerId: null,
        parentId: null,
        specId: NOTES_ID,
        typeId,
        rect: { x: 0, y: 0, width: 200, height: 100 },
        values,
      },
      approximateMeasurer,
    );
  }

  it('a Frame born from the Palette gets width and height equal to its size', () => {
    const p = addComponentMarking(
      notesProject(),
      catalog,
      {
        markingId: 'X1',
        annotationId: 'AX1',
        containerId: null,
        parentId: null,
        specId: NOTES_ID,
        typeId: 'frame',
      },
      approximateMeasurer,
    );
    const values = p.annotations.find((a) => a.id === 'AX1')?.values;
    expect(values).toMatchObject({ width: 160, height: 120 });
  });

  it.each(['frame', 'bracket', 'line', 'note'])('%s resizes on both axes', (typeId) => {
    expect(sizeFieldsOf(marked(typeId, {}), catalog, 'X1')).toEqual({
      width: 'width',
      height: 'height',
    });
  });

  it('Text resizes in width only when its width is fixed', () => {
    expect(sizeFieldsOf(marked('text', { text: 'T' }), catalog, 'X1')).toEqual({});
    expect(
      sizeFieldsOf(marked('text', { text: 'T', width: 'auto' }), catalog, 'X1'),
    ).toEqual({});
    expect(
      sizeFieldsOf(
        marked('text', { text: 'T', width: 'fixed', fixedWidth: 120 }),
        catalog,
        'X1',
      ),
    ).toEqual({ width: 'fixedWidth' });
  });
});
