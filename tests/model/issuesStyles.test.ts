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
