// Notes library v13 (stage #5100, D1; decisions 34 and 35): a notes 12 project updates on opening. `textAfter` becomes
// `details`, each color name its hex, Type and Required become annotation columns of `rows` (`required` as booleans),
// the "## " rows become section rows and the styles are rewritten the same way; nothing is lost. Notes 14 (stage #5789,
// decisions 5 and 22) splits the `card` look into `noteType` (label Type) and `theme`.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NOTES_FILES, NOTES_ID, NOTES_SPEC_FILE } from '../../libraries/notes';
import {
  addTableRow,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
  createStyle,
  missingMigrations,
  parseSpecText,
  setFieldValue,
  setTableCell,
  specializationUpdateImpact,
  updateSpecialization,
  type Project,
  type Spec,
} from '../../src/model';
import { emptyProject } from './fixtures';
import { frozenNotesSpec } from './notesFixtures';

function load(text: string): Spec {
  const parsed = parseSpecText(text);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

const current = load(NOTES_FILES.get(NOTES_SPEC_FILE) ?? '');
const v12 = load(
  readFileSync(join(__dirname, 'fixtures', 'notes-v12.spec.json'), 'utf8'),
);

const frozen = (name: string) =>
  load(readFileSync(join(__dirname, 'fixtures', name), 'utf8'));
const v13 = frozen('notes-v13.spec.json');

const COLORS: readonly (readonly [string, string])[] = [
  ['yellow', '#FFF1A8'],
  ['blue', '#D6E8FF'],
  ['green', '#D7F5DC'],
  ['pink', '#FFD9E8'],
  ['orange', '#FFE0C2'],
  ['gray', '#E9EAEC'],
];

function noteProject(): Project {
  let p = applySpecialization(emptyProject(), v12, { newId: () => 'LN' });
  COLORS.forEach(([name], i) => {
    const id = `A${i}`;
    p = createMarking(p, {
      id: `M${i}`,
      containerId: null,
      rect: { x: i * 260, y: 0, width: 240, height: 120 },
      floating: true,
    });
    p = addTypedAnnotation(p, {
      id,
      markingId: `M${i}`,
      layerId: 'LN',
      type: { specId: NOTES_ID, typeId: 'note' },
    });
    p = setFieldValue(p, id, 'title', `Note ${name}`);
    p = setFieldValue(p, id, 'color', name);
    p = setFieldValue(p, id, 'textAfter', `After ${name}`);
  });
  // A0 carries a table with Type, Required and a "## " section; A1 a plain key/value table; the rest have no rows.
  const rows: readonly (readonly [string, string, string, string, string])[] = [
    ['R1', '## Params', '', '', ''],
    ['R2', 'id', '42', 'number', 'yes'],
    ['R3', 'nick', 'ann', 'string', 'no'],
    ['R4', '## ', 'keep', '', ''],
  ];
  for (const [rowId, key, value, type, required] of rows) {
    p = addTableRow(p, 'A0', 'rows', rowId);
    p = setTableCell(p, 'A0', 'rows', rowId, 'key', key);
    if (value) p = setTableCell(p, 'A0', 'rows', rowId, 'value', value);
    if (type) p = setTableCell(p, 'A0', 'rows', rowId, 'type', type);
    if (required) p = setTableCell(p, 'A0', 'rows', rowId, 'required', required);
  }
  p = addTableRow(p, 'A1', 'rows', 'P1');
  p = setTableCell(p, 'A1', 'rows', 'P1', 'key', 'plan');
  p = setTableCell(p, 'A1', 'rows', 'P1', 'value', 'free');
  return p;
}

describe('the notes library v14', () => {
  it('is version 14 and has no missing migration from version 12 (nor from 10 and 11)', () => {
    expect(current.version).toBe(14);
    expect(current.formatVersion).toBe(41);
    for (const v of [10, 11, 12])
      expect(missingMigrations({ ...v12, version: v }, current)).toEqual([]);
    expect(missingMigrations(v12, current)).toEqual([]);
    expect(missingMigrations(v13, current)).toEqual([]);
  });

  it('carries one entry from each of 10, 11 and 12 with the four steps of decision 35', () => {
    for (const from of [10, 11, 12]) {
      const entry = current.migrations?.find((m) => m.from === from);
      expect(entry?.to, `from ${from}`).toBe(13);
      expect(entry?.steps).toEqual([
        { op: 'rename-field', type: 'note', from: 'textAfter', to: 'details' },
        {
          op: 'map-values',
          type: 'note',
          field: 'color',
          values: Object.fromEntries(COLORS),
        },
        {
          op: 'custom-columns',
          type: 'note',
          field: 'rows',
          columns: ['type', { key: 'required', type: 'boolean', true: 'yes' }],
        },
        { op: 'section-rows', type: 'note', field: 'rows', column: 'key', prefix: '## ' },
      ]);
    }
  });

  it('declares the fields of decision 35', () => {
    const note = current.layers[0]!.annotationTypes.find((t) => t.id === 'note')!;
    const keys = note.fields!.map((f) => f.key);
    expect(keys.slice(0, 5)).toEqual(['title', 'tags', 'text', 'rows', 'details']);
    expect(keys).not.toContain('textAfter');
    const field = (k: string) => note.fields!.find((f) => f.key === k)!;
    expect(field('tags')).toMatchObject({ type: 'tagSet', set: 'topics', label: 'Tags' });
    expect(field('title')).toMatchObject({ placeholder: 'Title' });
    expect(field('text')).toMatchObject({ placeholder: 'Write your comment here.' });
    expect(field('details')).toMatchObject({ label: 'Details' });
    expect(field('rows')).toMatchObject({ customColumns: true, sections: true });
    const rows = field('rows');
    expect(
      rows.type === 'table' && rows.columns.map((c) => [c.key, c.type, c.fixed]),
    ).toEqual([
      ['key', 'string', undefined],
      ['value', 'string', undefined],
    ]);
    expect(field('color')).toMatchObject({
      type: 'color',
      default: '#FFF1A8',
      swatches: COLORS.map(([, hex]) => hex),
    });
    expect(field('noteType')).toMatchObject({ default: 'sticky' });
    expect(field('theme')).toMatchObject({ default: 'system' });
    expect(field('color').visibleWhen).toEqual({ noteType: 'sticky' });
    expect(field('accent').visibleWhen).toEqual({
      $any: [{ noteType: ['card', 'compact card'] }, { $style: true }],
    });
    expect(field('icon').visibleWhen).toEqual({ $style: true });
    expect(field('author').visibleWhen).toEqual({ noteType: ['sticky', 'card'] });
  });
});

describe('updating a notes 12 project to notes 13', () => {
  const before = noteProject();

  it('is not additive, has no missing migration, no loss and no pending item', () => {
    const impact = specializationUpdateImpact(before, current);
    expect(impact.additive).toBe(false);
    expect(impact.missingMigrations).toEqual([]);
    expect(impact.losses).toEqual([]);
    expect(impact.pending).toEqual([]);
  });

  it('moves textAfter to details and each color name to its hex, losing nothing', () => {
    const after = updateSpecialization(before, current, { newId: () => 'X' });
    expect(after.specializations[0]).toMatchObject({ id: NOTES_ID, version: 14 });
    COLORS.forEach(([name, hex], i) => {
      const values = after.annotations.find((a) => a.id === `A${i}`)!.values!;
      expect(values.title).toBe(`Note ${name}`);
      expect(values.color).toBe(hex);
      expect(values.details).toBe(`After ${name}`);
      expect(values).not.toHaveProperty('textAfter');
    });
  });

  it('turns Type and Required into annotation columns and "## " rows into section rows', () => {
    const after = updateSpecialization(before, current, { newId: () => 'X' });
    const a0 = after.annotations.find((a) => a.id === 'A0')!;
    const cols = a0.columns?.rows ?? [];
    expect(cols.map((c) => c.id)).toEqual(['key', 'value', 'type', 'required']);
    expect(cols.map((c) => c.type)).toEqual(['string', 'string', 'string', 'boolean']);
    expect(a0.values?.rows).toEqual([
      { _id: 'R1', _section: 'Params' },
      { _id: 'R2', key: 'id', value: '42', type: 'number', required: true },
      { _id: 'R3', key: 'nick', value: 'ann', type: 'string', required: false },
      // "## " with nothing after it, and other cells filled, stays a data row: nothing is lost.
      { _id: 'R4', key: '## ', value: 'keep' },
    ]);
  });

  it('gives a note without Type and Required no columns', () => {
    const after = updateSpecialization(before, current, { newId: () => 'X' });
    const a1 = after.annotations.find((a) => a.id === 'A1')!;
    expect(a1.columns?.rows).toBeUndefined();
    expect(a1.values?.rows).toEqual([{ _id: 'P1', key: 'plan', value: 'free' }]);
  });
});

// Decision 5: what each old look becomes.
const LOOKS: readonly (readonly [string, string, string])[] = [
  ['sticky', 'sticky', 'system'],
  ['light', 'card', 'light'],
  ['dark', 'card', 'dark'],
  ['compact', 'compact card', 'light'],
];

/** A project at `spec` with one note per look (A0 to A3), an empty Card (A4) and one type style per look. */
function lookProject(spec: Spec): Project {
  let p = applySpecialization(emptyProject(), spec, { newId: () => 'LN' });
  const cards = [...LOOKS.map(([card]) => card), ''];
  cards.forEach((card, i) => {
    const id = `A${i}`;
    p = createMarking(p, {
      id: `M${i}`,
      containerId: null,
      rect: { x: i * 260, y: 0, width: 240, height: 120 },
      floating: true,
    });
    p = addTypedAnnotation(p, {
      id,
      markingId: `M${i}`,
      layerId: 'LN',
      type: { specId: NOTES_ID, typeId: 'note' },
    });
    p = setFieldValue(p, id, 'card', card === '' ? null : card);
  });
  LOOKS.forEach(([card], i) => {
    p = createStyle(p, {
      id: `S${i}`,
      type: { specId: NOTES_ID, typeId: 'note' },
      name: `Look ${card}`,
      values: { card },
    });
  });
  return p;
}

const update = (p: Project) => updateSpecialization(p, current, { newId: () => 'X' });
const looks = (p: Project) => ({
  annotations: p.annotations.map((a) => [a.id, a.values?.noteType, a.values?.theme]),
  styles: (p.styles ?? []).map((s) => [s.id, s.values.noteType, s.values.theme]),
});

describe('updating a notes 13 project to notes 14', () => {
  const before = lookProject(v13);

  it('has no missing migration and no loss', () => {
    const impact = specializationUpdateImpact(before, current);
    expect(impact.missingMigrations).toEqual([]);
    expect(impact.losses).toEqual([]);
  });

  it('converts the four looks in annotations and type styles', () => {
    const after = update(before);
    LOOKS.forEach(([, type, theme], i) => {
      const values = after.annotations.find((a) => a.id === `A${i}`)!.values!;
      expect([values.noteType, values.theme]).toEqual([type, theme]);
      expect(values).not.toHaveProperty('card');
      const style = after.styles!.find((s) => s.id === `S${i}`)!;
      expect(style.values).toEqual({ noteType: type, theme });
    });
  });

  it('keeps an empty Card empty in both fields', () => {
    const values = update(before).annotations.find((a) => a.id === 'A4')!.values!;
    expect(values.noteType ?? null).toBeNull();
    expect(values.theme ?? null).toBeNull();
  });

  it.each([
    ['notas-v4', () => frozenNotesSpec(4)],
    ['notes-v8', () => frozen('notes-v8.spec.json')],
    ['notes 11', () => ({ ...v12, version: 11 })],
    ['notes-v12', () => v12],
  ])('from %s the result is the same as going through 13', (_name, spec) => {
    const start = applySpecialization(emptyProject(), spec(), { newId: () => 'LN' });
    let p = createMarking(start, {
      id: 'M1',
      containerId: null,
      rect: { x: 0, y: 0, width: 240, height: 120 },
      floating: true,
    });
    const typeId = spec().layers[0]!.annotationTypes[0]!.id;
    p = addTypedAnnotation(p, {
      id: 'A1',
      markingId: 'M1',
      layerId: 'LN',
      type: { specId: NOTES_ID, typeId },
    });
    if (spec().layers[0]!.annotationTypes[0]!.fields.some((f) => f.key === 'card'))
      p = setFieldValue(p, 'A1', 'card', 'compact');
    const through = updateSpecialization(p, v13, { newId: () => 'X' });
    expect(looks(update(p))).toEqual(looks(update(through)));
  });
});
