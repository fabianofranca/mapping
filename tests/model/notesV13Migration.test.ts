// Notes library v13 (stage #5100, D1; decisions 34 and 35): a notes 12 project updates on opening. `textAfter` becomes
// `details`, each color name its hex, Type and Required become annotation columns of `rows` (`required` as booleans),
// the "## " rows become section rows and the styles are rewritten the same way; nothing is lost.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NOTES_FILES, NOTES_ID, NOTES_SPEC_FILE } from '../../libraries/notes';
import {
  addTableRow,
  addTypedAnnotation,
  applySpecialization,
  createMarking,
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

function load(text: string): Spec {
  const parsed = parseSpecText(text);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

const current = load(NOTES_FILES.get(NOTES_SPEC_FILE) ?? '');
const v12 = load(
  readFileSync(join(__dirname, 'fixtures', 'notes-v12.spec.json'), 'utf8'),
);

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

describe('the notes library v13', () => {
  it('is version 13 and has no missing migration from version 12 (nor from 10 and 11)', () => {
    expect(current.version).toBe(13);
    expect(current.formatVersion).toBe(41);
    for (const v of [10, 11, 12])
      expect(missingMigrations({ ...v12, version: v }, current)).toEqual([]);
    expect(missingMigrations(v12, current)).toEqual([]);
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
    expect(field('card')).toMatchObject({ default: 'sticky' });
    expect(field('color').visibleWhen).toEqual({ card: 'sticky' });
    expect(field('accent').visibleWhen).toEqual({
      $any: [{ card: ['light', 'dark', 'compact'] }, { $style: true }],
    });
    expect(field('icon').visibleWhen).toEqual({ $style: true });
    expect(field('author').visibleWhen).toEqual({ card: ['sticky', 'light', 'dark'] });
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
    expect(after.specializations[0]).toMatchObject({ id: NOTES_ID, version: 13 });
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
