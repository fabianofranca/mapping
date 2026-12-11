import { BatchContext, type BatchAlias, type BatchLabels } from './batchContext';
import { BatchRuleError } from './batchMarkings';
import { createBatchTree } from './batchTree';
import type { CatalogPattern } from './catalog';
import type { ComponentCatalog } from './componentCatalog';
import { addBackgroundContainer } from './containers';
import type { TextMeasurer } from './components/instantiate';
import { ModelError } from './errors';
import type { TreeProblem } from './intentTree';
import { layoutAfterOperation } from './materializedLayout';
import { qualifyTree } from './patternSearch';
import type { PeopleLookup } from './mentions';
import type { IntentNode } from './intentTree';
import type { ContainerBackground, Project } from './types';

// The screen from a pattern (stage #3658, phase A1, decision 14): a Catalog pattern becomes a container (and one
// container per state, linked as variants) holding the pattern's tree, in one pure call and all or nothing. Each
// container goes through the rules of `add_container` and each tree through `createBatchTree` (the rule of
// `create_tree`), then the layout runs once, as the MCP batch does at its flush. Pure: no DOM, no I/O; the caller
// hands the project, the component catalog, the text measurer and the ids, and keeps the undo entry and the save.

export interface PatternScreenArgs {
  /** The pattern, as the Catalog read it: only a pattern whose file loaded can be created. */
  readonly pattern: CatalogPattern;
  /**
   * The id of the library the pattern belongs to. The file may write its types bare (`card`): with it the trees are
   * qualified as `<specId>/<typeId>` (as the MCP does), so a second library with the same ids is not ambiguous.
   */
  readonly specId?: string;
  readonly width: number;
  readonly height: number;
  /** `#RRGGBB` or a color token reference; the caller resolves a preset's `background`. */
  readonly background: ContainerBackground;
  /** The chosen container classes (set id → class id); none write no key. */
  readonly classes?: Readonly<Record<string, string>> | null;
  /** One more container per state of the pattern file, beside the previous one. */
  readonly states: boolean;
  /** The page of the main container (default: the first page, or the page of `beside`). */
  readonly pageId?: string;
  /** A container: the main one is born to its right. */
  readonly beside?: string;
  /** Where the main container's center should be (goes to the nearest free space). */
  readonly center?: { readonly x: number; readonly y: number };
}

export interface PatternScreenContext {
  readonly catalog: ComponentCatalog;
  readonly measure: TextMeasurer;
  /** A new id for each container and for the variant group (the markings and annotations get theirs from the batch rules). */
  readonly newId: () => string;
  readonly people?: PeopleLookup | undefined;
  readonly labels?: BatchLabels | undefined;
}

export type PatternScreenOutcome =
  | {
      readonly ok: true;
      readonly project: Project;
      /** The main container first, then one per state in the file's order. */
      readonly containerIds: readonly string[];
    }
  | { readonly ok: false; readonly problems: readonly TreeProblem[] };

/** One container to create: its name, the tree it holds and where it goes. */
interface Frame {
  readonly name: string;
  readonly tree: IntentNode;
}

/** The frames of the pattern: the main screen, and with `states` one per state of the file. */
function framesOf(
  pattern: CatalogPattern,
  states: boolean,
  specId: string | undefined,
): { readonly frames: readonly Frame[] } | { readonly problem: TreeProblem } {
  const { file } = pattern;
  if (file === null) {
    return {
      problem: {
        code: 'invalid-arguments',
        message: `the pattern "${pattern.pattern.id}" has no readable file${pattern.problem === undefined ? '' : `: ${pattern.problem.text}`}`,
      },
    };
  }
  const name = pattern.pattern.name;
  const qualify = (tree: IntentNode) =>
    specId === undefined ? tree : qualifyTree(tree, specId);
  const main: Frame = { name, tree: qualify(file.tree) };
  if (!states) return { frames: [main] };
  return {
    frames: [
      main,
      ...file.states.map((state) => ({
        name: `${name} · ${state.name ?? state.id}`,
        tree: qualify(state.tree),
      })),
    ],
  };
}

/** The problem an error of the container rules (a size, a background, a class) becomes. */
function problemOfError(error: unknown): TreeProblem | null {
  if (error instanceof BatchRuleError) {
    return { code: error.code, message: error.message, details: error.details };
  }
  if (error instanceof ModelError) {
    return { code: error.code, message: error.message, cause: error };
  }
  return null;
}

/** What only the main container takes: the page and where it goes (the states go beside the previous one). */
function mainPlacement(args: PatternScreenArgs) {
  return {
    ...(args.beside === undefined ? {} : { beside: args.beside }),
    ...(args.pageId === undefined ? {} : { pageId: args.pageId }),
    ...(args.center === undefined ? {} : { center: args.center }),
  };
}

/** The containers of the frames added to `p`, each beside the previous one and all in one variant group. */
function addFrames(
  p: Project,
  frames: readonly Frame[],
  args: PatternScreenArgs,
  newId: () => string,
): { readonly project: Project; readonly ids: readonly string[] } {
  const group = frames.length > 1 ? newId() : null;
  let project = p;
  const ids: string[] = [];
  for (const frame of frames) {
    const id = newId();
    const previous = ids[ids.length - 1];
    project = addBackgroundContainer(project, {
      id,
      name: frame.name,
      width: args.width,
      height: args.height,
      background: args.background,
      classes: args.classes ?? null,
      ...(group === null ? {} : { variantGroup: group }),
      ...(previous === undefined ? mainPlacement(args) : { beside: previous }),
    });
    ids.push(id);
  }
  return { project, ids };
}

/**
 * The trees of the frames created in their containers, each through `createBatchTree`. The first tree with a problem
 * stops the run: its problems come back and nothing else is kept.
 */
function addTrees(
  p: Project,
  frames: readonly Frame[],
  ids: readonly string[],
  ctx: PatternScreenContext,
): { readonly project: Project } | { readonly problems: readonly TreeProblem[] } {
  let current = p;
  const aliases = new Map<string, BatchAlias>();
  const taken = new Set<string>();
  const context = new BatchContext({
    project: () => current,
    projectName: p.project.name,
    aliases,
    catalog: ctx.catalog,
    measure: ctx.measure,
    people: ctx.people,
    labels: ctx.labels,
  });
  const tableAliases = {
    taken: (name: string) => taken.has(name),
    define: (name: string) => void taken.add(name),
    forget: (name: string) => void taken.delete(name),
  };
  for (const [i, frame] of frames.entries()) {
    const outcome = createBatchTree(context.treeContext([], tableAliases), current, {
      container: ids[i],
      tree: frame.tree,
    });
    if (!outcome.ok) return { problems: outcome.problems };
    current = outcome.project;
  }
  return { project: current };
}

/**
 * The screen of a pattern in `p`: the containers and the trees laid out as `create_tree` lays them out. A rule of the
 * model or of the batch that refuses (a size, a type, a field) is a problem of the outcome and `p` is as it was; an
 * unexpected error (a bug) propagates. With `states` and a pattern file without states, only the main container is
 * created and there is no variant group (`containerIds` has one entry).
 */
export function createPatternScreen(
  p: Project,
  args: PatternScreenArgs,
  ctx: PatternScreenContext,
): PatternScreenOutcome {
  const planned = framesOf(args.pattern, args.states, args.specId);
  if ('problem' in planned) return { ok: false, problems: [planned.problem] };
  const { frames } = planned;
  try {
    const added = addFrames(p, frames, args, ctx.newId);
    const trees = addTrees(added.project, frames, added.ids, ctx);
    if ('problems' in trees) return { ok: false, problems: trees.problems };
    const laid = layoutAfterOperation(
      p,
      trees.project,
      ctx.catalog,
      ctx.measure,
      true,
      undefined,
      ctx.people,
    );
    return { ok: true, project: laid.project, containerIds: added.ids };
  } catch (error) {
    const problem = problemOfError(error);
    if (problem === null) throw error;
    return { ok: false, problems: [problem] };
  }
}
