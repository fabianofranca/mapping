import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import { SPEC_FORMAT_VERSION } from '../../src/model/spec';

// The `materialized-size` fixture library (stage #3136, MZ1, decision 26): the package that script
// R58 copies. It has four types: `label` (hug × hug), `box` (a row slot that hugs), `bar` (fill × 48)
// and `sized` (width and height from the numeric fields `w` and `h`).

const DIR = 'tests/fixtures/materialized-size';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

function pkg(): LibraryFile[] {
  const components = readdirSync(join(DIR, 'components')).map((name) => ({
    path: `components/${name}`,
    text: read(`components/${name}`),
  }));
  return [
    { path: 'materialized-size.spec.json', text: read('materialized-size.spec.json') },
    ...components,
  ];
}

describe('the materialized-size fixture', () => {
  const report = validateLibrary({ files: pkg() });

  it('validates with no error (level 3), four types', () => {
    expect(report.errors).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary.types).toBe(4);
    expect(report.summary.level).toBe(3);
  });

  it('is at the current specialization formatVersion', () => {
    expect(JSON.parse(read('materialized-size.spec.json')).formatVersion).toBe(
      SPEC_FORMAT_VERSION,
    );
  });
});
