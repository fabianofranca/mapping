import { describe, expect, it } from 'vitest';
import {
  annotationShortLabel,
  addTableRow,
  annotationTitle,
  ownerTypesOf,
  removeTableRow,
  renameAnnotation,
  setFieldValue,
  setTableCell,
  typedDisplayLines,
  updateEntry,
  addColumn,
  DEFAULT_DISPLAY_TEXTS,
  retypeColumn,
  type DisplayTexts,
  type JsonValue,
  type Project,
} from '../../src/model';
import { cadastroProject, codeProject } from './specFixtures';
import { addChip, addStyle, chipProject, chipSpec } from './styleFixtures';
import { nestedProject } from './nestedFixtures';
import { objectProject } from './objectFixtures';
import { colsProject, counter, FIELD, withItems } from './tableColumnsFixture';

function annotation(p: Project, id: string) {
  const a = p.annotations.find((x) => x.id === id);
  if (!a) throw new Error(id);
  return a;
}

const texts = (p: Project, id: string, tables: 'summary' | 'full' = 'summary') =>
  typedDisplayLines(p, annotation(p, id), { tables }).map((l) =>
    l.kind === 'value' ? `${l.label}: ${l.text}${l.alert ? ' !' : ''}` : `${l.label}[]`,
  );

// pt-BR kept: shared fixture data asserted by tests/mcp, tests/components, tests/examples (cadastroProject/codeProject)
describe('typed display', () => {
  it('title: type + instance label (labelField or name)', () => {
    const p = cadastroProject();
    expect(annotationTitle(p, annotation(p, 'AC'))).toBe('Class · Contato');
    expect(annotationTitle(p, annotation(p, 'AB'))).toBe('Button');
    const named = renameAnnotation(p, 'AB', 'Buy');
    expect(annotationTitle(named, annotation(named, 'AB'))).toBe('Button · Buy');
    expect(annotationTitle(p, annotation(p, 'AU'))).toBe('User');
  });

  it('short label of the referrer: type + first filled text', () => {
    const p = cadastroProject();
    expect(annotationShortLabel(p, annotation(p, 'AIN'))).toBe('Input input_nome');
    expect(annotationShortLabel(p, annotation(p, 'AC'))).toBe('Class Contato');
    expect(annotationShortLabel(p, annotation(p, 'AOH'))).toBe('onHold');
  });

  it('values in field order, with label; empty optionals omitted', () => {
    const p = cadastroProject();
    expect(texts(p, 'AB')).toEqual([
      'id: btn_cadastrar',
      'texto: Cadastrar',
      'estilo: primary',
      'habilitado: sim',
    ]);
    expect(texts(p, 'AOH')).toEqual(['ação: track', 'duração (ms): 500']);
  });

  it('empty required as "—" in alert', () => {
    const p = cadastroProject();
    expect(texts(p, 'AT')).toEqual([
      'id: — !',
      'conteúdo: Crie sua conta',
      'estilo: corpo',
    ]);
  });

  it('ref with the target label; renaming the tuple updates; broken one in alert', () => {
    let p = cadastroProject();
    expect(texts(p, 'AIN')).toContain('dado: → User.name');
    p = updateEntry(p, 'AU', 'EN', { key: 'fullname', value: 'string' });
    expect(texts(p, 'AIN')).toContain('dado: → User.fullname');
    expect(texts(p, 'AIE')).toContain('dado: → Contato.email');
    p = removeTableRow(p, 'AC', 'attributes', 'R1');
    expect(texts(p, 'AIE')).toContain('dado: → (broken reference) !');
  });

  it('table: summary in the semantic zoom and complete in the panel/list', () => {
    const p = cadastroProject();
    expect(texts(p, 'AOC')).toContain('parâmetros: 1 row');
    const full = typedDisplayLines(p, annotation(p, 'AOC'), { tables: 'full' });
    const table = full.find((l) => l.kind === 'table');
    expect(table).toMatchObject({
      label: 'parâmetros',
      columns: [
        { key: 'nome', label: 'nome' },
        { key: 'valor', label: 'valor' },
      ],
      rows: [{ id: 'RP1', cells: ['origem', 'cadastro'] }],
      alert: false,
    });
  });

  it('a free annotation has no typed lines', () => {
    const p = cadastroProject();
    expect(typedDisplayLines(p, annotation(p, 'AU'), { tables: 'full' })).toEqual([]);
  });

  it('possible owner types of a child with requiresOwner', () => {
    const p = cadastroProject();
    expect(
      ownerTypesOf(p, { specId: 'sdui', typeId: 'onClick' }).map((t) => t.name),
    ).toEqual(['Button', 'Image']);
  });
});

// pt-BR kept: shared fixture data asserted by tests/mcp, tests/components, tests/examples (cadastroProject/codeProject)
describe('display without the removed code field (stage 9)', () => {
  it('Details and semantic zoom show only the type fields', () => {
    const p = codeProject();
    expect(texts(p, 'AS')).toEqual(['nome: Cadastro', 'rota: /cadastro']);
    expect(texts(p, 'AS', 'full')).toEqual(['nome: Cadastro', 'rota: /cadastro']);
    expect(
      typedDisplayLines(p, annotation(p, 'AS'), { tables: 'full' }).map((l) => l.kind),
    ).toEqual(['value', 'value']);
  });

  it('a leftover value for a key outside the type does not appear in the typed display', () => {
    const p = codeProject();
    const leftover: Project = {
      ...p,
      annotations: p.annotations.map((a) =>
        a.id === 'AS'
          ? {
              ...a,
              values: {
                ...(a.values ?? {}),
                implementation: [{ _id: 'X1', platform: 'android', path: 'a.kt' }],
              },
            }
          : a,
      ),
    };
    expect(texts(leftover, 'AS', 'full')).toEqual(['nome: Cadastro', 'rota: /cadastro']);
  });
});

describe('typed display with type styles', () => {
  const styled = () => {
    const spec = chipSpec((s) => {
      const fields = s.layers[0].annotationTypes[0].fields as {
        key: string;
        required?: boolean;
      }[];
      for (const f of fields) if (f.key === 'weight') f.required = true;
    });
    let p = addStyle(chipProject(spec), 'S1', { weight: 7, size: 'm' });
    p = addChip(p, 'A1', { style: 'S1' });
    return p;
  };

  it('shows the style value of a linked field the annotation stores empty', () => {
    const p = styled();
    const lines = typedDisplayLines(p, annotation(p, 'A1'), { tables: 'summary' });
    const weight = lines.find((l) => l.key === 'weight');
    expect(weight).toMatchObject({ kind: 'value', text: '7', alert: false });
    expect(lines.find((l) => l.key === 'size')).toMatchObject({ text: 'm' });
  });

  it('shows the override over the style', () => {
    const p = setFieldValue(styled(), 'A1', 'weight', 9);
    const lines = typedDisplayLines(p, annotation(p, 'A1'), { tables: 'summary' });
    expect(lines.find((l) => l.key === 'weight')).toMatchObject({ text: '9' });
  });

  it('short label uses the resolved first text value', () => {
    let p = addStyle(chipProject(), 'S2', { caption: 'Hi' });
    p = addChip(p, 'A2', { style: 'S2' });
    expect(annotationShortLabel(p, annotation(p, 'A2'))).toBe('Chip Hi');
  });
});

describe('typed display with nested rows (stage #4119, NT2)', () => {
  function nested(): Project {
    let p = nestedProject();
    p = addTableRow(p, 'P', 'variations', 'O1', { rowId: 'V1', column: 'options' });
    p = setTableCell(p, 'P', 'variations', 'O1', 'value', 'Black');
    p = addTableRow(p, 'P', 'variations', 'O2', { rowId: 'V1', column: 'options' });
    p = setTableCell(p, 'P', 'variations', 'O2', 'value', 'White');
    return p;
  }
  const lines = (p: Project) =>
    typedDisplayLines(p, annotation(p, 'P'), { tables: 'full' });

  it('a nested cell is "<n> rows" in the table of its parent row', () => {
    const table = lines(nested()).find(
      (l) => l.kind === 'table' && l.key === 'variations',
    );
    expect(table).toMatchObject({
      columns: [{ key: 'section' }, { key: 'options' }],
      rows: [
        { id: 'V1', cells: ['Color', '2 rows'] },
        { id: 'V2', cells: ['Size', '0 rows'] },
      ],
    });
  });

  it('the alert of a table looks at every level', () => {
    let p = nested();
    // O1 and O2 have a value but their extras require a note: no alert until an extra exists without it.
    const alertOf = (q: Project) =>
      (
        lines(q).find((l) => l.kind === 'table' && l.key === 'variations') as {
          alert: boolean;
        }
      ).alert;
    expect(alertOf(p)).toBe(false);
    p = addTableRow(p, 'P', 'variations', 'X1', { rowId: 'O1', column: 'extras' });
    expect(alertOf(p)).toBe(true);
    p = setTableCell(p, 'P', 'variations', 'X1', 'note', 'n');
    expect(alertOf(p)).toBe(false);
    // A required cell empty in a nested row (the option's `value`) is an alert too.
    p = addTableRow(p, 'P', 'variations', 'O3', { rowId: 'V2', column: 'options' });
    expect(alertOf(p)).toBe(true);
  });

  it('a required nested table with no rows is an alert on its row', () => {
    let p = nestedProject();
    p = addTableRow(p, 'P', 'groups', 'G1');
    const groups = () =>
      lines(p).find((l) => l.kind === 'table' && l.key === 'groups') as {
        alert: boolean;
      };
    expect(groups().alert).toBe(true);
    p = addTableRow(p, 'P', 'groups', 'I1', { rowId: 'G1', column: 'items' });
    expect(groups().alert).toBe(false);
  });

  it('a nested cell that is not a list is an alert', () => {
    const base = nested();
    // A malformed `mapping.json`: the nested cell of the first row holds a string, not a list.
    const p: Project = {
      ...base,
      annotations: base.annotations.map((a) => {
        if (a.id !== 'P') return a;
        const rows = (a.values?.variations ?? []) as Record<string, JsonValue>[];
        const variations = rows.map((r, i) => (i === 0 ? { ...r, options: 'abc' } : r));
        return { ...a, values: { ...a.values, variations } };
      }),
    };
    const table = lines(p).find((l) => l.kind === 'table' && l.key === 'variations') as {
      alert: boolean;
    };
    expect(table.alert).toBe(true);
  });

  it('the summary of the field counts the top-level rows only', () => {
    expect(texts(nested(), 'P', 'summary')).toContain('variations: 2 rows');
  });
});

describe('objects in the display (stage #4557, OB2; decision 14)', () => {
  const lines = (p: Project, id: string) =>
    typedDisplayLines(p, annotation(p, id), { tables: 'summary' })
      .filter((l) => ['variant', 'form', 'filters', 'meta'].includes(l.key))
      .map((l) =>
        l.kind === 'value' ? `${l.key}=${l.text}${l.alert ? ' !' : ''}` : l.key,
      );

  it('a new object shows its defaults, an empty required subfield as — and the object in the alert color', () => {
    expect(lines(objectProject(), 'A')).toEqual([
      'variant=kind: initial · label: — · size: 12 !',
      'filters=mode: all',
      'meta=deep: (note: —) !',
    ]);
  });

  it('joins the filled subfields with · and leaves the hidden and the empty optional out', () => {
    let p = setFieldValue(objectProject(), 'A', ['variant', 'label'], 'AB');
    p = setFieldValue(p, 'A', ['variant', 'category'], 'a');
    p = setFieldValue(p, 'A', ['variant', 'kind'], 'initial');
    expect(lines(p, 'A')[0]).toBe(
      'variant=kind: initial · category: a · label: AB · size: 12',
    );
    // Photo hides category and label (kept in the value) and asks for the url.
    p = setFieldValue(p, 'A', ['variant', 'kind'], 'photo');
    expect(lines(p, 'A')[0]).toBe('variant=kind: photo · url: — · size: 12 !');
  });

  it('shows a table inside an object as its row count and a ref as an arrow', () => {
    let p = addTableRow(objectProject(), 'A', 'filters.chips', 'C1');
    p = setTableCell(p, 'A', 'filters', 'C1', 'label', 'x');
    p = setFieldValue(p, 'A2', ['form', 'fieldName'], 'email');
    p = setFieldValue(p, 'A', ['meta', 'owner'], {
      annotationId: 'A2',
      key: 'form.fieldName',
    });
    const out = lines(p, 'A');
    expect(out.find((l) => l.startsWith('filters='))).toBe(
      'filters=mode: all · chips: 1 row',
    );
    expect(out.find((l) => l.startsWith('meta='))).toContain('owner: → ');
  });

  it('an object cell in a row is the same summary, and a missing required subfield alerts the table', () => {
    const p = addTableRow(objectProject(), 'L', 'items', 'R1');
    const full = typedDisplayLines(p, annotation(p, 'L'), { tables: 'full' });
    const table = full[0]!;
    expect(table.kind).toBe('table');
    if (table.kind !== 'table') return;
    expect(table.alert).toBe(true);
    expect(table.rows[0]!.cells).toEqual(['', 'amount: — · currency: usd']);
  });
});

describe('full table of a customColumns field (stage #5100)', () => {
  it('shows the annotation own columns and the section titles', () => {
    let p = addColumn(colsProject(), { annotationId: 'A1' }, FIELD, {
      newId: counter('x'),
    });
    p = withItems(p, [
      { _id: 's', _section: 'Request' },
      { _id: 'r1', name: 'userId', qty: 3, cx1: 'string' },
    ]);
    const line = typedDisplayLines(p, annotation(p, 'A1'), { tables: 'full' }).find(
      (l) => l.kind === 'table' && l.key === FIELD,
    );
    expect(line).toMatchObject({
      columns: [{ key: 'name' }, { key: 'qty' }, { key: 'cx1', label: 'Column 3' }],
      rows: [
        { id: 's', section: 'Request', cells: [] },
        { id: 'r1', cells: ['userId', '3', 'string'] },
      ],
      // A section row has no cells: the required column does not alert on it.
      alert: false,
    });
  });

  it('writes a yes/no custom column in words, not as true/false', () => {
    let p = addColumn(colsProject(), { annotationId: 'A1' }, FIELD, {
      newId: counter('x'),
    });
    p = retypeColumn(p, { annotationId: 'A1' }, FIELD, 'cx1', 'boolean');
    p = withItems(p, [
      { _id: 'r1', name: 'a', cx1: true },
      { _id: 'r2', name: 'b', cx1: false },
    ]);
    const cells = (texts?: DisplayTexts) =>
      typedDisplayLines(p, annotation(p, 'A1'), {
        tables: 'full',
        ...(texts ? { texts } : {}),
      }).flatMap((l) => (l.kind === 'table' ? l.rows.map((r) => r.cells.at(-1)) : []));
    expect(cells()).toEqual(['yes', 'no']);
    const pt = {
      ...DEFAULT_DISPLAY_TEXTS,
      yesNo: (value: boolean) => (value ? 'S' : 'N'),
    };
    expect(cells(pt)).toEqual(['S', 'N']);
  });
});
