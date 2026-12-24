import type { TokenSelection } from './components/tokens';
import type { IconSet } from './components/icons';
import type { Spec } from './spec';
import type { AuthorStamp } from './authorship';

// Types of the `mapping.json` (schema v36). See docs/FORMAT.md. Everything is `readonly`: the model is immutable and
// the operations always return a new project.

export const SCHEMA_VERSION = 36;
/** Drawing mode (v24): axis → entry of the specializations' `tokens` (the same shape as a token selection). */
export type DrawingModeMap = TokenSelection;

/** A container background that names a color token (schema v24): the name only. */
export interface ContainerBackgroundToken {
  readonly $token: string;
}

/** The background of a container without a file: `#RRGGBB` or a token reference. */
export type ContainerBackground = string | ContainerBackgroundToken;
/** The reading directions the file accepts (v20): single source of the type and the schemas (zod, MCP). */
export const READING_DIRECTIONS = ['ltr', 'rtl'] as const;
/** Reading direction (v20): left to right or right to left. */
export type ReadingDirection = (typeof READING_DIRECTIONS)[number];
export const APP_ID = 'mapping';
/** Value written before the product was renamed: still accepted on read and becomes `APP_ID`. */
export const LEGACY_APP_ID = 'mapeador-imagens';
export const COORDINATE_SYSTEM = 'image-pixels-exif-oriented';

/** Rectangle in whole pixels of the original image. */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Position of the image on the canvas. `scale` = canvas units per image pixel. */
export interface Placement {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

/**
 * Identity of the item in an external system (v8), so that a re-export recognizes the same
 * elements. The core does not interpret `system` (e.g. `"design-tool"`): it is just text.
 */
export interface ExternalSource {
  /** Source system (free text, non-empty). */
  readonly system: string;
  /** Id of the element in the source system (non-empty). */
  readonly id: string;
  /** Address of the element at the source; `null` when there is none. */
  readonly url: string | null;
}

/** Native JSON value (values of typed annotations). */
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

/** Source layer in an applied specialization. */
export interface LayerSpecRef {
  readonly specId: string;
  readonly layerId: string;
}

/**
 * The icon of a free layer (v33): a name of the icon set of an applied specialization (`{ spec, name }`, `spec` is the
 * specialization id) or of a project icon pack (`{ pack, name }`, `pack` is the pack id).
 */
export type LayerIconRef =
  | { readonly spec: string; readonly name: string }
  | { readonly pack: string; readonly name: string };

export interface Layer {
  readonly id: string;
  readonly name: string;
  readonly color: string;
  /**
   * Icon of a free layer (v33); absent when none (`null` is never written). Having an icon means having a marker. A
   * specialization layer stores none (its icon is read from the applied specialization); one that does is an
   * inconsistent file (`layer-icon-on-spec`).
   */
  readonly icon?: LayerIconRef;
  /** `null` = free layer; otherwise, the specialization layer it came from. */
  readonly spec: LayerSpecRef | null;
}

export interface ProjectContainer {
  readonly id: string;
  /** Editable label; `null` = the app shows the file name. It does not rename the file. */
  readonly name: string | null;
  /**
   * File in `images/`; `null` = container with no file (v10): without a file, only `width`,
   * `height` and `background`.
   */
  readonly file: string | null;
  readonly width: number;
  readonly height: number;
  readonly placement: Placement;
  /**
   * Canvas marking that contains the container (v13), derived from the geometry by the settle
   * (`settleHierarchy`); `null` = none. Never chosen by hand.
   */
  readonly parentId: string | null;
  /** Page the container lives on (v21): a `pages[].id`. */
  readonly pageId: string;
  /** Border color of this image's markings (`#RRGGBB`); `null` = the theme's neutral color. */
  readonly markingColor: string | null;
  /** Locked (v5): cannot be moved, resized or deleted. Selection stays free. */
  readonly locked: boolean;
  /** Identity in the source system (v8); `null` = no source. */
  readonly source: ExternalSource | null;
  /**
   * Background of the container with no file (v10): `#RRGGBB` or, since v24, `{ "$token": "<name>" }`
   * (a color token of the applied specializations, resolved in the container's effective selection);
   * `null` on an image with a file.
   */
  readonly background: ContainerBackground | null;
  /**
   * Drawing mode the container pins (v18; a map axis → entry since v24, e.g. `{ theme: "dark" }`); absent
   * or `null` = follows the project's. It pins only the axes it lists and follows the project in the
   * others. The entries choose the values of the specializations' `tokens`, they do not depend on the
   * interface theme. An empty map and `null` are read as absent and never written.
   */
  readonly drawingMode?: DrawingModeMap | null;
  /**
   * Density (v19): how many image pixels one component unit is worth (dp, pt, logical px at 1x),
   * from 0.5 to 8; absent or `null` = 1. The markings stay in image pixels.
   */
  readonly density?: number | null;
  /**
   * Reading direction the container pins (v20); absent or `null` = follows the project's. It applies
   * to the drawing of components (rows, grids, `start`/`end`, `mirror`).
   */
  readonly direction?: ReadingDirection | null;
  /**
   * Chosen container classes (v23): set id → class id, only of the sets a specialization declares as
   * chosen (`containerClasses` without `by`). Absent or `null` = no choice; an empty map is never
   * written. A set or class that no applied specialization declares is kept (it gives no class).
   */
  readonly classes?: Readonly<Record<string, string>> | null;
  /**
   * Variant group (v26): the containers with the same value are variants of each other (the same
   * screen in another size). A string of any length; absent, `null` or `""` = no link, and neither `null` nor
   * `""` is ever written (the load reads them as absent). A group no other container shares is a group of
   * one: it is kept, gives no variant and is not an error.
   */
  readonly variantGroup?: string | null;
  /**
   * Mirror (v36): the id of the original container; only on a mirror. A mirror stores `file` and `background`
   * `null` (it shows the original's) and copies of the original's size and settings. `null` and `""` read as
   * absent and are never written.
   */
  readonly mirrorOf?: string;
}

import {
  ANCHOR_ALIGNS,
  ANCHOR_SIDES,
  type AnchorAlign,
  type AnchorSide,
} from './anchorSides';
export { ANCHOR_ALIGNS, ANCHOR_SIDES, type AnchorAlign, type AnchorSide };

/**
 * Anchor of a marking (v20): the marking sits against another in the same space (`to`), on side
 * `side`, aligned by `align`, with the `offset` in pixels of the space (`main` = distance from the
 * anchor's edge, negative overlaps; `cross` = offset along the side). Absent fields take the
 * component's defaults. It does not take part in containment: who contains whom is only geometry.
 */
export interface MarkingAnchor {
  readonly to: string;
  readonly side?: AnchorSide;
  readonly align?: AnchorAlign;
  readonly offset?: { readonly main: number; readonly cross: number };
}

export interface Marking {
  readonly id: string;
  /**
   * Space of the marking (v13): the container (`rect` in whole pixels of it) or `null`, a canvas
   * marking (`rect` in whole canvas units, coordinates may be negative). Decided by the geometry
   * when settling (`settleHierarchy`).
   */
  readonly containerId: string | null;
  /**
   * The smallest marking in the same space that fully contains it (v13: derived by the settle,
   * never chosen by hand); `null` = none.
   */
  readonly parentId: string | null;
  /**
   * Slot of the parent the marking sits in (v27, stored structure): the id of one of the
   * parent's slots. Only on a materialized marking whose parent is a materialized marking with
   * named slots; absent reads as no slot (a component with a single slot never stores it).
   */
  readonly slot?: string;
  /**
   * Page of the marking (v21): a `pages[].id` on a canvas marking (null `containerId`, floating
   * included); `null` on a container marking (its page is the container's).
   */
  readonly pageId: string | null;
  readonly name: string | null;
  readonly rect: Rect;
  readonly needsReview: boolean;
  /**
   * Locked (v5): cannot be moved, resized or deleted, and locking the parent
   * locks the geometry of the descendants. Selection and annotations stay free.
   */
  readonly locked: boolean;
  /**
   * Floating (v13): a comment over the canvas (a note), outside the containment tree in both
   * directions. It always lives on the canvas (null `containerId` and `parentId`) and is drawn
   * above everything.
   */
  readonly floating: boolean;
  /**
   * Decorative (v25): draws something in its space (a frame, a bracket, a divider) and takes
   * part in containment as a child like any marking, but is never the parent of a marking or of
   * a container. Never together with `floating`. Absent reads as `false`.
   */
  readonly decorative: boolean;
  /**
   * The child's own layout in its parent's slot (v34, stage #5491, decision 18): where it sits on the cross axis
   * (`align`) and on the other one (`justify`), its share of the free main-axis space (`weight`, Compose
   * `Modifier.weight`) and the tracks it covers in a grid (`span`). All optional, absent by default and written only
   * when set; valid on any marking, read only on a materialized child of a laid-out slot (elsewhere kept and ignored).
   */
  readonly align?: ChildAlign;
  readonly justify?: ChildAlign;
  readonly weight?: number;
  readonly span?: number;
  /**
   * Whether a weighted child takes its whole share (`true`, the default) or only what it needs and shrinks when the
   * space runs out (`false`, Compose `Modifier.weight(w, fill = false)`; v35, stage #5622). Qualifies `weight`; absent
   * by default and written only when set; kept and ignored where the layout does not read it.
   */
  readonly weightFill?: boolean;
  /** Identity in the source system (v8); `null` = no source. */
  readonly source: ExternalSource | null;
  /**
   * Anchor (v20): snaps the marking to another in the same space; absent or `null` = no anchor.
   * Moving the anchor takes the anchored ones along; resizing it does not.
   */
  readonly anchor?: MarkingAnchor | null;
  /**
   * Who created the marking and when (v31, authorship): written only by the store's stamp. Absent = unknown (every
   * marking from before v31); never `null`.
   */
  readonly created?: AuthorStamp;
  /**
   * Who last changed the marking's content (its name or its annotations) and when (v31): written only by the store's
   * stamp. Absent = never edited or unknown; never `null`.
   */
  readonly edited?: AuthorStamp;
}

/** The values of a marking's own `align` and `justify` (v34). */
export const CHILD_ALIGN_VALUES = ['start', 'center', 'end', 'stretch'] as const;
export type ChildAlign = (typeof CHILD_ALIGN_VALUES)[number];

/** Side of a marking where the arrow attaches (v13). */
export type ArrowSide = 'top' | 'right' | 'bottom' | 'left';

/** Stroke style of the arrow (v13): `curve` is the default. */
export type ArrowStyle = 'straight' | 'curve' | 'elbow';

export const ARROW_SIDES: readonly ArrowSide[] = ['top', 'right', 'bottom', 'left'];
export const ARROW_STYLES: readonly ArrowStyle[] = ['straight', 'curve', 'elbow'];
export const DEFAULT_ARROW_STYLE: ArrowStyle = 'curve';

/**
 * Arrow (v13, decision 14): a marking that points. It links two markings (`from`, `to`), has
 * its own route and style and can have annotations per layer (`annotations[].markingId` = the
 * arrow's id; ids share the same space as the markings'). It is outside the containment tree: it has
 * no `rect`, container or parent.
 */
export interface Arrow {
  readonly id: string;
  /** Origin marking. */
  readonly from: string;
  /** Destination marking (different from `from`). */
  readonly to: string;
  /** Side of the origin; `null` = the default edge to edge. */
  readonly fromSide: ArrowSide | null;
  /** Side of the destination; `null` = the default edge to edge. */
  readonly toSide: ArrowSide | null;
  /**
   * Waypoints, set only by the person. Space derived from the two ends, never stored
   * (decision (d)): container pixels when both are in the same container; otherwise,
   * canvas units. `[]` = default route.
   */
  readonly points: readonly ArrowPoint[];
  readonly style: ArrowStyle;
  /** Label over the arrow; `null` = no label. */
  readonly name: string | null;
  /** Locked: the route and the ends do not change; selection and annotations stay free. */
  readonly locked: boolean;
  /** Who created the arrow and when (v31, authorship): as on `Marking.created`. */
  readonly created?: AuthorStamp;
  /** Who last changed the arrow's content (its name or its annotations) and when (v31): as on `Marking.edited`. */
  readonly edited?: AuthorStamp;
}

/** Point (container pixels or canvas units, depending on who uses it). */
export interface ArrowPoint {
  readonly x: number;
  readonly y: number;
}

export interface Entry {
  /** Stable id of the tuple: references (`ref`) survive renaming the key. */
  readonly id: string;
  readonly key: string;
  readonly value: string;
}

/** Type of a typed annotation. */
export interface AnnotationTypeRef {
  readonly specId: string;
  readonly typeId: string;
}

/** Values of a typed annotation, by field `key` (see docs/FORMAT.md, "References (`ref`)"). */
export type TypedValues = { readonly [key: string]: JsonValue };

/** The type of a custom column's cell (v32). */
export const TABLE_COLUMN_TYPES = ['string', 'number', 'boolean'] as const;
export type TableColumnType = (typeof TABLE_COLUMN_TYPES)[number];

/** One custom column of a table field (v32): `id` is the key of its cells in every row. */
export interface TableColumn {
  readonly id: string;
  readonly name: string;
  readonly type: TableColumnType;
}

/** The custom columns of an annotation or a style: the list of each `customColumns` table field, by field key. */
export type TableColumns = { readonly [fieldKey: string]: readonly TableColumn[] };

/** Row of a `table` field: the column keys plus the internal id `_id`. */
export type TableRow = { readonly _id: string; readonly [key: string]: JsonValue };

/** Reference to a tuple of a free annotation. */
export interface EntryRef {
  readonly annotationId: string;
  readonly entryId: string;
}

/** Reference to a labeled `table` row. */
export interface RowRef {
  readonly annotationId: string;
  readonly key: string;
  readonly rowId: string;
}

/** Reference to a labeled simple field. */
export interface FieldRef {
  readonly annotationId: string;
  readonly key: string;
}

/**
 * Reference to the whole annotation (v17): only the `annotationId`, with no `key`, `entryId` or
 * `rowId`. (`AnnotationRef` is already the output reference of `refs.ts`.)
 */
export interface WholeRef {
  readonly annotationId: string;
}

/** Value of a `ref` field: one of the four formats (docs/FORMAT.md, "References (`ref`)"). */
export type RefValue = EntryRef | RowRef | FieldRef | WholeRef;

/**
 * Local override of a platform's repository (v11), at the project level: where the clone is.
 * The repository's address belongs to the specialization (`platforms[].repo`).
 */
export interface PlatformRepo {
  /** Root of the clone, relative to the project folder (e.g. `../..`); `null` = not given. */
  readonly localPath: string | null;
}

/** `platformRepos` of the `mapping.json`: local override by platform id. */
export type PlatformRepos = { readonly [platformId: string]: PlatformRepo };

/**
 * Local override of a specialization's document repository (v14), at the project level: where
 * the clone is. The repository's address belongs to the specialization (`docRepos`).
 */
export interface DocRepo {
  /** Root of the clone, relative to the project folder (e.g. `../docs`). */
  readonly localPath: string;
}

/** `docRepos` of the `mapping.json`: local override by document repository id. */
export type DocRepos = { readonly [docRepoId: string]: DocRepo };

export interface Annotation {
  readonly id: string;
  /** Marking (or arrow, v13) that owns the annotation. */
  readonly markingId: string;
  readonly layerId: string;
  readonly name: string | null;
  /** "Owner" annotation (same marking, another layer, no cycles) or `null`. */
  readonly parentAnnotationId: string | null;
  /**
   * Role this annotation fills in the owner (v14): id of a `childRoles` of the owner's type, or
   * `null` = no role. It only exists with an owner (non-null `parentAnnotationId`). A missing role
   * and a role the owner does not offer become pending items (`missing-role`, `unknown-role`), not errors.
   */
  readonly parentRole: string | null;
  /** `null` = free annotation (pairs in `entries`). */
  readonly type: AnnotationTypeRef | null;
  /** Values of the typed annotation; `null` on a free annotation. */
  readonly values: TypedValues | null;
  /** Pairs of the free annotation; always `[]` on a typed one. */
  readonly entries: readonly Entry[];
  /**
   * Id of the style of the annotation's own type that it uses (v30, `Project.styles`); only a typed annotation has
   * one. Absent when there is none: `null` is never written.
   */
  readonly style?: string;
  /**
   * The custom columns of the annotation's `customColumns` table fields (v32), by field key; a field without an entry
   * follows the style, else the declared columns. Absent when there is none: an empty object is never written.
   */
  readonly columns?: TableColumns;
}

/**
 * A type style (v30): a named set of values of one annotation type's own fields, kept in the project. The fields
 * the style marks as linked follow it; the copied ones are written once into an annotation that gets the style.
 * `values` holds only what the style sets: never a `ref`, and a table's rows carry `_id`.
 */
export interface Style {
  readonly id: string;
  /** Trimmed and non-empty; unique among the styles of one type, ignoring case. */
  readonly name: string;
  readonly type: AnnotationTypeRef;
  readonly values: TypedValues;
  /** The custom columns the style sets, by field key (v32); absent when there is none. */
  readonly columns?: TableColumns;
}

/**
 * A tag of the project (v32): `set` is the name of its set (the `set` of the `tagSet` fields that use it), `name` is
 * trimmed and unique in its set without case, `color` is `#RRGGBB`, `icon` an `icon` value. A set has no entity: it
 * exists while a field cites it or a tag holds it.
 */
export interface Tag {
  readonly id: string;
  readonly set: string;
  readonly name: string;
  readonly color: string;
  readonly icon?: string;
  readonly description?: string;
}

/** An icon pack, as written in the `mapping.json` (v30): the file is exactly `icons/<id>.json`. */
export interface IconPackRef {
  /** `^[a-z0-9][a-z0-9-]*$`, unique; the prefix of the pack's icons in an `icon` value (`<id>:<name>`). */
  readonly id: string;
  /** Unique among the packs, ignoring case. */
  readonly name: string;
  readonly file: string;
}

/**
 * An icon pack, in memory: the reference plus the content of `file` (a `mapping-icons` file), `null` when the file is
 * missing or invalid. `icons` does not go into the `mapping.json`.
 */
export interface ProjectIconPack extends IconPackRef {
  readonly icons: IconSet | null;
}

/** Applied specialization, as written in the `mapping.json`. */
export interface SpecializationRef {
  readonly id: string;
  readonly version: number;
  /** Copy of the specialization, relative to the root (`specs/sdui.json`). */
  readonly file: string;
}

/**
 * Applied specialization, in memory: the reference from the `mapping.json` plus the
 * content of `file`. `spec` does not go into the `mapping.json` (it lives in `specs/`);
 * `null` when the file is missing or invalid.
 */
export interface ProjectSpecialization extends SpecializationRef {
  readonly spec: Spec | null;
}

export interface ProjectInfo {
  /**
   * Identity of the project (v16): a UUID created on migration and on project creation, which
   * never changes. It keys what stays in the browser (the open perspective, the "Only me" perspectives).
   */
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Position of a root in a perspective (v16): the top-left corner, in canvas units. */
export interface PerspectiveItem {
  /** Id of a root: container with no parent, canvas marking with no parent, or floating. */
  readonly root: string;
  readonly x: number;
  readonly y: number;
}

/**
 * The layout of one arrow in one perspective (v28): its anchor sides, route and style, as a whole entry that replaces
 * the arrow's own (`arrows[]`) in that perspective. At most one per arrow. `points` live in the perspective's view:
 * container pixels when both ends are in the same container, canvas units of the view otherwise.
 */
export interface PerspectiveArrow {
  /** Id of an arrow of the project. */
  readonly arrow: string;
  readonly fromSide: ArrowSide | null;
  readonly toSide: ArrowSide | null;
  readonly points: readonly ArrowPoint[];
  readonly style: ArrowStyle;
}

/**
 * Perspective (v16): a cut of the project. Which roots appear (`items`) and where they sit on the
 * canvas (v29: it no longer hides layers). The content is the project's; only the roots' position
 * changes. The `mapping.json` stores only the "For everyone" ones; the "Only me" ones stay in the
 * browser, in the same format.
 */
export interface Perspective {
  readonly id: string;
  /** Unique among the perspectives, case-insensitive. */
  readonly name: string;
  /** One entry per root, no repeats. */
  readonly items: readonly PerspectiveItem[];
  /**
   * The arrows that have a layout of their own in this perspective (v28), one entry per arrow. Absent or empty: every
   * arrow follows the Main one. Written only when not empty.
   */
  readonly arrows?: readonly PerspectiveArrow[];
}

/** "Came from…" mark (v16): a root created outside the Main one that arrived in it. */
export interface Arrival {
  readonly root: string;
  /** Id of the source perspective (may no longer exist). */
  readonly from: string;
  /** Name of the source perspective, stored so the mark survives it. */
  readonly fromName: string;
}

/** Page of the project (v21): each canvas root lives on exactly one page. */
export interface Page {
  readonly id: string;
  /** Unique among the pages, ignoring case and the spaces at the ends. */
  readonly name: string;
}

export interface Project {
  readonly schemaVersion: typeof SCHEMA_VERSION;
  /**
   * Counter of the file's writes (v6). Whoever writes (app or MCP) checks that the
   * value on disk is still the one it loaded and writes `revision + 1`; this way it notices
   * a change made by another process. The model's operations do not change it.
   */
  readonly revision: number;
  readonly app: typeof APP_ID;
  readonly coordinateSystem: typeof COORDINATE_SYSTEM;
  readonly project: ProjectInfo;
  readonly specializations: readonly ProjectSpecialization[];
  /**
   * Repository of each platform (v7). It lives in the project, not in the specialization: the same
   * specialization serves different products. Platforms with the same id in different
   * specializations are the same one and use the same configuration.
   */
  readonly platformRepos: PlatformRepos;
  /**
   * Local clone of each document repository (v14), by `docRepos` id of the specialization.
   * Same rules as `platformRepos`: the same id in different specializations is the same entry.
   */
  readonly docRepos: DocRepos;
  /**
   * Drawing mode of the project (v18; a map axis → entry since v24, e.g. `{ theme: "dark", contrast:
   * "high" }`): chooses the entry of each axis of the specializations' `tokens`. An absent axis (or an
   * absent map) = the first entry of that axis. An axis or entry that none declares stays stored
   * (the problem report counts it). An empty map is not written.
   */
  readonly drawingMode?: DrawingModeMap;
  /** Reading direction of the project (v20): `ltr` or `rtl`; absent = `ltr`. */
  readonly direction?: ReadingDirection;
  /** Type styles (v30). Absent when there are none: an empty list is never written. */
  readonly styles?: readonly Style[];
  /** Icon packs of the project (v30). Absent when there are none: an empty list is never written. */
  readonly iconPacks?: readonly ProjectIconPack[];
  /** The tags of the project's tag sets (v32). Absent when there are none: an empty list is never written. */
  readonly tags?: readonly Tag[];
  /** Pages in display order (v21): at least one. */
  readonly pages: readonly Page[];
  readonly layers: readonly Layer[];
  readonly containers: readonly ProjectContainer[];
  readonly markings: readonly Marking[];
  /** Arrows (v13, ME4): markings that point. */
  readonly arrows: readonly Arrow[];
  /** "For everyone" perspectives (v16). The Main one is implicit and is not here. */
  readonly perspectives: readonly Perspective[];
  /** "Came from…" marks of the Main one (v16). */
  readonly arrivals: readonly Arrival[];
  readonly annotations: readonly Annotation[];
}

/** The `mapping.json` as written: the specializations without the content. */

export type ProjectFile = Omit<Project, 'specializations' | 'iconPacks'> & {
  readonly specializations: readonly SpecializationRef[];
  readonly iconPacks?: readonly IconPackRef[];
};
