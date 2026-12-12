// Drawing a table's columns (stage #5100, A3, decision 22): the `columns` source of `repeat` (`$column` name, id, type,
// index, and `value` inside a row copy), `$columns`, `$sections` and `$section`. The component format stays 4: a library
// below it that uses them is refused.
import { describe, expect, it } from 'vitest';
import {
  drawingValues,
  findSpecType,
  type Annotation,
  type Project,
} from '../../src/model';
import type { TableColumn } from '../../src/model/types';
import type {
  ComponentFile,
  FieldValues,
  FrameTemplate,
  TemplateNode,
} from '../../src/model/components/componentFormat';
import { evaluate } from '../../src/model/components/expressions';
import { parseComponent } from '../../src/model/components/parseComponent';
import { expandRepeats } from '../../src/model/components/repeat';
import { ann, colsProject, FIELD, withItems } from './tableColumnsFixture';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const text = (expr: unknown): Raw => ({
  type: 'text',
  text: expr,
  font: { size: 10, lineHeight: 12 },
});

/** A row template must be a frame: this one holds one text. */
const cell = (expr: unknown): Raw => ({
  type: 'frame',
  layout: { type: 'row' },
  children: [text(expr)],
});

function raw(template: Raw[], version = 4): Raw {
  return {
    format: 'mapping-component',
    formatVersion: version,
    id: 'chip',
    name: 'Chip',
    size: { width: 200, height: 100 },
    template: {
      type: 'frame',
      layout: { type: 'column', gap: 2 },
      children: template,
    },
  };
}

function component(template: Raw[]): ComponentFile {
  const parsed = parseComponent(raw(template));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.component;
}

const OWN: TableColumn[] = [
  { id: 'name', name: 'Name', type: 'string' },
  { id: 'qty', name: 'Qty', type: 'number' },
  { id: 'cDone', name: 'Done', type: 'boolean' },
];

function project(items: unknown[] = []): Project {
  const p = colsProject();
  const a = ann(p);
  const next: Annotation = { ...a, columns: { [FIELD]: OWN } };
  return withItems(
    { ...p, annotations: p.annotations.map((x) => (x.id === a.id ? next : x)) },
    items,
  );
}

function valuesOf(p: Project): FieldValues {
  const a = ann(p);
  const found = findSpecType(p, a.type!);
  return drawingValues(p, a, found!.type).values;
}

/** The text a text node draws once the expansion put its row's values in place. */
function drawn(node: TemplateNode, values: FieldValues): string {
  const t = (node as { text?: unknown }).text;
  return String(evaluate(t as never, values, ''));
}

function frameChildren(out: ReturnType<typeof expandRepeats>, at = 0): FrameTemplate[] {
  const repeat = out.component.template.children![at] as FrameTemplate;
  return repeat.children as FrameTemplate[];
}

describe('the `columns` source of repeat', () => {
  it('draws one copy per resolved column, in order, reading name, id, type and index', () => {
    const c = component([
      {
        type: 'repeat',
        columns: FIELD,
        template: {
          type: 'frame',
          layout: { type: 'row' },
          children: [
            text({ $column: 'name' }),
            text({ $column: 'id' }),
            text({ $column: 'type' }),
            text({ $column: 'index' }),
          ],
        },
      },
    ]);
    const values = valuesOf(project());
    const out = expandRepeats(c, values);
    const copies = frameChildren(out);
    expect(copies).toHaveLength(3);
    const rows = copies.map((copy) => copy.children!.map((n) => drawn(n, out.values)));
    expect(rows).toEqual([
      ['Name', 'name', 'string', '0'],
      ['Qty', 'qty', 'number', '1'],
      ['Done', 'cDone', 'boolean', '2'],
    ]);
  });

  it('follows the declared columns while the annotation has no list of its own', () => {
    const c = component([
      { type: 'repeat', columns: FIELD, template: cell({ $column: 'name' }) },
    ]);
    const out = expandRepeats(c, valuesOf(colsProject()));
    const names = frameChildren(out).map((n) => drawn(n.children![0]!, out.values));
    expect(names).toEqual(['name', 'qty']);
  });

  it("reads `value`, the current row's cell, inside a row copy of a repeat over the same table", () => {
    const c = component([
      {
        type: 'repeat',
        field: FIELD,
        template: {
          type: 'frame',
          layout: { type: 'row' },
          children: [
            { type: 'repeat', columns: FIELD, template: cell({ $column: 'value' }) },
          ],
        },
      },
    ]);
    const p = project([
      { _id: 'R1', name: 'bolt', qty: 4, cDone: true },
      { _id: 'R2', name: 'nut', cDone: false },
    ]);
    const out = expandRepeats(c, valuesOf(p));
    const rowCopies = frameChildren(out);
    const cells = rowCopies.map((row) =>
      (row.children![0] as FrameTemplate).children!.map((n) =>
        drawn((n as FrameTemplate).children![0]!, out.values),
      ),
    );
    expect(cells).toEqual([
      ['bolt', '4', 'true'],
      ['nut', '', 'false'],
    ]);
  });
});

describe('$columns, $sections and $section', () => {
  const items = [
    { _id: 'S1', _section: 'First' },
    { _id: 'R1', name: 'bolt', qty: 1 },
    { _id: 'S2', _section: 'Second' },
    { _id: 'R2', name: 'nut', qty: 2 },
    { _id: 'R3', name: 'washer' },
  ];

  it('$columns counts the resolved columns, $sections the section rows, $rows every row', () => {
    const values = valuesOf(project(items));
    expect(evaluate({ $columns: FIELD } as never, values, -1)).toBe(3);
    expect(evaluate({ $sections: FIELD } as never, values, -1)).toBe(2);
    expect(evaluate({ $rows: FIELD } as never, values, -1)).toBe(5);
  });

  it('$columns follows the declared columns and counts 0 on a field that is not a table', () => {
    expect(evaluate({ $columns: FIELD } as never, valuesOf(colsProject()), -1)).toBe(2);
    expect(evaluate({ $sections: FIELD } as never, valuesOf(colsProject()), -1)).toBe(0);
  });

  it('$section is the section title in a row copy and "" on a data row', () => {
    const c = component([
      {
        type: 'repeat',
        field: FIELD,
        template: cell({ $section: true }),
      },
    ]);
    const out = expandRepeats(c, valuesOf(project(items)));
    expect(frameChildren(out).map((n) => drawn(n.children![0]!, out.values))).toEqual([
      'First',
      '',
      'Second',
      '',
      '',
    ]);
  });
});

describe('the component format', () => {
  it('refuses the new source and expressions below formatVersion 4', () => {
    for (const template of [
      [{ type: 'repeat', columns: FIELD, template: cell('x') }],
      [text({ $columns: FIELD })],
      [text({ $sections: FIELD })],
      [{ type: 'repeat', field: FIELD, template: cell({ $section: true }) }],
    ]) {
      const parsed = parseComponent(raw(template, 3));
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) expect(parsed.errors.join('\n')).toContain('formatVersion 4');
    }
  });

  it('accepts them in 4 and refuses `field`, `count` and `columns` together', () => {
    expect(
      parseComponent(raw([{ type: 'repeat', columns: FIELD, template: cell('x') }])).ok,
    ).toBe(true);
    const both = parseComponent(
      raw([{ type: 'repeat', columns: FIELD, field: FIELD, template: cell('x') }]),
    );
    expect(both.ok).toBe(false);
  });

  it('refuses $column outside a repeat over columns and an unknown $column name', () => {
    expect(parseComponent(raw([text({ $column: 'name' })])).ok).toBe(false);
    const unknown = parseComponent(
      raw([{ type: 'repeat', columns: FIELD, template: cell({ $column: 'width' }) }]),
    );
    expect(unknown.ok).toBe(false);
  });
});
