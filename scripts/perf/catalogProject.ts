// Project for `npm run perf:catalog` (stage #4339): the synthetic large library (`largeLibrary()`, 80 components) and
// the small `tests/fixtures/pinned-mode` library, both applied to a small project (`revision` 1), as files of the
// project folder. Bundled by esbuild into `scripts/perf/catalog.mjs`'s temporary folder.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { applySpecialization, parseSpecText, serialize } from '../../src/model';
import { scenarioProject } from '../../tests/model/scenarioProject';
import { LARGE_LIBRARY_SPEC_PATH, largeLibrary } from '../../tests/support/largeLibrary';

/** Relative to the repository root (the cwd of the perf scripts), as `scenarioProject` does. */
const PINNED_DIR = join(process.cwd(), 'tests/fixtures/pinned-mode');
const PINNED_SPEC_PATH = 'pinned-mode.spec.json';
const PINNED_COMPONENTS = ['carousel', 'label', 'page-indicator', 'panel'];

export interface CatalogPerfFile {
  readonly path: string;
  readonly base64: string;
}

const b64 = (text: string): string => Buffer.from(text, 'utf8').toString('base64');

/** The two libraries' files with their path in the project folder (`specs/<id>/...`). */
function libraryFiles(): { id: string; specFile: string; files: CatalogPerfFile[] }[] {
  const large = largeLibrary().map((f) => ({
    path: `specs/large-library/${f.path}`,
    base64: b64(f.text ?? ''),
  }));
  const pinned = [
    PINNED_SPEC_PATH,
    ...PINNED_COMPONENTS.map((c) => `components/${c}.json`),
  ].map((path) => ({
    path: `specs/pinned-mode/${path}`,
    base64: b64(readFileSync(join(PINNED_DIR, path), 'utf8')),
  }));
  return [
    { id: 'large-library', specFile: LARGE_LIBRARY_SPEC_PATH, files: large },
    { id: 'pinned-mode', specFile: PINNED_SPEC_PATH, files: pinned },
  ];
}

/**
 * Every file of the project folder: `mapping.json` (a 100-marking background container with both libraries applied,
 * revision 1) and the two library packages under `specs/`.
 */
export function catalogPerfFiles(): CatalogPerfFile[] {
  let project = scenarioProject({ size: 100, backgrounds: true, arrows: 0 });
  const libraries = libraryFiles();
  let n = 0;
  for (const library of libraries) {
    const file = library.files.find((f) => f.path.endsWith(`/${library.specFile}`));
    const parsed = parseSpecText(
      Buffer.from(file?.base64 ?? '', 'base64').toString('utf8'),
    );
    if (!parsed.ok) throw new Error(`invalid ${library.specFile}`);
    project = applySpecialization(project, parsed.spec, {
      newId: () => `CS${++n}`,
      packageSpecName: library.specFile,
    });
  }
  return [
    { path: 'mapping.json', base64: b64(serialize({ ...project, revision: 1 })) },
    ...libraries.flatMap((l) => l.files),
  ];
}
