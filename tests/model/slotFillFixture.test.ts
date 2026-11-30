import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import { SPEC_FORMAT_VERSION } from '../../src/model/spec';

// The `slot-fill` fixture library (stage #3350, SF1): nine types that show how a `fill` axis behaves in each
// slot layout (`list`, `cells`, `stack`, `row`, `panel`, `center`, `bar`, `label`, `dot`).

const DIR = 'tests/fixtures/slot-fill';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

function pkg(): LibraryFile[] {
  const components = readdirSync(join(DIR, 'components')).map((name) => ({
    path: `components/${name}`,
    text: read(`components/${name}`),
  }));
  return [
    { path: 'slot-fill.spec.json', text: read('slot-fill.spec.json') },
    ...components,
  ];
}

describe('the slot-fill fixture', () => {
  const report = validateLibrary({ files: pkg() });

  it('validates with zero errors and zero warnings, nine types', () => {
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary.types).toBe(9);
  });

  it('is at the current specialization formatVersion', () => {
    expect(JSON.parse(read('slot-fill.spec.json')).formatVersion).toBe(
      SPEC_FORMAT_VERSION,
    );
  });
});
