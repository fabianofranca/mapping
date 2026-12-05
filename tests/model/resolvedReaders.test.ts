// Readers of an annotation's meaning read the RESOLVED values (stage #4147, CL1, TS4): a linked field stored empty
// follows its type style, so a reader that looks at `annotation.values` misses what the style gives. Each test sets a
// style value on a field the annotation stores empty and asks the reader what it sees.
import { describe, expect, it } from 'vitest';
import {
  accessibilityAudit,
  annotationAccessibility,
  instanceLabel,
  meaningValues,
  noticeUsage,
  refTargetText,
  setFieldValue,
  type Project,
} from '../../src/model';
import { addChip, addStyle, ann, chipProject, chipSpec } from './styleFixtures';

/* eslint-disable @typescript-eslint/no-explicit-any */
const spec = chipSpec((s: Record<string, any>) => {
  const type = s.layers[0].annotationTypes[0];
  type.labelField = 'caption';
  type.fields.find((f: any) => f.key === 'weight').notices = [
    { kind: 'deprecated', message: 'weight is deprecated' },
  ];
  type.accessibility = {
    role: 'button',
    label: { fields: ['label'] },
    variants: { field: 'size', cases: { l: { role: 'checkbox' } } },
    parts: [{ id: 'mark', when: 'glyph', label: { fields: ['label'] } }],
  };
});

/** A1 uses S1 and stores nothing of its own for the linked fields; the style sets them. */
function styled(): Project {
  let p = chipProject(spec);
  p = addStyle(p, 'S1', { size: 'l', weight: 4, glyph: 'home', caption: 'Captioned' });
  return addChip(p, 'A1', { style: 'S1' });
}

describe('meaningValues', () => {
  it('a typed annotation reads the style, a stored value wins, a free one reads what it stores', () => {
    const p = styled();
    expect(meaningValues(p, ann(p, 'A1'))).toMatchObject({ size: 'l', weight: 4 });
    const own = setFieldValue(p, 'A1', 'size', 's');
    expect(meaningValues(own, ann(own, 'A1'))?.size).toBe('s');
  });
});

describe('refs.ts', () => {
  it('refTargetText of a number field linked to a style gives the style value', () => {
    const p = styled();
    expect(refTargetText(p, { annotationId: 'A1', key: 'weight' })).toBe('4');
  });

  it('instanceLabel follows a labelField linked to a style', () => {
    const p = styled();
    expect(instanceLabel(p, ann(p, 'A1'))).toBe('Captioned');
  });
});

describe('accessibility.ts', () => {
  it('the variants case follows the style value of its enum field', () => {
    const p = styled();
    expect(annotationAccessibility(p, ann(p, 'A1'))?.role).toBe('checkbox');
  });

  it('a part shown by a field linked to a style is there', () => {
    const p = styled();
    expect(annotationAccessibility(p, ann(p, 'A1'))?.parts).toHaveLength(1);
  });

  it('the audit sees the part the style shows (its label is empty: a pending item)', () => {
    const p = styled();
    const issues = accessibilityAudit(p).get('A1')?.issues ?? [];
    expect(issues.some((i) => i.part?.id === 'mark')).toBe(true);
  });
});

describe('notices.ts', () => {
  it('a field notice affects the annotation whose style gives that field a value', () => {
    const p = styled();
    const usage = noticeUsage(p).find((u) => u.scope === 'field' && u.key === 'weight');
    expect(usage?.annotationIds).toEqual(['A1']);
  });
});
