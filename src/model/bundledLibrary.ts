import { loadSpecComponents } from './componentCatalog';
import { fail } from './errors';
import { packageDirOf } from './libraryPackage';
import { writeEmptySizeFields } from './sizeFields';
import { serializeSpec } from './serialization';
import { parseSpecText, type Spec } from './spec';
import {
  applySpecialization,
  updateSpecialization,
  type SpecOpOptions,
} from './specializations';
import { getSpecialization } from './specLookup';
import type { Project, ProjectSpecialization } from './types';

// Library bundled into the build (Spatial markings stage, ME3): an ordinary package (the
// specialization's folder) that the app and the MCP apply by default. The core does not know what
// it draws; whoever bundles it (`libraries/<id>/index.ts`) hands over the files already as text.
// Pure functions: whoever writes the files (the session, the storage, the MCP) stays outside the model.

/** A bundled package: `files` maps the path inside the package folder to the text. */
export interface BundledLibrary {
  readonly id: string;
  /** Specialization file inside `files` (`notes.spec.json`). */
  readonly specFile: string;
  readonly files: ReadonlyMap<string, string>;
  /**
   * Ids the package had before (`notas` for the notes library): a project whose copy is under one
   * of them is updated to the built-in version under the current id (`renameSpecialization`).
   */
  readonly formerIds?: readonly string[];
}

/** What `applyBundledLibrary` returns: the project and the package for the session cache. */
export interface AppliedBundledLibrary {
  readonly project: Project;
  readonly spec: Spec;
  /** The package files **without** the specialization one (which lives in the project). */
  readonly packageFiles: ReadonlyMap<string, string>;
}

const parsedSpecs = new WeakMap<BundledLibrary, Spec>();

function readSpec(library: BundledLibrary): Spec {
  const cached = parsedSpecs.get(library);
  if (cached !== undefined) return cached;
  const text = library.files.get(library.specFile);
  if (text === undefined) return fail('not-found', library.specFile);
  const parsed = parseSpecText(text);
  // An invalid bundled package is a build bug (the package test catches it): it never reaches the person.
  if (!parsed.ok) return fail('not-found', `${library.id}: ${parsed.errors.join('; ')}`);
  parsedSpecs.set(library, parsed.spec);
  return parsed.spec;
}

/** Does the project already have the package's specialization (applied by default or by the person)? */
export function hasBundledLibrary(
  p: Project,
  library: Pick<BundledLibrary, 'id' | 'formerIds'>,
): boolean {
  return appliedCopy(p, library) !== null;
}

/**
 * Applies the bundled package like any library (`applySpecialization`, with the copy in
 * `specs/<id>/`). Fails with `spec-already-applied` if the project already has it.
 */
export function applyBundledLibrary(
  p: Project,
  library: BundledLibrary,
  options: SpecOpOptions = {},
): AppliedBundledLibrary {
  const spec = readSpec(library);
  const project = applySpecialization(p, spec, {
    ...options,
    packageSpecName: library.specFile,
  });
  const packageFiles = new Map(library.files);
  packageFiles.delete(library.specFile);
  return { project, spec, packageFiles };
}

/**
 * All the package files as they sit on the project's disk: path from the root
 * (`specs/notes/notes.spec.json`, `specs/notes/docs/note.md`…) → text. To create the project
 * with the library already written (new project), without waiting for the session's first write.
 */
export function bundledLibraryDiskFiles(
  p: Project,
  library: Pick<BundledLibrary, 'id' | 'files' | 'specFile'>,
): Map<string, string> {
  const applied = getSpecialization(p, library.id);
  const dir = applied === null ? null : packageDirOf(applied.file);
  if (applied === null || dir === null || !applied.spec) {
    return fail('not-found', library.id);
  }
  const files = new Map<string, string>();
  for (const [path, text] of library.files) {
    if (path === library.specFile) continue;
    files.set(`${dir}/${path}`, text);
  }
  files.set(applied.file, serializeSpec(applied.spec));
  return files;
}

/** What `bundledLibraryUpdate` decides about the project's copy of a bundled package. */
export type BundledLibraryUpdate =
  | { readonly decision: 'not-applied' }
  | { readonly decision: 'not-newer'; readonly from: number }
  | {
      readonly decision: 'update';
      readonly from: number;
      readonly to: number;
      readonly spec: Spec;
      /** The package files **without** the specialization one, as in `AppliedBundledLibrary`. */
      readonly packageFiles: ReadonlyMap<string, string>;
      /** The copy is under this former id: pass it as `renameFrom` to the update. */
      readonly renameFrom?: string;
    };

/** The applied copy of the package: under its id, or else under one of its former ids. */
function appliedCopy(
  p: Project,
  library: Pick<BundledLibrary, 'id' | 'formerIds'>,
): { readonly copy: ProjectSpecialization; readonly renamed: boolean } | null {
  const own = getSpecialization(p, library.id);
  if (own !== null) return { copy: own, renamed: false };
  for (const former of library.formerIds ?? []) {
    const copy = getSpecialization(p, former);
    if (copy !== null) return { copy, renamed: true };
  }
  return null;
}

/**
 * Can the project's copy of the bundled package move to the built-in version? `not-applied`: the
 * project does not have it (apply it instead); `not-newer`: it is already at the built-in version
 * or a later one; `update`: the built-in version is newer, with what `updateSpecialization` needs.
 */
export function bundledLibraryUpdate(
  p: Project,
  library: BundledLibrary,
): BundledLibraryUpdate {
  const found = appliedCopy(p, library);
  if (found === null) return { decision: 'not-applied' };
  const current = found.copy;
  const spec = readSpec(library);
  // A copy under a former id always moves: the id change is the update.
  if (!found.renamed && spec.version <= current.version) {
    return { decision: 'not-newer', from: current.version };
  }
  const packageFiles = new Map(library.files);
  packageFiles.delete(library.specFile);
  return {
    decision: 'update',
    from: current.version,
    to: spec.version,
    spec,
    packageFiles,
    ...(found.renamed ? { renameFrom: current.id } : {}),
  };
}

/** What `updateBundledLibrary` returns: the updated project and the package for the session cache. */
export interface UpdatedBundledLibrary extends AppliedBundledLibrary {
  /** The package folder the update left (the former id's `specs/<id>/`), to remove on the next save. */
  readonly supersededDir: string | null;
}

/**
 * Updates the project's copy of the bundled package to the built-in version, as the update on open
 * does (stage #3136, MZ5, decisions 21 and 28): the id change when the copy is under a former id,
 * the version chain, and then each marking's current size into the `$field`s its new `sizing` reads
 * (`writeEmptySizeFields`; no rectangle moves and nothing is laid out). `null` when there is nothing
 * to update (not applied, or already at the built-in version).
 */
export function updateBundledLibrary(
  p: Project,
  library: BundledLibrary,
  options: SpecOpOptions = {},
): UpdatedBundledLibrary | null {
  const plan = bundledLibraryUpdate(p, library);
  if (plan.decision !== 'update') return null;
  const former =
    plan.renameFrom === undefined ? null : getSpecialization(p, plan.renameFrom);
  const updated = updateSpecialization(p, plan.spec, {
    ...options,
    packageSpecName: library.specFile,
    ...(plan.renameFrom === undefined ? {} : { renameFrom: plan.renameFrom }),
  });
  const entry = getSpecialization(updated, plan.spec.id);
  const dir = entry === null ? null : packageDirOf(entry.file);
  const formerDir = former === null ? null : packageDirOf(former.file);
  return {
    project:
      entry === null ? updated : withSizeFields(updated, library, plan.spec, entry.file),
    spec: plan.spec,
    packageFiles: plan.packageFiles,
    supersededDir: formerDir !== null && formerDir !== dir ? formerDir : null,
  };
}

/** Writes the empty size fields of every marking typed by the package, reading its components from `library`. */
function withSizeFields(
  p: Project,
  library: BundledLibrary,
  spec: Spec,
  specFile: string,
): Project {
  const dir = packageDirOf(specFile);
  const readText = (path: string) =>
    dir !== null && path.startsWith(`${dir}/`)
      ? library.files.get(path.slice(dir.length + 1))
      : undefined;
  const catalog = new Map([
    [spec.id, loadSpecComponents(spec, specFile, spec.version, readText)],
  ]);
  const ids = new Set<string>();
  for (const a of p.annotations) if (a.type?.specId === spec.id) ids.add(a.markingId);
  return writeEmptySizeFields(p, catalog, [...ids]);
}
