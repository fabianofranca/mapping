// The files of `tests/fixtures/catalog-page/` as a library package (stage #4351).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LibraryFile } from '../../src/model/library';

const DIR = 'tests/fixtures/catalog-page';
const read = (path: string): string => readFileSync(join(DIR, path), 'utf8');

/**
 * The package's files; `withoutKey` drops `catalogPage` from the specialization and `edit` changes the
 * parsed specialization before it is written back.
 */
export function catalogPageFiles(
  withoutKey = false,
  edit?: (spec: Record<string, unknown>) => void,
): LibraryFile[] {
  const spec = JSON.parse(read('catalog-page.spec.json')) as Record<string, unknown>;
  if (withoutKey) delete spec.catalogPage;
  edit?.(spec);
  const folder = (name: string) =>
    readdirSync(join(DIR, name)).map((file) => ({
      path: `${name}/${file}`,
      text: read(`${name}/${file}`),
    }));
  return [
    { path: 'catalog-page.spec.json', text: JSON.stringify(spec) },
    ...folder('components'),
    ...folder('docs'),
    ...folder('notes'),
  ];
}
