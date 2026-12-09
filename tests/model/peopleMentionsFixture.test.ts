// The `people-mentions` fixture (stage #4149, MN1, decision 26): a library with a `string` field that takes mentions,
// a `person` field and a `multiple` one. It is at the current specialization formatVersion and validates through the
// library validator, which is where the warnings of a new field type would show.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateLibrary, type LibraryFile } from '../../src/model/library';
import { SPEC_FORMAT_VERSION } from '../../src/model/spec';

const DIR = 'tests/fixtures/people-mentions';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

function pkg(): LibraryFile[] {
  const components = readdirSync(join(DIR, 'components')).map((name) => ({
    path: `components/${name}`,
    text: read(`components/${name}`),
  }));
  return [
    { path: 'people-mentions.spec.json', text: read('people-mentions.spec.json') },
    ...components,
  ];
}

describe('the people-mentions fixture', () => {
  const report = validateLibrary({ files: pkg() });

  it('validates with no error and no warning, one type', () => {
    expect(report.errors).toEqual([]);
    expect(report.warnings).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.summary.types).toBe(1);
  });

  it('is at the current specialization formatVersion', () => {
    expect(JSON.parse(read('people-mentions.spec.json')).formatVersion).toBe(
      SPEC_FORMAT_VERSION,
    );
  });

  it('declares the three new shapes', () => {
    const fields = report.spec!.layers[0]!.annotationTypes[0]!.fields;
    expect(fields.map((f) => [f.key, f.type])).toEqual([
      ['summary', 'string'],
      ['owner', 'person'],
      ['watchers', 'person'],
      ['body', 'string'],
    ]);
    expect(fields.find((f) => f.key === 'summary')).toMatchObject({ mentions: true });
    expect(fields.find((f) => f.key === 'watchers')).toMatchObject({ multiple: true });
  });
});
