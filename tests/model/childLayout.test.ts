// `setChildLayout` (stage #5491, A1): the child's own `align`, `justify`, `weight` and `span` on a marking. `null`
// clears a key, an absent key stays as it is, a value outside the set is refused, and nothing is stored by default.
import { describe, expect, it } from 'vitest';
import {
  CHILD_ALIGN_VALUES,
  childLayoutKeys,
  createMarking,
  setChildLayout,
  type Project,
} from '../../src/model';
import { emptyProject } from './fixtures';

function withMarking(): Project {
  return createMarking(
    { ...emptyProject(), containers: [] },
    {
      id: 'M1',
      containerId: null,
      pageId: 'PG1',
      rect: { x: 0, y: 0, width: 10, height: 10 },
    },
  );
}

const m1 = (p: Project) => p.markings.find((m) => m.id === 'M1')!;

describe('setChildLayout', () => {
  it('stores only the keys set and leaves the others absent', () => {
    const p = setChildLayout(withMarking(), 'M1', { weight: 2, align: 'center' });
    expect(m1(p).weight).toBe(2);
    expect(m1(p).align).toBe('center');
    expect('justify' in m1(p)).toBe(false);
    expect('span' in m1(p)).toBe(false);
  });

  it('null clears a key and an absent key is untouched', () => {
    let p = setChildLayout(withMarking(), 'M1', {
      weight: 2,
      align: 'end',
      justify: 'stretch',
      span: 3,
    });
    p = setChildLayout(p, 'M1', { align: null, span: null });
    expect('align' in m1(p)).toBe(false);
    expect('span' in m1(p)).toBe(false);
    expect(m1(p).weight).toBe(2);
    expect(m1(p).justify).toBe('stretch');
  });

  it('changes nothing (same project object) when the value is already there', () => {
    const p = setChildLayout(withMarking(), 'M1', { weight: 1.5 });
    expect(setChildLayout(p, 'M1', { weight: 1.5 })).toBe(p);
    expect(setChildLayout(p, 'M1', { span: null })).toBe(p);
  });

  it('refuses a value outside the set', () => {
    const p = withMarking();
    expect(() => setChildLayout(p, 'M1', { align: 'middle' as never })).toThrow();
    expect(() => setChildLayout(p, 'M1', { weight: 0 })).toThrow();
    expect(() => setChildLayout(p, 'M1', { weight: -1 })).toThrow();
    expect(() => setChildLayout(p, 'M1', { weight: Number.NaN })).toThrow();
    expect(() => setChildLayout(p, 'M1', { span: 0 })).toThrow();
    expect(() => setChildLayout(p, 'M1', { span: 1.5 })).toThrow();
  });

  it('exposes the four values of the alignment and the keys in a fixed order', () => {
    expect(CHILD_ALIGN_VALUES).toEqual(['start', 'center', 'end', 'stretch']);
    const p = setChildLayout(withMarking(), 'M1', { span: 2, align: 'start' });
    expect(childLayoutKeys(m1(p))).toEqual(['align', 'span']);
  });
});
