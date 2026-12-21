import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMPONENT_FORMAT_VERSION_LAYOUT } from '../../src/model/components/componentFormat';
import { parseSpecText, SPEC_CHILD_LAYOUT_FORMAT_VERSION } from '../../src/model';

// The fixture library of script R141 (stage #5491, INT): seven components at the new component version and a
// specialization at the new specialization version whose platform declares how a child's own keys are written.

const LIBRARY = resolve('tests/fixtures/child-layout');

describe('the child-layout fixture library (R141)', () => {
  const text = readFileSync(join(LIBRARY, 'child-layout.spec.json'), 'utf8');

  it('is a valid specialization at the child-layout specialization version, with a platform layout', () => {
    const parsed = parseSpecText(text);
    expect(parsed.ok).toBe(true);
    const spec = JSON.parse(text) as {
      formatVersion: number;
      platforms: { layout?: Record<string, unknown> }[];
    };
    expect(spec.formatVersion).toBe(SPEC_CHILD_LAYOUT_FORMAT_VERSION);
    expect(Object.keys(spec.platforms[0]?.layout ?? {})).toEqual(
      expect.arrayContaining(['row', 'column', 'grid', 'none']),
    );
  });

  it('has the row, column, box, grid, flow, text and icon components, all at the new component version', () => {
    const files = readdirSync(join(LIBRARY, 'components')).sort();
    expect(files).toEqual(
      ['box', 'column', 'flow', 'grid', 'icon', 'row', 'text'].map((n) => `${n}.json`),
    );
    for (const file of files) {
      const component = JSON.parse(
        readFileSync(join(LIBRARY, 'components', file), 'utf8'),
      ) as { formatVersion: number };
      expect(component.formatVersion, file).toBe(COMPONENT_FORMAT_VERSION_LAYOUT);
    }
  });
});
