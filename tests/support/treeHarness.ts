import {
  BatchRuleError,
  approximateMeasurer,
  componentTypes,
  layoutAfterOperation,
  projectIndex,
  setBatchValues,
  addBatchTypedAnnotation,
  type AnnotationResolver,
  type ComponentCatalog,
  type Project,
} from '../../src/model';
import { resolveType } from '../../src/model/batchRefs';
import {
  createBatchTree,
  type CreatedTreeNode,
  type CreateTreeArgs,
  type TreeContext,
} from '../../src/model/batchTree';

// The model's tree creation with the hooks a caller gives (references, aliases, values), shared by the tests of
// the intent tree (`docs/TREE-FORMAT.md`): the batch's creation and the reader's round trip.

export type Alias = { readonly kind: 'marking' | 'annotation'; readonly id: string };

export interface Harness {
  readonly ctx: TreeContext;
  readonly base: Project;
  readonly aliases: Map<string, Alias>;
}

/** The hooks a caller gives the rules: references, aliases (the tree's own go through `aliases`) and values. */
export function harness(catalog: ComponentCatalog, base: Project): Harness {
  const aliases = new Map<string, Alias>();
  const named = (ref: string, kind: Alias['kind']): string => {
    if (!ref.startsWith('$')) return ref;
    const found = aliases.get(ref);
    if (found === undefined) {
      throw new BatchRuleError('unknown-alias', `unknown alias: ${ref}`, { alias: ref });
    }
    if (found.kind !== kind) {
      throw new BatchRuleError('wrong-kind', `the alias ${ref} is not a ${kind}`);
    }
    return found.id;
  };
  const res: AnnotationResolver = {
    marking: (ref) => named(ref, 'marking'),
    annotation: (ref) => named(ref, 'annotation'),
    layer: (ref, p) => {
      const layer = projectIndex(p).layers.get(ref);
      if (layer === undefined) throw new BatchRuleError('not-found', `no layer ${ref}`);
      return layer;
    },
    type: (ref, p) => resolveType(p, ref),
    rowAlias: (name) => {
      throw new BatchRuleError('unknown-alias', `unknown alias: ${name}`);
    },
    aliasTaken: (name) => aliases.has(name),
    markingLabel: (_p, id) => id,
  };
  const ctx: TreeContext = {
    catalog,
    measurer: approximateMeasurer,
    refs: {
      marking: (ref) => named(ref, 'marking'),
      container: (ref) => named(ref, 'marking'),
      layer: (ref) => res.layer(ref, base),
      type: (ref) => resolveType(base, ref),
      nearTarget: (ref) => ({
        kind: projectIndex(base).containers.has(ref) ? 'container' : 'marking',
        id: ref,
      }),
      pageFor: () => undefined,
      componentType: (p, type) =>
        componentTypes(p, catalog).find(
          (t) => t.specId === type.specId && t.typeId === type.typeId,
        ) ?? null,
      markingLabel: (_p, id) => id,
      containerLabel: (_p, id) => id,
      guardMinSize: (_minSize, _what, run) => run(),
    },
    annotate: {
      typed: (p, id, markingId, args) =>
        addBatchTypedAnnotation(res, p, id, markingId, { ...args, ownerId: null }, []),
      setValues: (p, annotationId, values) =>
        setBatchValues(res, p, annotationId, values, []),
    },
    aliases: {
      taken: (alias) => aliases.has(alias),
      define: (alias, kind, id) => void aliases.set(alias, { kind, id }),
      forget: (alias) => void aliases.delete(alias),
    },
  };
  return { ctx, base, aliases };
}

/** A tree created through the model, and laid out as the batch does after the operation. */
export function createTreeIn(
  catalog: ComponentCatalog,
  base: Project,
  args: CreateTreeArgs,
): { project: Project; created: readonly CreatedTreeNode[] } {
  const { ctx } = harness(catalog, base);
  const outcome = createBatchTree(ctx, base, args);
  if (!outcome.ok) throw new Error(JSON.stringify(outcome.problems));
  const laid = layoutAfterOperation(base, outcome.project, catalog, approximateMeasurer);
  return { project: laid.project, created: outcome.created };
}
