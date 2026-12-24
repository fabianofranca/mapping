import type { ReadonlySignal } from '@preact/signals';
import { createContext, type ComponentChildren } from 'preact';
import { useContext } from 'preact/hooks';
import { useEditor } from './EditorContext';
import type { Entry, Layer, RowParent, TableRow } from '../model';
import type { DetailsSection } from '../store/ui';

// Details extension point (phase 9.5): the normal panels (`MarkingPanel`,
// `SelectionPanel`, `AnnotationsPanel`, `AnnotationEditor`, `TypedFields`,
// `KeyValueGrid`, `TableField`, `MarkingColorField`) ask here, field by field, what to
// draw beyond the control (a marker, a badge, a row that goes away), without knowing who
// answers. Outside a provider the value is `null` and the panel is the usual one: one context
// read per component, nothing more. Today the provider is the proposal review
// (`ui/review/ReviewItemPanel.tsx`).

/** A row that is no longer in the shown value, drawn where it was. */
export interface RemovedEntry {
  readonly entry: Entry;
  /** Position the pair had in the list. */
  readonly index: number;
}

/** An annotation that is no longer on the shown marking, with its drawing. */
export interface RemovedAnnotation {
  readonly id: string;
  /** Position the annotation had among those of the layer. */
  readonly index: number;
  readonly node: ComponentChildren;
}

/** Rows of a table that the shown value gained, and the note of those that went away. */
export interface TableRowsExtra {
  readonly added: ReadonlySet<string>;
  /** Cells that changed (row id, then column key) with the text they had before (stage #5229, RV4, D24). */
  readonly changedCells?: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /** Rows of this level that left, to draw struck through with "Removed" where they were (D24). */
  readonly removedRows?: readonly {
    readonly row: TableRow;
    /** The id of the row it followed that is still here (`null`: it was first, or nothing before it stayed). */
    readonly after: string | null;
  }[];
  /** Name of the badge + the new rows ("New row"). */
  readonly addedLabel: string;
  /** Text below the table (e.g. the rows that go away); `null` with nothing to say. */
  readonly note: ComponentChildren;
  /** Rows of this level that are new, leave or changed (the line under the Details control). */
  readonly counts?: TableRowCounts;
}

export interface TableRowCounts {
  readonly added: number;
  readonly removed: number;
  readonly changed: number;
}

export interface DetailsExtension {
  /**
   * What goes with the field `field` of the entity `entityId` (the marker), or `null`. The
   * fields are those of `Change.field` (`name`, `rect`, `parentId`, `file`, `markingColor`,
   * `parentAnnotationId`, `markingId`, `layerId`, `type`, `values.<key>`,
   * `entries.<id>`); `''` is the whole entity (the annotation header).
   */
  readonly mark: (entityId: string, field: string) => ComponentChildren;
  /**
   * What the field draws in place of its control (stage #5731, decision 67): the value that will be used in a merge
   * conflict, with its tag. `null` leaves the control; outside a merge it always does. Every site that calls `mark`
   * asks it first.
   */
  readonly value: (entityId: string, field: string) => ComponentChildren;
  /**
   * The panel of a field whose `mark` sits in a narrow place (a pair, the annotation header), drawn by the site on a
   * full-width row; `null` outside a merge conflict.
   */
  readonly row: (entityId: string, field: string) => ComponentChildren;
  /**
   * Row below the field's control (the change note, the badge of the replaced proposal),
   * or `null`.
   */
  readonly below: (entityId: string, field: string) => ComponentChildren;
  /**
   * "Only changed" (RV4, D5; decision 93 of #5731): the field of this entity has no change, so the filter hides it.
   * `false` for a field with a change (a conflict, a direct one or an agent's) and for a new or removed entity.
   */
  readonly unchanged: (entityId: string, field: string) => boolean;
  /** Whether the section has a change (a section with none leaves under the filter). */
  readonly changedSection: (section: DetailsSection) => boolean;
  /** The shown item offers "Only changed": it has changed fields. Without it the filter does nothing. */
  readonly filterable: boolean;
  /** Item header right below the identity (the decision and the warnings); `null` without it. */
  readonly header: (entityId: string) => ComponentChildren;
  /** Decision of the created or removed annotation (✓ ✕), in its header; `null` on the others. */
  readonly decision: (entityId: string) => ComponentChildren;
  /** "Other changes" section at the end of the item panel (what has no field), or `null`. */
  readonly others: (entityId: string) => ComponentChildren;
  /** Badges below the entity name, and whether the name is struck through. */
  readonly identity: (entityId: string) => {
    readonly flags: ComponentChildren;
    readonly struck: boolean;
  } | null;
  /** Extra summary in the header of a collapsible section ("3 changes"), or `null`. */
  readonly sectionSummary: (section: DetailsSection) => string | null;
  /** Annotations that left the marking in this layer, to draw where they were. */
  readonly removedAnnotations: (
    markingId: string,
    layerId: string,
  ) => readonly RemovedAnnotation[];
  /**
   * Layers that are not in the shown project (the proposal drops a free layer with its last
   * annotation) but still have an annotation of this marking to draw struck through, in the
   * order of the current project.
   */
  readonly removedLayers: (markingId: string) => readonly Layer[];
  /** Pairs that left the free annotation, to draw struck through where they were. */
  readonly removedEntries: (annotationId: string) => readonly RemovedEntry[];
  /**
   * New rows and the note of those that went away from a table field, or `null`. With `parent` (a nested table, decision
   * 27 of #4119): the sub-table of that row of the field's tree; the new rows are those of the whole tree, the note
   * counts the rows that left that sub-table.
   */
  readonly tableRows: (
    annotationId: string,
    key: string,
    parent?: RowParent,
  ) => TableRowsExtra | null;
  /**
   * Large groups: how many annotations to show at first and how many the "show
   * more" button adds each time, with the button text. `null`: all.
   */
  readonly annotationPage: {
    readonly first: number;
    readonly step: number;
    readonly label: (count: number) => string;
    /**
     * Id of the annotation that must be in view, even past "show more" (the change
     * selected in the Proposals window). A signal: only the group that reads it redoes.
     */
    readonly reveal: ReadonlySignal<string | null>;
  } | null;
  /** Name (screen reader only) of the grid column where the marker sits. */
  readonly markColumn: string;
}

export const DetailsExtensionContext = createContext<DetailsExtension | null>(null);

/** The Details extension in effect (`null` in the normal panel). */
export function useDetailsExtension(): DetailsExtension | null {
  return useContext(DetailsExtensionContext);
}

/** What an extension answered counts only when it draws something: not `''`, `[]` or `false`. */
export function hasContent(c: unknown): boolean {
  if (c === undefined || c === null || c === false || c === '') return false;
  return !(Array.isArray(c) && c.length === 0);
}

/** The control of a field, or what the extension draws in its place. */
export function drawnValue(
  ext: DetailsExtension | null,
  entityId: string,
  field: string,
  control: ComponentChildren,
): ComponentChildren {
  return ext?.value(entityId, field) ?? control;
}

/** What "Only changed" keeps on screen (decision 94 of #5731): the panels ask this, and only this. */
export interface ChangedOnly {
  /** The filter is hiding what did not change. */
  readonly on: boolean;
  /** Whether a row stays: any of its fields changed. `''` stands for what is no field, shown only on a new entity. */
  readonly field: (entityId: string, ...fields: string[]) => boolean;
  readonly section: (section: DetailsSection) => boolean;
}

export function useChangedOnly(): ChangedOnly {
  const ext = useDetailsExtension();
  const { ui } = useEditor();
  const on = ext !== null && ext.filterable && ui.reviewChangedOnly.value;
  return {
    on,
    field: (entityId, ...fields) =>
      !on || fields.some((f) => !ext.unchanged(entityId, f)),
    section: (section) => !on || ext.changedSection(section),
  };
}

/** A row that leaves with "Only changed" when none of its fields changed. */
export function OnlyChanged({
  entityId,
  fields,
  children,
}: {
  readonly entityId: string;
  readonly fields: readonly string[];
  readonly children: ComponentChildren;
}) {
  return useChangedOnly().field(entityId, ...fields) ? <>{children}</> : null;
}
