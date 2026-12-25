import { HEX_COLOR_RE } from './hexColor';
import { z } from 'zod';
import { CONTAINER_CLASS_ID_RE } from './containerClasses';
import { PLATFORM_ID_RE } from './spec';
import {
  ANCHOR_ALIGNS,
  ANCHOR_SIDES,
  APP_ID,
  LEGACY_APP_ID,
  COORDINATE_SYSTEM,
  READING_DIRECTIONS,
  SCHEMA_VERSION,
  CHILD_ALIGN_VALUES,
  TABLE_COLUMN_TYPES,
  type JsonValue,
  type ProjectFile,
} from './types';

// Zod schema of mapping.json at the current version (`SCHEMA_VERSION`, in `types.ts`). It
// validates the shape; the invariants across collections (references, containment, overlap) live
// in `invariants.ts`. The values of typed annotations are free JSON here: the check against the
// type becomes an issue (`issues.ts`).

const id = z.string().min(1);
const hexColor = z.string().regex(HEX_COLOR_RE);
const finite = z.number().finite();
/** The background of a container without a file: `#RRGGBB` or `{ "$token": "<name>" }` (v24). */
export const containerBackgroundSchema = z.union([
  hexColor,
  z.object({ $token: z.string().regex(/^[a-z0-9][a-z0-9-]*$/) }).strict(),
]);
const readingDirection = z.enum(READING_DIRECTIONS);
const containerClassName = z.string().regex(CONTAINER_CLASS_ID_RE);

/** Pattern of a drawing mode axis or entry name (the same as the names in the specialization's `tokens`). */
export const DRAWING_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const drawingName = z.string().regex(DRAWING_NAME_PATTERN);
/** The drawing mode (v24): axis → entry. Whether an empty map is kept is up to each use (it reads as absent). */
export const drawingModeMapSchema = z.record(drawingName, drawingName);
export const anchorSchema = z.object({
  to: id,
  side: z.enum(ANCHOR_SIDES).optional(),
  align: z.enum(ANCHOR_ALIGNS).optional(),
  offset: z.object({ main: finite, cross: finite }).optional(),
});

/** ISO 8601 date as written by the app: UTC with `Z`; with a time zone, normalized to UTC. */
export function normalizeIsoDate(value: string): string {
  return value.endsWith('Z') ? value : new Date(value).toISOString();
}

/** ISO 8601 date, with `Z` or a time zone (written by an external tool); comes out in UTC `Z`. */
export const isoDateTime = z.iso.datetime({ offset: true }).transform(normalizeIsoDate);

/**
 * Authorship stamp (v31): who did it (`by`, trimmed and not empty, like a conversation's `resolved.by`) and when. `by` is
 * absent when nobody was identified; `at` is always there. An empty object, an empty name or email and a bad `at` are
 * invalid.
 */
export const authorStampSchema = z.object({
  by: z
    .object({
      name: z.string().trim().min(1, 'cannot be empty'),
      email: z.string().trim().min(1, 'cannot be empty'),
    })
    .optional(),
  at: isoDateTime,
});

/**
 * Integer rectangle. `x` and `y` accept negatives because the canvas marking (v13, null
 * `containerId`) lives in canvas units, where there is no edge. A container marking still stays
 * inside the image: the schema does not know which space the rectangle belongs to, so the
 * rejection lives in the `rect-out-of-image` invariant (which only applies with a non-null
 * `containerId`, and has a repair: the clipping).
 */
export const rectSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

export const placementSchema = z.object({
  x: finite,
  y: finite,
  scale: finite.positive(),
});

/** Identity in the origin system (v8): non-empty `system` and `id`, optional `url` (`null`). */
export const sourceSchema = z.object({
  system: z.string().min(1),
  id: z.string().min(1),
  url: z.string().nullable(),
});

/** The icon name of a layer (the icon name pattern of `mapping-icons`). */
const layerIconName = z.string().regex(/^[a-z0-9][a-z0-9-_]*$/, {
  error: 'must be an icon name (a-z, 0-9, - and _)',
});

/** The icon of a free layer (v33): `{ spec, name }` or `{ pack, name }`, never both. */
export const layerIconSchema = z.union([
  z.object({ spec: id, name: layerIconName }).strict(),
  z.object({ pack: id, name: layerIconName }).strict(),
]);

export const layerSchema = z
  .object({
    id,
    name: z.string().trim().min(1),
    color: hexColor,
    icon: layerIconSchema.nullish(),
    spec: z.object({ specId: id, layerId: id }).nullable(),
  })
  // v33: a `null` icon reads as absent (it is never written), and the key is not kept with `undefined`.
  .transform(({ icon, ...rest }) => (icon == null ? rest : { ...rest, icon }));

/** Page of the project (v21). Name uniqueness is an invariant (`page-duplicate-name`). */
export const pageSchema = z.object({ id, name: z.string().trim().min(1) });

export const containerSchema = z.object({
  id,
  name: z.string().nullable(),
  file: z.string().min(1).nullable(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  placement: placementSchema,
  /**
   * Canvas marking that contains the container (v13). A v13 `mapping.json` written before this
   * field (ME0 preview) does not have it and opens without migration, as `null`.
   */
  parentId: id.nullable().default(null),
  /**
   * Page of the container (v21). Absent or empty is the `page-required` invariant (and has a
   * repair), not a schema error: the file opens with the list of problems.
   */
  pageId: z.string().default(''),
  markingColor: hexColor.nullable(),
  locked: z.boolean(),
  source: sourceSchema.nullable(),
  background: containerBackgroundSchema.nullable(),
  /** Drawing mode the container pins (v18); absent or `null` = follows the project. */
  drawingMode: drawingModeMapSchema
    .nullable()
    .optional()
    .transform((mode) =>
      mode == null || Object.keys(mode).length === 0 ? undefined : mode,
    ),
  /** Reading direction the container pins (v20); absent or `null` = follows the project. */
  direction: readingDirection.nullable().optional(),
  /** Container density (v19); the 0.5 to 8 range is the `container-density` invariant. */
  density: z.number().nullable().optional(),
  /**
   * Chosen container classes (v23): set id → class id (`[a-z0-9-]+` both). An empty map and `null` are
   * read as absent and never written.
   */
  classes: z
    .record(containerClassName, containerClassName)
    .nullable()
    .optional()
    .transform((classes) =>
      classes == null || Object.keys(classes).length === 0 ? undefined : classes,
    ),
  /**
   * Variant group (v26): a string of any length (the app writes a `crypto.randomUUID()`); `null` and `""`
   * read as absent and are never written, so a file edited by hand still opens and keeps its links.
   */
  variantGroup: z
    .string()
    .nullable()
    .optional()
    .transform((group) => (group == null || group === '' ? undefined : group)),
  /** Mirror (v36): the id of the original container; `null` and `""` read as absent and are never written. */
  mirrorOf: z
    .string()
    .nullable()
    .optional()
    .transform((original) =>
      original == null || original === '' ? undefined : original,
    ),
});

export const markingSchema = z.object({
  id,
  /** `null` = canvas marking (v13): `rect` in canvas units. */
  containerId: id.nullable(),
  parentId: id.nullable(),
  /** Slot of the parent the marking sits in (v27); absent or `null` = none. */
  slot: id
    .nullable()
    .optional()
    .transform((slot) => slot ?? undefined),
  /**
   * Page of a canvas marking (v21); `null` on a container marking. Absent reads as `null`: a
   * canvas marking without a page is the `page-required` invariant.
   */
  pageId: id.nullable().default(null),
  name: z.string().nullable(),
  rect: rectSchema,
  needsReview: z.boolean(),
  locked: z.boolean(),
  /** Floating (v13). Absent in a v13 from before this field: `false`. */
  floating: z.boolean().default(false),
  /** Decorative (v25): never a parent. Absent: `false`. */
  decorative: z.boolean().default(false),
  /** The child's own layout (v34): absent = unset. */
  align: z.enum(CHILD_ALIGN_VALUES).optional(),
  justify: z.enum(CHILD_ALIGN_VALUES).optional(),
  weight: finite.positive().optional(),
  span: z.number().int().min(1).optional(),
  /** Whether a weighted child takes its whole share (v35): absent = `true`. */
  weightFill: z.boolean().optional(),
  source: sourceSchema.nullable(),
  /** Anchor (v20); absent or `null` = no anchor. */
  anchor: anchorSchema.nullable().optional(),
  /** Authorship (v31): absent = unknown; never `null`. */
  created: authorStampSchema.optional(),
  edited: authorStampSchema.optional(),
});

const pointSchema = z.object({ x: finite, y: finite });

/**
 * Arrow (v13, ME4). The optional ones may be missing from the file (hand-written or by a v13 from
 * before arrows) and come in with the default.
 */
export const arrowSchema = z.object({
  id,
  from: id,
  to: id,
  fromSide: z.enum(['top', 'right', 'bottom', 'left']).nullable().default(null),
  toSide: z.enum(['top', 'right', 'bottom', 'left']).nullable().default(null),
  points: z.array(pointSchema).default([]),
  style: z.enum(['straight', 'curve', 'elbow']).default('curve'),
  name: z.string().nullable().default(null),
  locked: z.boolean().default(false),
  /** Authorship (v31): absent = unknown; never `null`. */
  created: authorStampSchema.optional(),
  edited: authorStampSchema.optional(),
});

/** The layout of an arrow in a perspective (v28): all five fields are required (a whole entry). */
export const perspectiveArrowSchema = z.object({
  arrow: id,
  fromSide: z.enum(['top', 'right', 'bottom', 'left']).nullable(),
  toSide: z.enum(['top', 'right', 'bottom', 'left']).nullable(),
  points: z.array(pointSchema),
  style: z.enum(['straight', 'curve', 'elbow']),
});

/** Position of a root in a perspective (v16). */
export const perspectiveItemSchema = z.object({ root: id, x: finite, y: finite });

/** "For everyone" perspective (v16). Name uniqueness and root validity are invariants. */
export const perspectiveSchema = z
  .object({
    id,
    name: z.string(),
    items: z.array(perspectiveItemSchema),
    /** Layout of arrows of its own (v28); absent or empty reads as none. */
    arrows: z.array(perspectiveArrowSchema).optional(),
  })
  // An empty list reads as absent: the key is left out, not set to `undefined`.
  .transform(({ arrows, ...rest }) =>
    arrows && arrows.length > 0 ? { ...rest, arrows } : rest,
  );

/** "Came from…" mark (v16). */
export const arrivalSchema = z.object({ root: id, from: id, fromName: z.string() });

export const entrySchema = z.object({ id, key: z.string(), value: z.string() });

/** Any JSON value. The check against the type becomes an issue (`issues.ts`), not an error. */
export const jsonValue: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    finite,
    z.boolean(),
    z.null(),
    z.array(jsonValue),
    z.record(z.string(), jsonValue),
  ]),
);

/** The citation of an annotation type: the applied specialization and the type in it. */
const annotationTypeRefSchema = z.object({ specId: id, typeId: id });

/**
 * The custom columns of an annotation or a style (v32): a list per `customColumns` table field. The rules of the
 * list (id, trimmed unique names, at least one column, every `fixed` one) are invariants (`tableColumnInvariants.ts`);
 * an empty list reads as absent and an empty object as none, so neither is ever written back.
 */
export const tableColumnsSchema = z
  .record(
    z.string(),
    z.array(
      z.object({ id: z.string(), name: z.string(), type: z.enum(TABLE_COLUMN_TYPES) }),
    ),
  )
  .transform((columns) => {
    const kept = Object.entries(columns).filter(([, list]) => list.length > 0);
    return kept.length === 0 ? undefined : Object.fromEntries(kept);
  });

export const annotationSchema = z
  .object({
    id,
    markingId: id,
    layerId: id,
    name: z.string().nullable(),
    parentAnnotationId: id.nullable(),
    // Empty text passes here and is rejected by the `empty-role` invariant (with the message).
    parentRole: z.string().nullable(),
    type: annotationTypeRefSchema.nullable(),
    values: z.record(z.string(), jsonValue).nullable(),
    entries: z.array(entrySchema),
    /** The style the annotation uses (v30); absent when none. A stored `null` reads as absent. */
    style: id
      .nullable()
      .optional()
      .transform((style) => style ?? undefined),
    /** The custom columns of the annotation (v32); absent when there is none. */
    columns: tableColumnsSchema.optional(),
  })
  .superRefine((a, ctx) => {
    // Free: `type` and `values` null. Typed: both filled in and no entries.
    if ((a.type === null) !== (a.values === null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['values'],
        message: 'type and values must both be null or both filled in',
      });
    }
    if (a.type !== null && a.entries.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['entries'],
        message: 'a typed annotation has no entries',
      });
    }
  });

const specializationSchema = z.object({
  id,
  version: z.number().int().min(1),
  file: z.string().min(1),
});

/** A type style (v30): the check of `values` against the type's fields is `invariants.ts` and `styles.ts`. */
export const styleSchema = z.object({
  id,
  name: z.string(),
  type: annotationTypeRefSchema,
  values: z.record(z.string(), jsonValue),
  /** The custom columns the style sets (v32); absent when there is none. */
  columns: tableColumnsSchema.optional(),
});

/**
 * An icon pack as written (v30); the content of `file` lives in `icons/`. The id pattern, the file name and the
 * name are invariants (`styleInvariants.ts`), so a bad one is reported and repaired instead of refusing the file.
 */
export const iconPackSchema = z.object({
  id: z.string(),
  name: z.string(),
  file: z.string(),
});

/**
 * A tag of a tag set (v32). The rules (unique ids, trimmed names unique per set without case, the shape of the set,
 * `#RRGGBB`, an `icon` value) are invariants (`tags.ts`), so a bad one is reported (never repaired) instead of refusing
 * the file.
 */
export const tagSchema = z.object({
  id: z.string(),
  set: z.string(),
  name: z.string(),
  color: z.string(),
  icon: z.string().optional(),
  description: z.string().optional(),
});

/** A list that is not written when empty: an empty one reads as absent. */
const absentWhenEmpty = <T>(list: readonly T[] | undefined): readonly T[] | undefined =>
  list === undefined || list.length === 0 ? undefined : list;

/** Local override of a platform (v11); an unknown key is discarded on read. */
export const platformRepoSchema = z.object({
  localPath: z.string().nullable(),
});

/**
 * Local clone of a documents repository (v14): `localPath` non-empty text; an unknown key is
 * discarded on read.
 */
export const docRepoSchema = z.object({ localPath: z.string().min(1) });

/** `docRepos` as read: an entry without a valid `localPath` is dropped (the file keeps no empty entry). */
const docReposSchema = z
  .record(z.string().regex(PLATFORM_ID_RE), z.unknown())
  .transform((entries) =>
    Object.fromEntries(
      Object.entries(entries).flatMap(([key, value]) => {
        const parsed = docRepoSchema.safeParse(value);
        return parsed.success ? [[key, parsed.data]] : [];
      }),
    ),
  );

export const projectSchema: z.ZodType<ProjectFile> = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  revision: z.number().int().min(0),
  // Accepts the old value and normalizes it: the next write already comes out as `APP_ID`.
  app: z
    .union([z.literal(APP_ID), z.literal(LEGACY_APP_ID)])
    .transform((): typeof APP_ID => APP_ID),
  coordinateSystem: z.literal(COORDINATE_SYSTEM),
  project: z.object({
    /** Project identity (v16): UUID created on migration and on creation. */
    id,
    name: z.string(),
    createdAt: isoDateTime,
    updatedAt: isoDateTime,
  }),
  specializations: z.array(specializationSchema),
  platformRepos: z.record(z.string().regex(PLATFORM_ID_RE), platformRepoSchema),
  docRepos: docReposSchema,
  /** Project drawing mode (v18; map axis → entry since v24); absent or empty = the first entry of each axis. */
  drawingMode: drawingModeMapSchema
    .optional()
    .transform((mode) =>
      mode === undefined || Object.keys(mode).length === 0 ? undefined : mode,
    ),
  /** Project reading direction (v20); absent = `ltr`. */
  direction: readingDirection.optional(),
  /** Type styles (v30); absent or empty reads as no styles. */
  styles: z.array(styleSchema).optional().transform(absentWhenEmpty),
  /** Icon packs (v30); absent or empty reads as no packs. */
  iconPacks: z.array(iconPackSchema).optional().transform(absentWhenEmpty),
  /** Tags of the tag sets (v32); absent or empty reads as no tags. */
  tags: z.array(tagSchema).optional().transform(absentWhenEmpty),
  /** Pages in display order (v21); absent or empty is the `pages-empty` invariant, repaired by "Repair and open". */
  pages: z.array(pageSchema).default([]),
  layers: z.array(layerSchema),
  containers: z.array(containerSchema),
  markings: z.array(markingSchema),
  /** Absent in a v13 from before arrows (ME0 to ME3 previews): `[]`. */
  arrows: z.array(arrowSchema).default([]),
  /** Absent: `[]` (a hand-written file does not need to declare them). */
  perspectives: z.array(perspectiveSchema).default([]),
  arrivals: z.array(arrivalSchema).default([]),
  annotations: z.array(annotationSchema),
});
