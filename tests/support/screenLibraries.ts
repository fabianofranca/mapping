import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import {
  addContainer,
  applySpecialization,
  loadSpecComponents,
  parseSpec,
  type ComponentCatalog,
  type Project,
  type Spec,
} from '../../src/model';
import type { LibraryFile } from '../../src/model/library';
import { emptyProject } from '../model/fixtures';

// The shared test libraries of stage #3584 (`tests/fixtures/screen-libraries/`): one package folder each,
// plus the fixture screens (`screens/`). Whoever adds a library adds one entry to `SCREEN_LIBRARIES`.
// The reuse contract is in `tests/fixtures/screen-libraries/README.md`.

export const SCREEN_LIBRARIES_DIR = 'tests/fixtures/screen-libraries';

export type LibraryNature = 'rich' | 'bare';

export interface ScreenLibrary {
  readonly id: string;
  /** The package folder, relative to the repository root. */
  readonly dir: string;
  /** The specialization file inside the folder. */
  readonly specFile: string;
  /** `rich`: declares everything a library can; `bare`: only the types. */
  readonly nature: LibraryNature;
  /** The type that is the root of a screen and covers the container. */
  readonly rootType: string;
  /** The fixture screens: `operations` arrays for a project where the library is already applied. */
  readonly screens: {
    readonly team: string;
    readonly overflow: string;
    readonly finding?: string;
    /** The Team screen with exactly one finding of each of the four spacing checks (stage #3587). */
    readonly design: string;
  };
}

export const SCREEN_LIBRARIES: readonly ScreenLibrary[] = [
  {
    id: 'ui',
    dir: `${SCREEN_LIBRARIES_DIR}/ui`,
    specFile: 'ui.spec.json',
    nature: 'rich',
    rootType: 'screen',
    screens: {
      team: `${SCREEN_LIBRARIES_DIR}/screens/ui-team.operations.json`,
      overflow: `${SCREEN_LIBRARIES_DIR}/screens/ui-team-overflow.operations.json`,
      finding: `${SCREEN_LIBRARIES_DIR}/screens/ui-team-finding.operations.json`,
      design: `${SCREEN_LIBRARIES_DIR}/screens/ui-team-design.operations.json`,
    },
  },
  {
    id: 'blocks',
    dir: `${SCREEN_LIBRARIES_DIR}/blocks`,
    specFile: 'blocks.spec.json',
    nature: 'bare',
    rootType: 'pane',
    screens: {
      team: `${SCREEN_LIBRARIES_DIR}/screens/blocks-team.operations.json`,
      overflow: `${SCREEN_LIBRARIES_DIR}/screens/blocks-team-overflow.operations.json`,
      design: `${SCREEN_LIBRARIES_DIR}/screens/blocks-team-design.operations.json`,
    },
  },
];

/** Every file of the package, as `/` paths relative to its folder (sorted). */
export function packagePaths(lib: ScreenLibrary): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const name of readdirSync(dir).sort()) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else out.push(relative(lib.dir, full).split(sep).join('/'));
    }
  };
  walk(lib.dir);
  return out;
}

/** The package as the validator reads it (text files with their content). */
export function libraryFiles(lib: ScreenLibrary): LibraryFile[] {
  return packagePaths(lib).map((path) =>
    path.endsWith('.json') || path.endsWith('.md')
      ? { path, text: readFileSync(join(lib.dir, path), 'utf8') }
      : { path, binary: true },
  );
}

export function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
}

/** The specialization file of the library as JSON. */
export function readSpecJson(lib: ScreenLibrary): Record<string, unknown> {
  return readJson(join(lib.dir, lib.specFile));
}

/** One of the library's fixture screens: the file is the `operations` array itself (what `operationsFile` takes). */
export function readOperations(path: string): Record<string, unknown>[] {
  const operations: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!Array.isArray(operations)) throw new Error(`${path}: not an operations array`);
  return operations as Record<string, unknown>[];
}

export interface LoadedLibrary {
  readonly spec: Spec;
  readonly catalog: ComponentCatalog;
  /** An empty project with the library applied and one container, `I1` (1280 × 800). */
  readonly base: Project;
}

/** The specialization parsed, its components loaded as a catalog, and a project with it applied. */
export function loadScreenLibrary(lib: ScreenLibrary): LoadedLibrary {
  const parsed = parseSpec(readSpecJson(lib));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const texts = new Map(
    libraryFiles(lib).map((f) => [`specs/${lib.id}/${f.path}`, f.text]),
  );
  const loaded = loadSpecComponents(
    parsed.spec,
    `specs/${lib.id}/${lib.specFile}`,
    parsed.spec.version,
    (path) => texts.get(path),
  );
  if (loaded.problems.length > 0) throw new Error(loaded.problems.join('\n'));
  let n = 0;
  const applied = applySpecialization(emptyProject(), parsed.spec, {
    newId: () => `LS${++n}`,
    packageSpecName: lib.specFile,
  });
  const base = addContainer(applied, {
    id: 'I1',
    file: 'images/screen.png',
    width: 1280,
    height: 800,
  });
  return { spec: parsed.spec, catalog: new Map([[lib.id, loaded]]), base };
}

/**
 * A copy of a library that takes another id: its pattern files cite the library's own types as
 * `<id>/type`, and a pattern uses only the types of its own specialization, so the copy's patterns
 * must say the new id (`dir` is the copy's package folder).
 */
export function retargetPatterns(dir: string, fromId: string, toId: string): void {
  const folder = join(dir, 'patterns');
  if (!existsSync(folder)) return;
  for (const name of readdirSync(folder)) {
    if (!name.endsWith('.json')) continue;
    const file = join(folder, name);
    writeFileSync(
      file,
      readFileSync(file, 'utf8').replaceAll(`"type": "${fromId}/`, `"type": "${toId}/`),
    );
  }
}
