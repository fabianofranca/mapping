// Pending items and type styles (stage #4147, TS4): a required linked field that follows its style is complete.
import { describe, expect, it } from 'vitest';
import { getAnnotationIssues, setFieldValue, type Project } from '../../src/model';
import { addChip, addStyle, chipProject, chipSpec } from './styleFixtures';

const requiredSpec = () =>
  chipSpec((spec) => {
    const fields = spec.layers[0].annotationTypes[0].fields as {
      key: string;
      required?: boolean;
    }[];
    for (const f of fields) if (['weight', 'label'].includes(f.key)) f.required = true;
  });

const keys = (p: Project, id: string) =>
  getAnnotationIssues(p, id)
    .filter((i) => i.code === 'required-empty')
    .map((i) => ('key' in i ? i.key : ''))
    .sort();

describe('issues with type styles', () => {
  it('a project without styles still reports the empty required fields', () => {
    const p = addChip(chipProject(requiredSpec()), 'A1');
    expect(keys(p, 'A1')).toEqual(['label', 'weight']);
  });

  it('a required linked field empty but filled by the style is not pending', () => {
    let p = addStyle(chipProject(requiredSpec()), 'S1', { weight: 7 });
    p = addChip(p, 'A1', { style: 'S1' });
    expect(keys(p, 'A1')).toEqual(['label']);
  });

  it('an override still counts as filled', () => {
    let p = addStyle(chipProject(requiredSpec()), 'S1', { weight: 7 });
    p = addChip(p, 'A1', { style: 'S1' });
    p = setFieldValue(p, 'A1', 'weight', 9);
    expect(keys(p, 'A1')).toEqual(['label']);
  });

  it('a required field the style does not set and that is empty is still pending', () => {
    let p = addStyle(chipProject(requiredSpec()), 'S1', { size: 'm' });
    p = addChip(p, 'A1', { style: 'S1' });
    expect(keys(p, 'A1')).toEqual(['label', 'weight']);
  });
});

describe('CL1 TS3-a and TS6: a table that comes from a style', () => {
  const frameSpec = () =>
    chipSpec((spec) => {
      const fields = spec.layers[0].annotationTypes[0].fields as {
        key: string;
        required?: boolean;
      }[];
      for (const f of fields) if (f.key === 'frame') f.required = true;
    });

  it('a required linked table filled by the style is not pending', () => {
    let p = addStyle(chipProject(frameSpec()), 'S1', { frame: [{ width: 2 }] });
    p = addChip(p, 'A1', { style: 'S1' });
    expect(keys(p, 'A1')).toEqual([]);
  });

  it('unknown-field is not reported on a style row (the person cannot fix it there)', () => {
    let p = addStyle(chipProject(), 'S1', { frame: [{ width: 2 }] });
    p = addChip(p, 'A1', { style: 'S1' });
    // A column the type no longer has, left in the style's row.
    p = {
      ...p,
      styles: p.styles!.map((s) => ({
        ...s,
        values: { frame: [{ _id: 'R1', width: 2, gone: 1 }] },
      })),
    };
    const unknown = getAnnotationIssues(p, 'A1').filter(
      (i) => i.code === 'unknown-field',
    );
    expect(unknown).toEqual([]);
  });
});
