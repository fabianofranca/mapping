// CL1, group TS3 (stage #4147): follow case, reset on a dangling style, the case-blind default check of updateStyle.
import { describe, expect, it } from 'vitest';
import {
  ModelError,
  resetStyle,
  resetStyleField,
  setFieldValue,
  updateStyle,
  type Project,
} from '../../src/model';
import { addChip, addStyle, ann, chipProject, chipSpec } from './styleFixtures';

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return e instanceof ModelError ? e.code : String(e);
  }
  return 'no error';
}

describe('TS3-c followStyle compares colors without regard to case', () => {
  it('a color typed in the other case of the style value keeps the link (stored empty)', () => {
    let p = addStyle(chipProject(), 'S1', { tint: '#00ff00' });
    p = addChip(p, 'A1', { style: 'S1' });
    const q = setFieldValue(p, 'A1', 'tint', '#00FF00');
    expect(ann(q, 'A1').values?.tint ?? null).toBeNull();
  });
});

describe('TS3-d resetStyle and resetStyleField refuse a style that does not exist', () => {
  const dangling = (): Project => {
    const p = addChip(chipProject(), 'A1');
    return {
      ...p,
      annotations: p.annotations.map((a) =>
        a.id === 'A1' ? { ...a, style: 'NOPE' } : a,
      ),
    };
  };
  it('resetStyle fails with unknown-style', () => {
    expect(code(() => resetStyle(dangling(), 'A1'))).toBe('unknown-style');
  });
  it('resetStyleField fails with unknown-style', () => {
    expect(code(() => resetStyleField(dangling(), 'A1', 'size'))).toBe('unknown-style');
  });
});

describe('TS3-b updateStyle clears a gained key the person never chose, whatever the case of the default', () => {
  it('a stored value equal to a lower-case spec default (up to case) follows the new style value', () => {
    const spec = chipSpec((s) => {
      const f = s.layers[0].annotationTypes[0].fields[0];
      f.default = '#aabbcc';
    });
    let p = addStyle(chipProject(spec), 'S1', { size: 'm' });
    p = addChip(p, 'A1', { style: 'S1' });
    p = setFieldValue(p, 'A1', 'tint', '#AABBCC');
    const q = updateStyle(p, 'S1', { values: { size: 'm', tint: '#00FF00' } });
    expect(ann(q, 'A1').values?.tint ?? null).toBeNull();
  });
});
