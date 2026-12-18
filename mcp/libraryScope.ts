import type { ComponentFile } from '../src/model';
import { loadComponent } from './componentTools';
import { ToolError } from './errors';
import { packageByPath, packageOfProject, type PackageSource } from './library';
import type { Roots } from './paths';
import { findProject, loadProject, type LoadedProject } from './projects';

// The libraries a request is about, shared by the tools that take `project`, `specId` or `path`
// (`list_patterns`, `get_pattern`): the scope check, the packages and the component files they hold.

const invalid = (message: string, details?: Record<string, unknown>) =>
  new ToolError('invalid-arguments', message, details);

/** The arguments that choose the libraries in scope (shared with `list_patterns` and `get_pattern`). */
export interface ScopeArgs {
  project?: string | undefined;
  specId?: string | undefined;
  path?: string | undefined;
}

export function checkScope(args: ScopeArgs): void {
  if (
    args.path !== undefined &&
    (args.project !== undefined || args.specId !== undefined)
  )
    throw invalid('`path` cannot go with `project` or `specId`');
  if (args.specId !== undefined && args.project === undefined)
    throw invalid('`specId` needs `project`');
  if (args.path === undefined && args.project === undefined)
    throw invalid(
      'give `project` (every applied specialization, or one with `specId`) or `path`',
    );
}

/** The component file of each type that loads; a file that is missing or does not load is skipped. */
export async function componentsOf(
  source: PackageSource,
): Promise<Map<string, ComponentFile>> {
  const found = new Map<string, ComponentFile>();
  for (const layer of source.spec.layers) {
    for (const type of layer.annotationTypes) {
      const loaded = await loadComponent(source, type);
      if (loaded?.component !== undefined) found.set(type.id, loaded.component);
    }
  }
  return found;
}

/** The packages the request is about and, by `project`, the project they were read from. */
export interface PackageScope {
  readonly sources: PackageSource[];
  /** By `project`: the loaded project and the file of the applied copy behind each source. */
  readonly project?: {
    readonly loaded: LoadedProject;
    readonly files: readonly string[];
  };
}

/**
 * The packages the request is about, in order: every applied specialization, one by `specId`, or one by `path`
 * (decision 9 of #3588, decision 16 of #3591). The scope, the `not-found` of a `specId` and the copy that is
 * missing or invalid are the same for every tool that takes these arguments.
 */
export async function packagesInScope(
  roots: Roots,
  args: ScopeArgs,
): Promise<PackageScope> {
  if (args.path !== undefined)
    return { sources: [await packageByPath(roots, args.path)] };
  const location = await findProject(roots, args.project!);
  const loaded = await loadProject(roots, location);
  const all = loaded.project.specializations;
  const applied = all.filter((s) => args.specId === undefined || s.id === args.specId);
  if (args.specId !== undefined && applied.length === 0) {
    throw new ToolError('not-found', `specialization not applied: ${args.specId}`, {
      applied: all.map((s) => s.id),
    });
  }
  if (args.specId !== undefined && applied[0]?.spec === null) {
    throw new ToolError(
      'not-found',
      `the copy of the specialization is missing or invalid: ${args.specId}`,
      { applied: all.map((s) => s.id) },
    );
  }
  const sources: PackageSource[] = [];
  const files: string[] = [];
  for (const s of applied) {
    // A copy that is missing or invalid has no specialization and is left out.
    if (s.spec === null) continue;
    sources.push(packageOfProject(roots, location.dir, s.file, s.spec));
    files.push(s.file);
  }
  return { sources, project: { loaded, files } };
}
