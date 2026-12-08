// Pending items of object values (stage #4557, OB2; decisions 10 and 13): one per subfield, with its dotted path; a
// required subfield is pending only while it is shown (its own `visibleWhen` and every enclosing object's hold); a
// hidden value is kept and never pending; inside a row the issue names the top-level table, the row and the dotted column.
import { describe, expect, it } from 'vitest';
import {
  addTableRow,
  getAnnotationIssues,
  setFieldValue,
  setFieldValues,
  setTableCell,
  type AnnotationIssue,
  type JsonValue,
  type Project,
} from '../../src/model';
import { objectProject } from './objectFixtures';

const issuesOf = (p: Project, id: string): AnnotationIssue[] =>
  getAnnotationIssues(p, id);
const codes = (p: Project, id: string) =>
  issuesOf(p, id).map((i) => `${i.code}:${i.key}`);

/** Writes raw values (even ones the operations refuse) straight into an annotation. */
function raw(p: Project, id: string, values: Record<string, JsonValue>): Project {
  return {
    ...p,
    annotations: p.annotations.map((a) =>
      a.id === id ? { ...a, values: { ...a.values!, ...values } } : a,
    ),
  };
}

describe('pending items per subfield', () => {
  it('a new avatar misses the label of the initial variant, and the note of the deep object', () => {
    expect(codes(objectProject(), 'A')).toEqual([
      'required-empty:variant.label',
      'required-empty:meta.deep.note',
    ]);
  });

  it('a filled subfield stops being pending', () => {
    const p = setFieldValue(objectProject(), 'A', ['variant', 'label'], 'AB');
    expect(codes(p, 'A')).toEqual(['required-empty:meta.deep.note']);
  });

  it('is required only while shown: the url is pending for a photo, the label no longer is', () => {
    let p = setFieldValue(objectProject(), 'A', ['variant', 'kind'], 'photo');
    expect(codes(p, 'A')).toContain('required-empty:variant.url');
    expect(codes(p, 'A')).not.toContain('required-empty:variant.label');
    p = setFieldValue(p, 'A', ['variant', 'url'], 'x.png');
    expect(codes(p, 'A')).not.toContain('required-empty:variant.url');
  });

  it('keeps a hidden value and never reports a hidden required subfield', () => {
    let p = setFieldValue(objectProject(), 'A', ['variant', 'label'], 'AB');
    p = setFieldValue(p, 'A', ['variant', 'kind'], 'icon');
    expect(p.annotations.find((a) => a.id === 'A')!.values!.variant).toMatchObject({
      label: 'AB',
    });
    expect(codes(p, 'A')).toEqual(['required-empty:meta.deep.note']);
  });

  it('an absent object reads as empty: its required subfields are pending', () => {
    const p = raw(objectProject(), 'A', { variant: null });
    expect(codes(p, 'A')).toContain('required-empty:variant.label');
  });

  it('a nested object reports at the whole path', () => {
    const p = setFieldValue(objectProject(), 'A', ['meta', 'deep', 'note'], 'n');
    expect(codes(p, 'A')).toEqual(['required-empty:variant.label']);
  });
});

describe('invalid values inside an object', () => {
  it('a value that is not an object is invalid at the field', () => {
    const p = raw(objectProject(), 'A', { form: 'x' });
    expect(issuesOf(p, 'A')).toContainEqual({ code: 'invalid-value', key: 'form' });
  });

  it('an unknown inner key is unknown-field at the dotted path', () => {
    const p = raw(objectProject(), 'A', { form: { formId: 'F', nope: 1 } });
    expect(issuesOf(p, 'A')).toContainEqual({ code: 'unknown-field', key: 'form.nope' });
  });

  it('a wrong type and an unknown option are reported at the path, even while hidden', () => {
    const p = raw(objectProject(), 'A', {
      variant: { kind: 'icon', label: 7, category: 'z', size: 'big' },
    });
    expect(issuesOf(p, 'A')).toEqual(
      expect.arrayContaining([
        { code: 'invalid-value', key: 'variant.label' },
        { code: 'unknown-option', key: 'variant.category' },
        { code: 'invalid-value', key: 'variant.size' },
      ]),
    );
  });
});

describe('references inside objects', () => {
  it('a broken reference is reported at the subfield', () => {
    const p = raw(objectProject(), 'A', {
      meta: { owner: { annotationId: 'GONE', key: 'form.fieldName' } },
    });
    expect(issuesOf(p, 'A')).toContainEqual({ code: 'broken-ref', key: 'meta.owner' });
  });

  it('a target the subfield does not accept is ref-not-accepted at the path', () => {
    const p = raw(objectProject(), 'A', {
      meta: { owner: { annotationId: 'A2', key: 'form.formId' } },
    });
    expect(issuesOf(p, 'A')).toContainEqual({
      code: 'ref-not-accepted',
      key: 'meta.owner',
    });
  });

  it('an accepted target is fine', () => {
    let p = setFieldValue(objectProject(), 'A2', ['form', 'fieldName'], 'email');
    p = setFieldValue(p, 'A', ['meta', 'owner'], {
      annotationId: 'A2',
      key: 'form.fieldName',
    });
    expect(codes(p, 'A')).not.toContain('broken-ref:meta.owner');
    expect(codes(p, 'A')).not.toContain('ref-not-accepted:meta.owner');
  });
});

describe('a table inside an object', () => {
  it('a required column of a row is pending at the top-level field, the row and the column', () => {
    const p = addTableRow(objectProject(), 'A', 'filters.chips', 'C1');
    expect(issuesOf(p, 'A')).toContainEqual({
      code: 'required-empty',
      key: 'filters',
      rowId: 'C1',
      column: 'label',
    });
    const q = setTableCell(p, 'A', 'filters', 'C1', 'label', 'Primary');
    expect(codes(q, 'A')).not.toContain('required-empty:filters');
  });

  it('a stored value that is not a list is invalid at the dotted table path', () => {
    const p = raw(objectProject(), 'A', { filters: { mode: 'all', chips: 'x' } });
    expect(issuesOf(p, 'A')).toContainEqual({
      code: 'invalid-value',
      key: 'filters.chips',
    });
  });
});

describe('objects in a row', () => {
  const withRow = () => addTableRow(objectProject(), 'L', 'items', 'R1');

  it('a required subfield of an object cell names the row and the dotted column', () => {
    expect(issuesOf(withRow(), 'L')).toContainEqual({
      code: 'required-empty',
      key: 'items',
      rowId: 'R1',
      column: 'price.amount',
    });
    const p = setFieldValues(withRow(), 'L', {});
    expect(issuesOf(p, 'L')).toHaveLength(issuesOf(withRow(), 'L').length);
  });

  it('a filled subfield stops being pending', () => {
    const p = setTableCell(withRow(), 'L', 'items', 'R1', 'price.amount', 5);
    expect(issuesOf(p, 'L')).not.toContainEqual(
      expect.objectContaining({ column: 'price.amount' }),
    );
  });

  it('a row of the table inside the object cell reports at its own row', () => {
    let p = setTableCell(withRow(), 'L', 'items', 'R1', 'price.amount', 5);
    p = addTableRow(p, 'L', 'items', 'T1', { rowId: 'R1', column: 'price.tiers' });
    expect(issuesOf(p, 'L')).toContainEqual({
      code: 'required-empty',
      key: 'items',
      rowId: 'T1',
      column: 'from',
    });
  });

  it('an object cell that is not an object is invalid at the cell', () => {
    const p = raw(withRow(), 'L', { items: [{ _id: 'R1', price: 'x' }] });
    expect(issuesOf(p, 'L')).toContainEqual({
      code: 'invalid-value',
      key: 'items',
      rowId: 'R1',
      column: 'price',
    });
  });
});
