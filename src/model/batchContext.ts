import {
  addBatchTypedAnnotation,
  setBatchColumns,
  setBatchValues,
  type AnnotationResolver,
  type RowAliases,
  type RowAliasTarget,
} from './batchAnnotations';
import { BatchRuleError, type MarkingContext } from './batchMarkings';
import type { TreeAliases, TreeContext } from './batchTree';
import {
  aliasKindLabel,
  markingRootPageId,
  guardMinSize,
  resolveItem,
  resolveLayer,
  resolveNearTarget,
  resolveType,
  type AliasKind,
  type RefContext,
} from './batchRefs';
import { markingTypeName, type ComponentCatalog } from './componentCatalog';
import { componentTypes, type ComponentType } from './componentMarkings';
import type { TextMeasurer } from './components/instantiate';
import { refImageLabel, shortCode } from './itemRef';
import type { PeopleLookup } from './mentions';
import { projectIndex } from './projectIndex';
import { projectLayerFor } from './specLookup';
import type { Layer, Project } from './types';

// The marking context of the batch rules outside the MCP batch (stage #2035 for a format plugin's result, stage #3658
// for the screen of a pattern): how the references of an operation resolve (an item by alias or code, a layer, a type,
// a `near` target, the page of a container), how a typed annotation is created and filled, and the labels the rules'
// messages use. It was `applyFormatResult`'s own; it lives here so both callers build it the same way. Pure: no DOM.

/** A local alias: an item the caller created, or a row of a table (`$name`). */
export type BatchAlias =
  { readonly kind: AliasKind; readonly id: string } | RowAliasTarget;

/** The readable labels of the rules' messages. */
export interface BatchLabels {
  markingLabel(p: Project, id: string): string;
  containerLabel(p: Project, id: string): string;
}

/** What the context reads from its caller; `project` and `aliases` are read at each use, as the caller changes them. */
export interface BatchContextSource {
  /** The project as it stands now (the references resolve against it). */
  readonly project: () => Project;
  /** The project's name: the `mapping://` references cite it. */
  readonly projectName: string;
  /** The caller's alias table (read only; the caller defines the aliases). */
  readonly aliases: ReadonlyMap<string, BatchAlias>;
  readonly catalog: ComponentCatalog;
  readonly measure: TextMeasurer;
  readonly people?: PeopleLookup | undefined;
  /** Readable labels; the default is the item's name or its short code. */
  readonly labels?: BatchLabels | undefined;
  /** The marking context's `fromFormat` flag (a format plugin's result gives the size of its source file). */
  readonly fromFormat?: boolean;
}

function defaultMarkingLabel(p: Project, id: string): string {
  const marking = projectIndex(p).markings.get(id);
  if (marking?.name) return marking.name;
  const typeName = marking ? markingTypeName(p, id) : null;
  return `${typeName ?? 'Marking'} ${shortCode(p, 'm', id)}`;
}

function defaultContainerLabel(p: Project, id: string): string {
  const container = projectIndex(p).containers.get(id);
  return (container && refImageLabel(container)) ?? id;
}

const DEFAULT_LABELS: BatchLabels = {
  markingLabel: defaultMarkingLabel,
  containerLabel: defaultContainerLabel,
};

/** The references, annotation hooks and labels of the batch rules, over the caller's project and alias table. */
export class BatchContext {
  private componentTypesCache: {
    specs: Project['specializations'];
    map: ReadonlyMap<string, ComponentType>;
  } | null = null;

  constructor(private readonly source: BatchContextSource) {}

  labels(): BatchLabels {
    return this.source.labels ?? DEFAULT_LABELS;
  }

  refContext(): RefContext {
    const { aliases } = this.source;
    return {
      projectName: this.source.projectName,
      alias: (name, kind) => this.alias(name, kind),
      containerAlias: (name) => {
        const target = aliases.get(name);
        return target && target.kind === 'i' && 'id' in target ? target : undefined;
      },
    };
  }

  private alias(name: string, kind: AliasKind): { readonly id: string } {
    const target = this.source.aliases.get(name);
    if (!target) {
      throw new BatchRuleError(
        'unknown-alias',
        `unknown alias: ${name} (create the item with "as" in an earlier operation)`,
        { alias: name },
      );
    }
    if (target.kind !== kind) {
      throw new BatchRuleError(
        'wrong-kind',
        `the alias ${name} is not ${aliasKindLabel(kind)}`,
      );
    }
    return { id: 'id' in target ? target.id : '' };
  }

  layer(ref: string, p: Project): Layer {
    return resolveLayer(
      this.refContext(),
      p,
      ref,
      (specId, layerId) => projectLayerFor(p, specId, layerId) ?? null,
    );
  }

  annotationRefs(): AnnotationResolver {
    const rc = this.refContext();
    const { aliases } = this.source;
    return {
      marking: (ref) => resolveItem(rc, this.source.project(), ref, 'm'),
      annotation: (ref, p) => resolveItem(rc, p, ref, 'a'),
      layer: (ref, p) => this.layer(ref, p),
      type: (ref, p) => resolveType(p, ref),
      rowAlias: (name) => {
        const target = aliases.get(name);
        if (target?.kind !== 'row') this.alias(name, 'row');
        return target as RowAliasTarget;
      },
      aliasTaken: (name) => aliases.has(name),
      markingLabel: (p, id) => this.labels().markingLabel(p, id),
    };
  }

  /** The component type of an annotation type of `p`, the first one winning like the `find` by specialization and type. */
  private componentTypeMap(p: Project): ReadonlyMap<string, ComponentType> {
    const cached = this.componentTypesCache;
    if (cached?.specs === p.specializations) return cached.map;
    const map = new Map<string, ComponentType>();
    for (const t of componentTypes(p, this.source.catalog)) {
      const key = `${t.specId}/${t.typeId}`;
      if (!map.has(key)) map.set(key, t);
    }
    this.componentTypesCache = { specs: p.specializations, map };
    return map;
  }

  markingContext(rowAliases: RowAliases): MarkingContext {
    const rc = this.refContext();
    const labels = this.labels();
    const res = this.annotationRefs();
    const now = this.source.project;
    return {
      catalog: this.source.catalog,
      measurer: this.source.measure,
      refs: {
        marking: (ref) => resolveItem(rc, now(), ref, 'm'),
        container: (ref, p = now()) => resolveItem(rc, p, ref, 'i'),
        layer: (ref) => this.layer(ref, now()),
        type: (ref) => resolveType(now(), ref),
        nearTarget: (ref) => resolveNearTarget(rc, now(), ref),
        pageFor: (p, containerId, args) =>
          markingRootPageId(rc, p, args, containerId, args),
        componentType: (p, type) =>
          this.componentTypeMap(p).get(`${type.specId}/${type.typeId}`) ?? null,
        markingLabel: labels.markingLabel,
        containerLabel: labels.containerLabel,
        guardMinSize,
      },
      annotate: {
        typed: (p, id, markingId, args) =>
          addBatchTypedAnnotation(
            res,
            p,
            id,
            markingId,
            { ...args, ownerId: null },
            rowAliases,
          ),
        setColumns: (p, annotationId, columns) =>
          setBatchColumns(p, annotationId, columns),
        setValues: (p, annotationId, values) =>
          setBatchValues(res, p, annotationId, values, rowAliases),
      },
      ...(this.source.fromFormat === true ? { fromFormat: true } : {}),
      people: this.source.people,
    };
  }

  /**
   * The context of `createBatchTree`: the marking context plus the caller's alias table. A node's marking is not in
   * the project the references read until its tree is done, so the tree's own ids resolve without looking there.
   */
  treeContext(rowAliases: RowAliases, aliases: TreeAliases): TreeContext {
    const base = this.markingContext(rowAliases);
    const made = new Set<string>();
    return {
      ...base,
      refs: {
        ...base.refs,
        marking: (ref) => (made.has(ref) ? ref : base.refs.marking(ref)),
      },
      created: (markingId) => void made.add(markingId),
      aliases,
    };
  }
}
