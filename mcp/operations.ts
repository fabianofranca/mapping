import { z } from 'zod';
import {
  ANCHOR_ALIGNS,
  ANCHOR_SIDES,
  CHILD_ALIGN_VALUES,
  READING_DIRECTIONS,
} from '../src/model';
import { layerIconSchema } from '../src/model/schema';
import { MAX_BASE64_TEXT } from './image/formats';

// Operations of `plan_changes` (stage 3a.5). Each one becomes one or more pure operations of
// `src/model/`, applied in order (mcp/batch.ts). The names follow the model's vocabulary.

const ALIAS = /^\$[A-Za-z0-9_-]+$/;

/** The ids given in this module load: a second schema with the same id would silently replace the first. */
const usedIds = new Set<string>();

/**
 * Gives a schema an id in zod's global registry, keeping its description (stage #4074, decision 26):
 * the SDK's `toJSONSchema` then writes it once per tool, in `definitions`, and every use is a `$ref`.
 * An id is used once per module load (the registry is global, so a module loaded twice in one process,
 * as a test may do, registers the same ids again and only replaces the entries).
 */
const shared = <T extends z.ZodType>(schema: T, id: string): T => {
  if (usedIds.has(id)) throw new Error(`Schema id used twice: ${id}`);
  usedIds.add(id);
  return schema.meta({ ...z.globalRegistry.get(schema), id });
};

const alias = shared(
  z
    .string()
    .regex(ALIAS, 'alias: "$" followed by letters, numbers, "_" or "-"')
    .optional()
    .describe(
      'Temporary alias (e.g. "$door") to cite the created item in the following operations of this batch.',
    ),
  'Alias',
);

const item = (what: string) =>
  z
    .string()
    .describe(
      `${what}: reference (\`mapping://project/m/3f2a9c1e\`, \`m/3f2a9c1e\`), full id or alias \`$name\` created earlier in the batch.`,
    );

/** `item('Container')`, one definition: the container of every container operation. */
const containerItem = shared(item('Container'), 'ContainerRef');
/** `item('Marking')`, one definition. */
const markingItem = shared(item('Marking'), 'MarkingRef');

const perspective = shared(
  z
    .string()
    .describe(
      'Perspective ("For everyone" ones, see `perspectives` in get_project): id, name (case-insensitive) or alias `$name` of an `add_perspective` earlier in the batch.',
    ),
  'PerspectiveRef',
);

const tagRef = z.string().describe('Tag: id, `set/name` or `$alias`.');

const styleRef = z
  .string()
  .describe(
    'Style (see `styles` in get_project): its id, or the alias `$name` of a `create_style` earlier in the batch.',
  );

/** `style` of the typed annotation of `create_marking` and `create_annotation`. */
const annotationStyle = styleRef.describe(
  'Type style the new annotation uses: its id or the alias `$name` of a `create_style` earlier in the batch. It applies after the annotation has its values: a linked field the style sets starts empty and follows the style (so it wins over the same field in `values`), a copied field the style sets is written unless `values` gives it. A style of another type fails with `style-type-mismatch`, an unknown one with `unknown-style`.',
);

const LAYER_ICON_DESCRIPTION =
  "Icon of the free layer, which gives its marks on the canvas a marker (a white pill with this icon in the layer color): `{ spec, name }` (an icon of an applied or loaded specialization's icon set) or `{ pack, name }` (an icon of a project icon pack, see `iconPacks` in get_project). A source that is not applied or loaded, or a name it does not have, fails with `unknown-icon`.";

const layer = z
  .string()
  .describe('Layer: id, name, `specId/layerId` (specialization layer) or alias `$name`.');

const page = z
  .string()
  .describe('Page: id, name (case-insensitive) or alias `$name` of an `add_page`.');

/** `page` of the operations that create a root (container, canvas marking, floating one). */
const rootPage = shared(
  page
    .optional()
    .describe(
      'Page of the new root (id, name or alias `$name` of an `add_page` earlier in the batch). Required when the project has more than one page, unless another argument already says it (`container`, `near`, `beside`, `inside`); with a single page it is that one. See `pages` in get_project.',
    ),
  'RootPage',
);

const int = z.number().int();
const childAlign = z.enum(CHILD_ALIGN_VALUES);
const childWeight = z.number().finite().positive();
const childSpan = z.number().int().min(1);

const OWN_ALIGN =
  "The marking's own alignment in its parent's slot (`start`, `center`, `end` or `stretch`): the cross axis in a `row`/`column` (Compose `Modifier.align`, CSS `align-self`), the height in a `none` and the lines' axis in a `grid` cell. Stored on the marking and read only on a materialized child of a laid-out slot; elsewhere kept and ignored.";
const OWN_JUSTIFY =
  "The marking's own justification (`start`, `center`, `end` or `stretch`): the width in a `none` (with `align`, Compose's Box `Alignment`) and the tracks' axis in a `grid` cell (CSS `justify-self`).";
const OWN_WEIGHT =
  "The marking's share of the free space on the main axis of a `row`/`column`: a number greater than 0 (Compose `Modifier.weight`).";
const OWN_WEIGHT_FILL =
  'Whether a weighted child takes its whole share of the free space (`true`, the default) or only what it needs and shrinks when the space runs out (`false`; Compose `Modifier.weight(w, fill = false)`). Qualifies `weight`: without a weight it does nothing; kept and ignored where the layout does not read it.';
const OWN_SPAN =
  'How many tracks the marking covers in a `grid`: an integer of at least 1 (`GridItemSpan`, CSS `grid-column: span n`).';
const CLEARS = ' `null` clears it.';

/** The child's own layout keys of `create_marking` (stage #5491, decisions 18 and 19). */
const ownLayoutOnCreate = {
  align: childAlign.optional().describe(OWN_ALIGN),
  justify: childAlign.optional().describe(OWN_JUSTIFY),
  weight: childWeight.optional().describe(OWN_WEIGHT),
  weightFill: z.boolean().optional().describe(OWN_WEIGHT_FILL),
  span: childSpan.optional().describe(OWN_SPAN),
};

/** The same keys on `update_marking`, where `null` clears one. */
const ownLayoutOnUpdate = {
  align: childAlign
    .nullable()
    .optional()
    .describe(OWN_ALIGN + CLEARS),
  justify: childAlign
    .nullable()
    .optional()
    .describe(OWN_JUSTIFY + CLEARS),
  weight: childWeight
    .nullable()
    .optional()
    .describe(OWN_WEIGHT + CLEARS),
  weightFill: z
    .boolean()
    .nullable()
    .optional()
    .describe(OWN_WEIGHT_FILL + CLEARS),
  span: childSpan
    .nullable()
    .optional()
    .describe(OWN_SPAN + CLEARS),
};
const rect = shared(
  z
    .object({ x: int, y: int, width: int, height: int })
    .describe(
      'Rectangle in whole pixels of the container (with a file: of the original image, with the EXIF orientation).',
    ),
  'Rect',
);

const name = z.string().nullable().describe('Name; empty or `null` removes the name.');

const externalSource = shared(
  z
    .object({
      system: z.string().describe('Source system (free text, e.g. "design-tool").'),
      id: z.string().describe('Id of the element in the source system.'),
      url: z
        .string()
        .nullable()
        .optional()
        .describe('Link to the element at the source (optional).'),
    })
    .nullable()
    .describe(
      'External identity of the element, so re-exports recognize the same item (see find_by_source). `null` clears it.',
    ),
  'ExternalSource',
);

const imageSource = {
  file: shared(
    z
      .string()
      .optional()
      .describe(
        'Image file (PNG, JPEG or WebP) inside the roots: relative to the project folder or to a root, or absolute.',
      ),
    'ImageFile',
  ),
  base64: shared(
    z
      .string()
      .max(MAX_BASE64_TEXT)
      .optional()
      .describe(
        'Image content in base64 (accepts the `data:image/…;base64,` prefix), up to 16 MB of image; for larger ones, use `file`.',
      ),
    'ImageBase64',
  ),
  fileName: shared(
    z
      .string()
      .optional()
      .describe(
        'File name in `images/` (the extension becomes .webp if the image is optimized). Default: the name of `file` or `img-YYYYMMDD-HHMMSS`.',
      ),
    'ImageFileName',
  ),
};

const entries = shared(
  z
    .array(
      z.object({
        key: z.string(),
        value: z.string(),
        id: z
          .string()
          .optional()
          .describe('Id of an existing pair (keeps the identity).'),
      }),
    )
    .describe(
      'Key-value pairs of the free-form annotation (they replace all of them). A pair with the same key as an existing one keeps the id, so references to it stay valid.',
    ),
  'AnnotationEntries',
);

const values = shared(
  z
    .record(z.string(), z.json())
    .describe(
      "Values of the typed annotation's fields, by `key` (see get_specialization). `null` clears. " +
        '`table` field: the list of rows, which replaces the table (`{"_id": "…"}` keeps an existing row; `"_as": "$row"` gives the row an alias). ' +
        '`ref` field: `{"annotation": <annotation>, "entry": <key or id of the pair>}` (pair of a free-form annotation), ' +
        '`{"annotation": <annotation>, "key": <table field>, "row": <id, alias or index of the row>}` or `{"annotation": <annotation>, "key": <field>}` or just `{"annotation": <annotation>}` (the whole annotation; the field needs `accepts.annotations`). ' +
        '`object` field: a nested object that MERGES BY KEY at every level (a key left out keeps its value; `null` clears that subfield; on creation the rest take their defaults), e.g. `{"variant": {"url": "…"}}`; a `ref` to a subfield is `{"annotation": <annotation>, "key": "form.fieldName"}`. ' +
        'A key that is not a field of the type (or of the object) fails with `unknown-field`, at its dotted path.',
    ),
  'AnnotationValues',
);

/**
 * `columns` of an annotation or a style (stage #5100, decision 24): by `customColumns` table field, the whole list of
 * columns or `null` (drop the annotation's own list: it follows its style, else the declared columns again).
 */
const columnsArg = shared(
  z.record(
    z.string(),
    z
      .array(
        z.object({
          id: z.string().optional(),
          name: z.string(),
          type: z.enum(['string', 'number', 'boolean']),
        }),
      )
      .nullable(),
  ),
  'ColumnsArg',
);

const owner = shared(
  item(
    'Owner annotation (same marking; another layer, or the same one for a typed annotation whose type accepts it)',
  )
    .nullable()
    .optional()
    .describe(
      'Owner annotation (link, e.g. the onClick of a Button): reference, id or alias; `null` removes the link.',
    ),
  'OwnerRef',
);

const arrowStyle = z.enum(['straight', 'curve', 'elbow']);

// The arrow's route (`points`) is never written by the server: the field exists only so the operation
// can refuse it with a clear error (without it, zod would silently discard it).
const noPoints = z
  .unknown()
  .optional()
  .describe(
    'Do not use: the route belongs to the person (refused with `invalid-arguments`).',
  );

/**
 * The anchor of a marking (schema v20): `to` is the target marking (reference, id or alias); an absent
 * `side`, `align` or `offset` takes the component's defaults (`anchor` at its root; without them, `top`,
 * `center` and 0).
 */
const anchorShape = shared(
  z
    .object({
      to: item('Anchor target marking (in the same space)'),
      side: z
        .enum(ANCHOR_SIDES)
        .optional()
        .describe(
          "Side of the target where the marking sits: `top`, `bottom`, `start` or `end` (the last two follow the reading direction: in `rtl`, `start` is the right side). Absent: the component's `anchor.side`, otherwise `top`.",
        ),
      align: z
        .enum(ANCHOR_ALIGNS)
        .optional()
        .describe(
          "Alignment along that side: `start`, `center` or `end` (the marking's edge along the side), or `corner-start` / `corner-end` (the marking's CENTER on the anchor's corner, kept there when the marking grows: a Badge on a bare icon; `top` + `corner-end` is the top-end corner, the right one in `ltr` and the left one in `rtl`; `offset.main` then moves outward from the corner). Absent: the component's `anchor.align`, otherwise `center`.",
        ),
      offset: z
        .object({ main: z.number().finite(), cross: z.number().finite() })
        .optional()
        .describe(
          "Offset in container pixels (on the canvas, canvas units): `main` is the distance from the target's edge (negative overlaps) and `cross` moves along the side. Absent: the component's `anchor.offset` (in units × `density`), otherwise 0.",
        ),
    })
    .describe(
      "Anchor: the marking sits against another one in the same space (`to`). It only links the two (the component's drawing reads the target's side and position through `$anchor.*`); `snap_to_anchor` actually snaps it. Moving the target takes the anchored marking along; resizing the target does not.",
    ),
  'Anchor',
);

/** The drawing mode argument: a map axis → entry, a string (the entry of every declared axis that has it) or `null`. */
const drawingModeValue = z.union([z.string(), z.record(z.string(), z.string())]);

/** `#RRGGBB` or `{ "$token": "<name>" }` (stage #1900, NV4): the background of a container without a file. */
const backgroundValue = z.union([z.string(), z.object({ $token: z.string() }).strict()]);

const drawingModeField = shared(
  drawingModeValue
    .nullable()
    .optional()
    .describe(
      'Drawing mode of the container: a map axis → entry (`{ "theme": "dark", "contrast": "high" }`, names `[a-z0-9][a-z0-9-]*`; it replaces the whole map, the axes it leaves out follow the project\'s), or a string (`dark`: that entry on every declared axis of the applied specializations that has it; `invalid-arguments` with the declared axes in `drawingAxes` when none has it), or `null` (goes back to following the project\'s). It picks the values of the specializations\' `tokens`; `get_project` lists the declared axes (`drawingAxes`). Absent does not change.',
    ),
  'DrawingModeField',
);

/** `ltr`/`rtl`, `null` (removes) or absent (does not change): the field shared by the container and the project. */
const readingDirectionField = z.enum(READING_DIRECTIONS).nullable().optional();

const directionField = shared(
  readingDirectionField.describe(
    "`direction`: reading direction that pins the container (`ltr`, `rtl`; `null` follows the project; absent does not change). In `rtl`, the component's rows, grids and `start`/`end` positions are mirrored.",
  ),
  'DirectionField',
);

const densityField = shared(
  z
    .number()
    .nullable()
    .optional()
    .describe(
      "Density: how many image pixels one component unit is worth (dp, pt, px at 1x), from 0.5 to 8; 3 for a 1080 px capture of a 360 dp phone (image width ÷ width of the finished size). The component's `size` and `minSize` are in units and the `rect` in pixels (`rect` = units × `density`). `null` goes back to 1 (in `update_container`); absent does not change.",
    ),
  'DensityField',
);

const classesField = shared(
  z
    .record(z.string(), z.string().nullable())
    .nullable()
    .optional()
    .describe(
      'Container classes the container is in: a map `set id → class id` of the CHOSEN sets (`containerClasses` without `by` in `get_specialization`), e.g. `{ "platform": "android" }`. In `update_container` a set not named stays as it is, `null` for a set removes it and `classes: null` removes them all; absent does not change. A set that is computed (`by`), one no applied specialization declares or a class the set does not declare is `invalid-arguments` (`chosenSets` lists the sets and their classes). A computed set follows the container\'s size ÷ `density` by itself (see `effectiveClasses` in `get_container`).',
    ),
  'ClassesField',
);

const variantOfText =
  'Links the container as a variant of another one (the same screen in another size or state): a container reference, id or alias `$name`. The link is symmetric, with no main container; two groups merge. The same container, or one already in its group, is `invalid-arguments` (`variantError` says which); an unknown one is `not-found`. It says nothing about the page or the class.';

/** Fields of `update_container` (and of the old `update_image`). */
const updateContainerFields = {
  // Declared so that it is refused instead of silently dropped.
  mirrorOf: shared(
    z
      .string()
      .optional()
      .describe('Not accepted here (`invalid-arguments`): only `add_container` sets it.'),
    'UpdateContainerMirrorOf',
  ),
  variantOf: shared(
    containerItem
      .nullable()
      .optional()
      .describe(`${variantOfText} \`null\` leaves the group; absent does not change.`),
    'UpdateContainerVariantOf',
  ),
  name: name.optional(),
  source: externalSource.optional(),
  x: z.number().optional().describe('Position on the canvas (canvas units).'),
  y: z.number().optional(),
  scale: z
    .number()
    .optional()
    .describe('Canvas units per container pixel (displayed size).'),
  markingColor: shared(
    z
      .string()
      .nullable()
      .optional()
      .describe('Border color of the markings (#RRGGBB) or `null` (theme color).'),
    'UpdateContainerMarkingColor',
  ),
  locked: z.boolean().optional().describe('Lock or unlock the container.'),
  drawingMode: drawingModeField,
  direction: directionField,
  density: densityField,
  classes: classesField,
  markingsLocked: z
    .boolean()
    .optional()
    .describe("Lock (or unlock) all the container's markings."),
  background: shared(
    backgroundValue
      .optional()
      .describe(
        'Only on a container without a file (plain background): new background, a color `#RRGGBB` or `{ "$token": "<name>" }` (a color token of the applied specializations, name `[a-z0-9][a-z0-9-]*`; resolved in the container\'s drawing mode; a token no applied specialization declares as a color is `invalid-arguments`, with the declared ones in `colorTokens`). On a container with a file it fails with `container-has-file`.',
      ),
    'UpdateContainerBackground',
  ),
  width: shared(
    int
      .min(1)
      .max(20000)
      .optional()
      .describe(
        'Only on a container without a file (plain background): new width in pixels (the markings must stay inside). On a container with a file it fails with `container-has-file`.',
      ),
    'UpdateContainerWidth',
  ),
  height: shared(
    int
      .min(1)
      .max(20000)
      .optional()
      .describe(
        'Only on a container without a file (plain background): new height in pixels (the markings must stay inside). On a container with a file it fails with `container-has-file`.',
      ),
    'UpdateContainerHeight',
  ),
};

/** Fields of `replace_container` (and of the old `replace_image`): the new image file. */
const replaceContainerFields = {
  ...imageSource,
  source: shared(
    externalSource
      .optional()
      .describe('New source of the container; if omitted, the current source is kept.'),
    'ReplaceContainerSource',
  ),
  confirmAspectChange: z
    .boolean()
    .optional()
    .describe(
      'Required if the aspect ratio changes: the markings are rescaled and marked "needs review".',
    ),
};

/** The one line of a legacy operation (stage #4074, decision 27): where to go instead. */
const legacyOp = (current: string): string =>
  `Old, accepted with a \`deprecated-op\` warning: use \`${current}\` (see the guide).`;

/** Fields shared by `add_container` and the old `add_image` and `add_blank_image`. */
const addContainerName = shared(
  z
    .string()
    .optional()
    .describe(
      'Name of the container (default: the file name, or no name on a background-only container; the app shows "Container").',
    ),
  'AddContainerName',
);
const addContainerWidth = shared(
  int
    .min(1)
    .max(20000)
    .describe(
      'Background-only container: width in pixels (1 to 20000; e.g. 390 on a phone). With `file`/`base64` the width comes from the file and `width` does not apply.',
    ),
  'AddContainerWidth',
);
const addContainerHeight = shared(
  int
    .min(1)
    .max(20000)
    .describe(
      'Background-only container: height in pixels (1 to 20000; e.g. 844 on a phone). With `file`/`base64` the height comes from the file and `height` does not apply.',
    ),
  'AddContainerHeight',
);
const containerCenter = shared(
  z
    .object({ x: z.number(), y: z.number() })
    .optional()
    .describe(
      'Canvas point near which the container is placed (default: to the right of the other containers).',
    ),
  'ContainerCenter',
);

export const operationSchema = z.discriminatedUnion('op', [
  // Project
  z.object({
    op: z.literal('update_project'),
    drawingMode: drawingModeValue
      .nullable()
      .optional()
      .describe(
        'Drawing mode of the project: a map axis → entry (`{ "theme": "dark", "contrast": "high" }`, names `[a-z0-9][a-z0-9-]*`; it replaces the whole map, an axis it leaves out uses the first entry of the axis), or a string (`dark`: that entry on every declared axis of the applied specializations that has it; `invalid-arguments` with the declared axes in `drawingAxes` when none has it), or `null` (removes it: the first entry of each axis). It picks the values of the specializations\' `tokens` (it is not the app\'s light/dark theme); `get_project` lists the declared axes (`drawingAxes`). Absent does not change.',
      ),
    direction: readingDirectionField.describe(
      "Reading direction of the project (`ltr`, `rtl`): in `rtl`, the components' rows, grids, `start`/`end` positions and `mirror` icons are mirrored, in the containers that do not pin their own. `null` removes it (goes back to `ltr`); absent does not change.",
    ),
  }),
  // Repositories per platform
  z.object({
    op: z.literal('set_platform_repo'),
    platform: z
      .string()
      .describe(
        'Id of a platform declared by the applied specializations (see `platforms` in get_project).',
      ),
    localPath: z
      .string()
      .nullable()
      .optional()
      .describe(
        "Root of the local clone of the platform's repository, relative to the project folder (e.g. `../../..`). `null` or empty removes the setting. The repository address comes from the specialization (`platforms[].repo`), not from the project: `urlTemplate` here fails with `unknown-field`.",
      ),
    urlTemplate: z.unknown().optional().describe('No longer exists: see `localPath`.'),
  }),
  z.object({
    op: z.literal('remove_platform_repo'),
    platform: z.string().describe('Platform whose repository setting is removed.'),
  }),
  // Document repositories (local clone, modeled on the platform ones)
  z.object({
    op: z.literal('set_doc_repo'),
    repo: z
      .string()
      .describe(
        'Id of a document repository (`docRepos`) declared by the applied specializations (see `docRepos` in get_project).',
      ),
    localPath: z
      .string()
      .nullable()
      .optional()
      .describe(
        "Root of the local clone of the document repository, relative to the project folder (e.g. `../../design-docs`). get_component reads the type's `.md` through it. `null` or empty removes the setting. The repository address comes from the specialization (`docRepos[].url`), not from the project.",
      ),
  }),
  z.object({
    op: z.literal('remove_doc_repo'),
    repo: z.string().describe('Document repository whose local clone is removed.'),
  }),
  // Layers
  z.object({
    op: z.literal('create_layer'),
    as: alias,
    name: z
      .string()
      .describe(
        'Name of the free layer. A free layer lives only while it has annotations: create its first annotation (`create_annotation` with `layer` set to this one, by alias) in the same batch, or the layer is not created (warning `layer-without-annotation`). It goes to the end of the order.',
      ),
    color: z
      .string()
      .optional()
      .describe('#RRGGBB; default: the next free color of the palette.'),
    icon: layerIconSchema.optional().describe(LAYER_ICON_DESCRIPTION),
  }),
  z.object({
    op: z.literal('update_layer'),
    layer,
    name: z.string().optional().describe('Only free-form layers can be renamed.'),
    color: z.string().optional().describe('#RRGGBB'),
    icon: layerIconSchema
      .nullable()
      .optional()
      .describe(
        `${LAYER_ICON_DESCRIPTION} \`null\` removes it (and the marker). A specialization layer takes none here (\`spec-layer\`): its icon comes from the library.`,
      ),
  }),
  z.object({
    op: z.literal('move_layer'),
    layer,
    index: int
      .min(0)
      .describe(
        'Accepted and does nothing, with a warning: the layer order follows the creation order and cannot be changed.',
      ),
  }),
  z.object({
    op: z.literal('delete_layer'),
    layer: layer.describe(
      'Free-form layer to delete (with its annotations and the ones linked to them, and so the layer itself).',
    ),
  }),
  // Pages
  z.object({
    op: z.literal('add_page'),
    as: alias.describe(
      'Temporary alias (e.g. "$settings") to name the page in the `page`/`move_to` of the following operations (the name also works).',
    ),
    name: z
      .string()
      .describe('Name of the page (not empty; unique in the project, case-insensitive).'),
  }),
  z.object({
    op: z.literal('update_page'),
    page,
    name: z
      .string()
      .optional()
      .describe('New name (not empty; unique, case-insensitive).'),
    position: int
      .min(0)
      .optional()
      .describe('New position in the order of the pages (0 = the first tab).'),
  }),
  z.object({
    op: z.literal('delete_page'),
    page: page.describe('Page to delete (id, name or alias).'),
    move_to: page
      .optional()
      .describe(
        'Page that receives the roots of the deleted one (as `move_to_page` does). Do not combine with `discard`.',
      ),
    discard: z
      .boolean()
      .optional()
      .describe(
        '`true` deletes the content of the page together with it (containers, markings, arrows and annotations). Do not combine with `move_to`. A page with content and neither fails with `page-not-empty` (its `contents` give the counts); an empty page needs neither.',
      ),
  }),
  z.object({
    op: z.literal('move_to_page'),
    roots: z
      .array(item('Root (container, canvas marking or floating marking)'))
      .min(1)
      .describe(
        'Roots to take to the page, each with everything that belongs to it (its markings, and the arrows among them). They keep their relative positions and enter at the right of what the page already holds. A marking inside a container is not a root (`not-root`).',
      ),
    page: page.describe('Destination page (id, name or alias).'),
  }),
  // Icon packs (stage #4147)
  z.object({
    op: z.literal('create_icon_pack'),
    id: z
      .string()
      .describe(
        'Id of the pack, `[a-z0-9][a-z0-9-]*` (invalid: `invalid-icon-pack`); the file is `icons/<id>.json`. A pack has no alias: later operations of the batch cite it by this id. An id the project already has is `duplicate-icon-pack`.',
      ),
    name: z
      .string()
      .describe(
        'Name of the pack (not empty; unique among the packs, case-insensitive: `duplicate-icon-pack`). Icons are cited as `<id>:<icon name>`.',
      ),
    svg: z
      .string()
      .optional()
      .describe(
        'A `.svg` file or a folder of `.svg` files (not recursive, up to 500), inside the roots or a scratch folder, converted like `import_icons` (name from the file name; a file with a conversion problem is a warning and the others still count). Give `svg`, `file` or both (the `svg` icons win on a name clash).',
      ),
    file: z
      .string()
      .optional()
      .describe(
        'A ready `mapping-icons` `.json` file, inside the roots or a scratch folder (relative to the project folder or to a root, or absolute). Give `file`, `svg` or both. A pack needs at least one icon, or it is `invalid-icon-pack`.',
      ),
    colors: z
      .enum(['auto', 'keep'])
      .optional()
      .describe('Colors of the `svg` files, as in `import_icons` (default `auto`).'),
    mirror: z
      .boolean()
      .optional()
      .describe(
        'Mark the `svg` icons to flip horizontally in `rtl`, as in `import_icons`.',
      ),
    ignoreFilters: z
      .boolean()
      .optional()
      .describe(
        'Drop the `filter` of the `svg` files with a warning, as in `import_icons`.',
      ),
  }),
  z.object({
    op: z.literal('update_icon_pack'),
    pack: z
      .string()
      .describe(
        'Icon pack (see `iconPacks` in get_project): its id, or its name (case-insensitive). A pack created earlier in the batch is cited by its id. Unknown: `unknown-icon-pack`.',
      ),
    name: z
      .string()
      .optional()
      .describe('New name (not empty; unique among the packs: `duplicate-icon-pack`).'),
    svg: z
      .string()
      .optional()
      .describe(
        'A `.svg` file or folder (like `create_icon_pack`): its icons are added to the pack, and one with the name of an icon the pack has replaces it.',
      ),
    colors: z
      .enum(['auto', 'keep'])
      .optional()
      .describe('Colors of the `svg` files, as in `import_icons` (default `auto`).'),
    mirror: z
      .boolean()
      .optional()
      .describe(
        'Mark the `svg` icons to flip horizontally in `rtl`, as in `import_icons`.',
      ),
    ignoreFilters: z
      .boolean()
      .optional()
      .describe(
        'Drop the `filter` of the `svg` files with a warning, as in `import_icons`.',
      ),
    remove: z
      .array(z.string())
      .optional()
      .describe(
        'Names of icons to take out of the pack (a name it does not have is `unknown-pack-icon`). A pack keeps at least one icon (`invalid-icon-pack`): delete the pack instead. Give at least one of `name`, `svg`, `remove` (`nothing-to-change`).',
      ),
  }),
  z.object({
    op: z.literal('delete_icon_pack'),
    pack: z
      .string()
      .describe(
        'Icon pack to delete: its id, or its name (case-insensitive). Its file leaves with it when the proposal is applied.',
      ),
  }),
  // Perspectives ("For everyone")
  z.object({
    op: z.literal('add_perspective'),
    as: alias.describe(
      'Temporary alias (e.g. "$mobile") to name the perspective in the `perspective` of the following operations (the name also works).',
    ),
    name: z
      .string()
      .describe(
        'Name of the perspective (not empty; unique among the "For everyone" ones, case-insensitive; an "Only me" perspective of the user may take it later: applying then reports `perspective-duplicate-name` in the review).',
      ),
    start: z
      .string()
      .optional()
      .describe(
        'Where it starts from: `"empty"` (the default: no roots), `"main"` (every root of the project at its Full position, like the app\'s **Start from** Full) or another perspective (id, name or alias: a copy of its roots and positions). The words `empty` and `main` always mean those starts.',
      ),
  }),
  z.object({
    op: z.literal('rename_perspective'),
    perspective,
    name: z
      .string()
      .describe('New name (not empty; unique among the perspectives, case-insensitive).'),
  }),
  z.object({
    op: z.literal('delete_perspective'),
    perspective: perspective.describe(
      'Perspective to delete (its roots stay in the project; nothing else is deleted).',
    ),
  }),
  z.object({
    op: z.literal('send_to_perspective'),
    perspective,
    roots: z
      .array(item('Root (container, canvas marking or floating marking)'))
      .min(1)
      .describe(
        'Roots to send, from Full: each one not yet in the perspective enters near its reference root, at the nearest free spot or in the arrival area; one already there stays where it is. A marking inside a container is not a root (`not-root`). A root the batch creates enters no perspective unless it is sent here.',
      ),
  }),
  z.object({
    op: z.literal('remove_from_perspective'),
    perspective,
    roots: z
      .array(item('Root'))
      .min(1)
      .describe(
        'Roots to take out of the perspective (they stay in the project and in Full). A root the perspective does not have fails with `root-not-in-perspective`.',
      ),
  }),
  z.object({
    op: z.literal('move_in_perspective'),
    perspective,
    root: item(
      'Root (container, canvas marking or floating marking) that the perspective has',
    ),
    x: z
      .number()
      .finite()
      .describe(
        'New left edge on the canvas of the perspective (canvas units; whole numbers for a marking root, `rect-not-integer` otherwise).',
      ),
    y: z
      .number()
      .finite()
      .describe('New top edge on the canvas of the perspective (same rule as `x`).'),
  }),
  // Type styles
  z.object({
    op: z.literal('create_style'),
    as: alias.describe(
      'Temporary alias (e.g. "$warm") to name the style in the `style` of the following operations of this batch (no new reference letter: after the proposal is applied, the style is known by its id and name, see `styles` in get_project).',
    ),
    type: z
      .string()
      .describe(
        'Annotation type the style belongs to: `specId/typeId`, `typeId` or the type name (an applied specialization must declare it, `unknown-type` otherwise).',
      ),
    name: z
      .string()
      .describe(
        'Name of the style (not empty; unique among the styles of the same type, case-insensitive: `duplicate-style-name` otherwise).',
      ),
    values: values
      .optional()
      .describe(
        "What the style sets, by field `key` of the type (only the type's own fields; a `ref` field fails with `style-ref-field`, a key that is not a field with `unknown-field`, a value the field refuses with `invalid-value`). An empty value is not kept. Absent: the style sets nothing yet. A linked field (`enum`, `number`, `color`, `icon`, or `appearance: true`) of an annotation that uses the style follows it until the annotation stores a value of its own.",
      ),
    columns: columnsArg.optional(),
  }),
  z.object({
    op: z.literal('update_style'),
    style: styleRef,
    name: z
      .string()
      .optional()
      .describe(
        'New name (not empty; unique among the styles of the type, case-insensitive: `duplicate-style-name` otherwise).',
      ),
    values: values
      .optional()
      .describe(
        'A patch of what the style sets: a key given replaces or sets that field, a key with the value `null` is removed from the style, the keys left out stay as they are. The users follow at once (a linked field the annotation never chose follows the new value).',
      ),
    columns: columnsArg.optional(),
  }),
  z.object({
    op: z.literal('delete_style'),
    style: styleRef.describe(
      'Style to delete. The annotations that use it are detached first: each one keeps its look (the linked values of the style are written into its empty fields).',
    ),
  }),
  // Tags
  z.object({
    op: z.literal('create_tag'),
    as: alias,
    set: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]*$/, 'set: lowercase letters, numbers and "-"'),
    name: z.string(),
    color: z.string().optional(),
    icon: z.string().optional(),
    description: z.string().optional(),
  }),
  z.object({
    op: z.literal('update_tag'),
    tag: tagRef,
    name: z.string().optional().describe('An existing name merges.'),
    color: z.string().optional(),
    icon: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
  }),
  z.object({ op: z.literal('delete_tag'), tag: tagRef }),
  // Specializations
  z.object({
    op: z.literal('apply_specialization'),
    file: z
      .string()
      .describe('Specialization file (JSON) inside the roots; the copy goes to specs/.'),
  }),
  z.object({
    op: z.literal('update_specialization'),
    file: z
      .string()
      .optional()
      .describe(
        'New (greater) version of an already applied specialization. Exactly one of `file` and `builtin`.',
      ),
    builtin: z
      .string()
      .optional()
      .describe(
        'Id of a library built into the server (today `notes`; `notas`, its former id, is accepted): updates to its built-in version, as a package folder would. Exactly one of `file` and `builtin`.',
      ),
  }),
  z.object({
    op: z.literal('remove_specialization'),
    specId: z.string(),
    mode: z
      .enum(['delete', 'convert'])
      .describe(
        '`delete` deletes its layers and annotations; `convert` turns them into free-form ones.',
      ),
  }),
  // Containers
  z.object({
    op: z.literal('add_container'),
    as: alias,
    ...imageSource,
    drawingMode: drawingModeField,
    direction: directionField,
    density: densityField,
    classes: classesField,
    variantOf: containerItem.optional().describe(variantOfText),
    mirrorOf: containerItem
      .optional()
      .describe(
        'Makes the new container a MIRROR of this one (reference, id or alias `$name`; a mirror resolves to its original): a second view with its own markings, taking the image, size and settings from the original. Takes `name`, `source`, `page`, `beside` or `center` (default: right of the original); any other content or setting is `invalid-arguments`. Deleting the original deletes its mirrors.',
      ),
    name: addContainerName,
    width: addContainerWidth.optional(),
    height: addContainerHeight.optional(),
    background: shared(
      backgroundValue
        .optional()
        .describe(
          'Background-only container: color `#RRGGBB` or `{ "$token": "<name>" }` (a color token of the applied specializations, resolved in the container\'s drawing mode; undeclared: `invalid-arguments` with `colorTokens`; a specialization preset\'s `containers[].background` is passed as written). With `file`/`base64` the container has the image as its content and `background` does not apply.',
        ),
      'AddContainerBackground',
    ),
    source: externalSource.optional(),
    center: containerCenter,
    beside: item('Reference container')
      .optional()
      .describe(
        'Reference container (reference, id or alias `$name`): the new one is created to its right, with the top aligned and the SAME scale (use it for content outside the image, next to the screen). Occupied spot: goes to the nearest free space. Do not combine with `center`. Its page is the page of the reference container.',
      ),
    page: rootPage,
  }),
  z
    .object({
      op: z.literal('add_image'),
      as: alias,
      ...imageSource,
      name: addContainerName,
      source: externalSource.optional(),
      center: containerCenter,
      page: rootPage,
    })
    .describe(legacyOp('add_container')),
  z
    .object({
      op: z.literal('add_blank_image'),
      as: alias,
      name: addContainerName,
      width: addContainerWidth,
      height: addContainerHeight,
      background: z.string().describe('Background color `#RRGGBB`.'),
      source: externalSource.optional(),
      center: containerCenter,
      page: rootPage,
    })
    .describe(legacyOp('add_container')),
  z.object({
    op: z.literal('update_container'),
    container: containerItem,
    ...updateContainerFields,
  }),
  z
    .object({
      op: z.literal('update_image'),
      image: containerItem,
      ...updateContainerFields,
    })
    .describe(legacyOp('update_container')),
  z.object({
    op: z.literal('replace_container'),
    container: containerItem,
    ...replaceContainerFields,
  }),
  z
    .object({
      op: z.literal('replace_image'),
      image: containerItem,
      ...replaceContainerFields,
    })
    .describe(legacyOp('replace_container')),
  z.object({
    op: z.literal('arrange_containers'),
    containers: z
      .array(containerItem)
      .min(1)
      .describe(
        'The containers of ONE page, each once, in the order they take the cells (row by row). Nothing else moves.',
      ),
    columns: z.number().int().min(1).describe('Cells per row.'),
    gap: z
      .number()
      .min(0)
      .optional()
      .describe('Space between cells, canvas units (default 200).'),
    origin: z
      .object({ x: z.number(), y: z.number() })
      .optional()
      .describe("Top-left of the grid (default: the first container's top-left)."),
    page: page
      .optional()
      .describe("The page the containers are on (default: the first one's)."),
  }),
  z.object({ op: z.literal('delete_container'), container: containerItem }),
  z
    .object({ op: z.literal('delete_image'), image: containerItem })
    .describe(legacyOp('delete_container')),
  // Markings
  z.object({
    op: z.literal('create_marking'),
    as: alias,
    annotationAs: alias.describe(
      'Temporary alias (e.g. "$button") to cite the annotation created by `annotation` in the following operations.',
    ),
    container: containerItem
      .optional()
      .describe(
        'Container where the marking is created. Omitted (and without the old `image`): canvas marking, with `rect` in canvas units.',
      ),
    image: containerItem
      .optional()
      .describe('Old: use `container`. Accepted with a warning.'),
    near: item('Container or marking')
      .optional()
      .describe(
        'Only for a floating annotation type: the marking is created in a free spot on the margin of this container or marking, stacked from top to bottom (reference, id or alias). It positions it, and the `rect`, if given, supplies only the size (x and y are ignored). For a non-floating type or marking, it is ignored with a warning.',
      ),
    inside: item('Parent marking')
      .optional()
      .describe(
        "Stores this marking as the parent of the new one (reference, id or alias): a component marking with a slot (the child goes after the last child; `slot` picks the slot) or an observation marking (the child is born at the component's size, centered, unless `rect` gives it). Requires `annotation` of a type with a component (`invalid-parent` if the target can neither receive it nor be a parent, or if `container` is another one). With a component target `rect` is ignored (`ignored-argument` warning); a full slot keeps the child attached, with the same warning. Does not apply with `near`. Without `inside`, the parent is the one the geometry gives at creation and is stored from then on.",
      ),
    slot: z
      .string()
      .optional()
      .describe(
        "Only with `inside`: the `id` of the target's slot the child goes to (see `slots` in `get_marking` and `get_component`). Without it, the child goes to the first slot that takes its type and is not full. `invalid-arguments` without `inside`, with an observation target (it has no slots) or with a slot the target does not have (the target's slots come in `detail`); a type the slot does not accept is created, with `slot-not-accepted` in the step's issues.",
      ),
    page: rootPage.describe(
      'Only for a canvas marking (without `container` or `inside`): its page (id, name or alias `$name`). Required when the project has more than one page, unless `near` or an `anchor` already says it (the page of the target). With `container` it fails with `invalid-arguments`: a marking in a container has no page of its own.',
    ),
    rect: rect
      .optional()
      .describe(
        "Rectangle in container pixels (without `container`: canvas units, possibly negative). Required, unless `annotation` is of a type with a component: then, if omitted, the marking is created at the component's initial size (in the center of the container; inside the slot with `inside`). On a plain marking the minimum of each side is 8 px (below it, `rect-too-small`). On a marking that draws a component (a materialized one) `rect` gives only the **position** (`x` and `y`): its size is always the one its materialization gives, `width` and `height` are ignored with an `ignored-argument` warning that names the field to edit when the axis is resizable (`sizeFields` in `get_marking`), and inside a slot the whole `rect` is ignored (the slot's layout decides). Never compute a materialized marking's size.",
      ),
    name: name.optional(),
    source: externalSource.optional(),
    ...ownLayoutOnCreate,
    decorative: z
      .boolean()
      .optional()
      .describe(
        "Decorative marking (a frame, bracket or divider of a documentation page): a child like any marking that is never a parent, so what it covers stays outside it (its parent is the smallest non-decorative marking that contains it). Created decorative, it is put first among its siblings (drawn below them). Absent: the `annotation` type's `decorative` (`false` without a type or when the type does not declare it); `false` makes an instance of a decorative type an ordinary marking. `true` on a floating annotation type fails with `decorative-floating`.",
      ),
    anchor: anchorShape
      .optional()
      .describe(
        "Anchor (see `anchor` in `update_marking`). With `annotation` of a type with a component and without `rect`, the marking is created at the measured size already snapped to the anchor (the side, alignment and offset that `anchor` does not specify come from the `anchor` at the component's root); with `rect`, the `rect` rules and the anchor is only stored. Does not apply with `near` or `inside`.",
      ),
    parent: item('Parent marking')
      .nullable()
      .optional()
      .describe(
        'Old: accepted with a warning and ignored. To store a parent at creation use `inside` (and `slot`); to change it afterwards, `update_marking` with `parent`.',
      ),
    annotation: z
      .object({
        type: z
          .string()
          .describe(
            'Type of the typed annotation: `specId/typeId`, `typeId` or the type name.',
          ),
        layer: layer
          .optional()
          .describe(
            "Layer (must be the type's; default: the type's layer in the specialization).",
          ),
        name: name.optional(),
        values: values.optional(),
        columns: columnsArg.optional(),
        style: annotationStyle.optional(),
      })
      .optional()
      .describe(
        "Creates, together with the marking, a typed annotation (an instance of the type). When the type has a component, only the required fields without a `default` that `values` does not give start with the component's `preview`; the others keep the `default` or stay empty (the app's palette, unlike this, uses the whole `preview`), and `values` overrides only the fields given, also after `apply_specialization` or `update_specialization` in the same batch (the batch already sees the components of the new version). If the type declares a component and the batch cannot find it, the step warns (`ignored-argument`) that the annotation was created without the preview and without the minimum size.",
      ),
  }),
  z.object({
    op: z.literal('import_measured'),
    container: containerItem.describe(
      "Container where the markings are created (reference, id or alias `$name`). The tree's rectangles are in its pixels, after `scale` and `offset`.",
    ),
    system: z
      .string()
      .describe(
        'The `system` of a `kind: "measured"` origin declared by an applied specialization (`origins`): the `sources` of the types with that `system` say how to match each node and each field.',
      ),
    tree: z
      .record(z.string(), z.unknown())
      .optional()
      .describe(
        'The measured tree inline: `{ type, id?, classes?, rect: { x, y, width, height }, props?, children? }` (root node). Use `tree` OR `file`, never both.',
      ),
    file: z
      .string()
      .optional()
      .describe(
        'A `.json` with the measured tree inside the roots (relative to the project folder or to a root, or absolute). Use `file` OR `tree`.',
      ),
    offset: z
      .object({ x: z.number(), y: z.number() })
      .optional()
      .describe('Offset in container px, added after the scale (default 0, 0).'),
    scale: z
      .number()
      .positive()
      .optional()
      .describe('Multiplier of the measured rectangles (default 1; 2 for a 2× capture).'),
  }),
  z
    .object({
      op: z.literal('create_tree'),
      container: containerItem
        .optional()
        .describe(
          "A new tree in this container: the root is created starting at `at` (the container's corner by default). Exactly one of `container` and `inside`.",
        ),
      inside: item('Marking')
        .optional()
        .describe(
          "The marking that receives the tree, with the rules of `create_marking`'s `inside`: a component with a slot takes the root after its last child (the root node's `slot` picks the slot); an observation marking stores itself as the parent. Exactly one of `container` and `inside`.",
        ),
      at: z
        .object({ x: z.number(), y: z.number() })
        .optional()
        .describe(
          "Top-left corner of the root, in container pixels. With `container` it defaults to `{ x: 0, y: 0 }`; with `inside` an observation marking it is optional (without it the root is born centered in the target); with `inside` a component with a slot it is ignored, with an `ignored-argument` warning (the slot's layout decides).",
        ),
      tree: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          "The root node, inline: `{ type, values?, name?, slot?, align?, justify?, weight?, weightFill?, span?, as?, annotationAs?, children? }`, with no geometry (see mapping-docs://TREE-FORMAT.md). A node is an instance of a type with a component: its size comes from the type and its position from the parent's slot. Every problem comes at once, by node (`errors[].node`), and a tree with a problem creates nothing. Use `tree` OR `file`, never both.",
        ),
      file: z
        .string()
        .optional()
        .describe(
          'A `.json` whose content is the root node, inside the roots or the scratch folder (relative to the project folder or to a root, or absolute). Use `file` OR `tree`.',
        ),
    })
    .strict()
    .describe(
      'A whole screen (or a part of one) in one operation: a tree of instances with their values and children, created as the list of `create_marking` operations with `inside` would create it, with one layout for the whole tree. The aliases of the nodes (`as`, `annotationAs`) are usable by the following operations. At most 1,000 nodes and 32 levels per tree; 5,000 nodes per batch in `plan_changes` and the renders, 1,000 in `propose_changes` and `revise_proposal`.',
    ),
  z
    .object({
      op: z.literal('update_tree'),
      marking: markingItem,
      tree: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('Edited root node, with `ref` per updated node. `tree` OR `file`.'),
      file: z
        .string()
        .optional()
        .describe('A `.json` with the root node. `file` OR `tree`.'),
    })
    .strict()
    .describe(
      'Applies an edited tree to the subtree it was read from (`ref` updates an instance, no `ref` creates one, an uncited member is removed). See mapping-docs://TREE-FORMAT.md.',
    ),
  z.object({
    op: z.literal('import_format'),
    format: z
      .string()
      .describe(
        'The file format to read, `<specId>/<formatId>` of an applied specialization (see `fileFormats` in get_project).',
      ),
    text: z
      .string()
      .optional()
      .describe(
        'The content of the file, inline. Use `text` OR `file`, never both. In the proposal the inline text is stored as `(omitted: N characters)`.',
      ),
    file: z
      .string()
      .optional()
      .describe(
        "A file inside the roots (relative to the project folder or to a root, or absolute) with the format's extension; any other extension or a path outside the roots is `invalid-path`, before it is read. Use `file` OR `text`.",
      ),
    container: containerItem
      .optional()
      .describe(
        'Container the file is about (reference, id, name or alias `$name`): required by a format with scope `container`, ignored with a warning by one with scope `project`.',
      ),
    marking: z
      .string()
      .optional()
      .describe('Marking a `marking` format is read into (reference, `$alias` or name).'),
    page: page
      .optional()
      .describe(
        'Page of the containers the plugin creates (id or name; the page may come from an `add_page` earlier in the batch). Required when the project has more than one page and the plugin names none (`page-required`); a page the plugin names itself wins.',
      ),
  }),
  z.object({
    op: z.literal('wrap_items'),
    as: alias,
    items: z
      .array(item('Marking or container'))
      .min(1)
      .describe(
        "Markings and containers to wrap (reference, id or alias; the same as the app's Wrap). Decorative markings go in like any marking (they become children of the new one). Notes (floating) and arrows are ignored with a warning; if nothing goes in, the operation fails with `invalid-parent`.",
      ),
    name: name
      .optional()
      .describe(
        'Name of the new marking (as in `create_marking`); without a name, it is created without one.',
      ),
    source: externalSource.optional(),
  }),
  z.object({
    op: z.literal('move_marking'),
    marking: markingItem,
    index: int
      .min(0)
      .describe(
        "New position among its siblings (same container and same parent): 0 = the first, drawn at the bottom; a later sibling is drawn above the earlier ones **and everything inside them** (each root's tree is drawn whole, in this order), so the last one is on top. The siblings are the ones in the batch state at that point, after the previous operations (an earlier `update_marking` can remove or add siblings); if the marking is already at that position, nothing changes and the summary says so.",
      ),
  }),
  z.object({
    op: z.literal('fit_marking'),
    marking: item('Marking').describe(
      "**Fit to materialization**: lays out the tree of a materialized marking (a component marking) and writes the result: every axis takes the size its materialization gives (fixed axes at `size`, `hug` by the content, `fill` by the parent or the room, a `$field` axis by its field; children of a `row`, `column`, `grid` or aligned `none` slot at the slot's positions); the tree root's top-left corner stays. An axis that reads an empty number field first writes the current size into that field. Layout is continuous, so this is only for a marking whose stored rectangle differs from it (`size-differs` in `issues`); a lock does not stop it. The summary gives the rectangle before and after. Fails with `not-fittable` (an observation marking) and `not-found`.",
    ),
  }),
  z.object({
    op: z.literal('arrange_marking'),
    marking: item('Marking').describe(
      "Accepted and does nothing, with a warning (`deprecations`): the layout is continuous, so Arrange is no longer needed. Every operation of a batch leaves the materialized trees it touched at their materialization (the slot's `justify`, `align`, `wrap`, grid, `reverse`, the root `weight`, `hug` and `fill`), and the app has no Arrange either. To fix a marking of an old project whose rectangle differs (`size-differs` in `issues`), use `fit_marking`. A marking anchored (see `update_marking`) is snapped again by the layout when its size changes.",
    ),
  }),
  z.object({
    op: z.literal('snap_to_anchor'),
    marking: item('Marking').describe(
      "A marking with `anchor` (see `update_marking`). It is snapped to the anchor: the rectangle comes from the `side`, the `align` and the `offset` (the rest comes from the `anchor` at the component's root; its `offset` is in units × `density`), with the size the marking already has (use `fit_marking` first). Clamped inside the container, with a warning when needed. Call it after changing the size or anchoring: nothing snaps by itself (only moving the anchor takes the anchored markings along). Its children and the markings anchored to it move by the same offset. The summary gives the rectangle before and after. Fails with `not-anchored` and `locked`.",
    ),
  }),
  z.object({
    op: z.literal('update_marking'),
    marking: markingItem,
    name: name.optional(),
    source: externalSource.optional(),
    anchor: anchorShape
      .nullable()
      .optional()
      .describe(
        'Stores the anchor (without moving the marking: use `snap_to_anchor` to snap it), or `null` to remove it. Absent does not change. Errors: `anchor-missing` (the target does not exist), `anchor-self`, `anchor-other-space` (the target must be in the same container, or both on the canvas) and `anchor-cycle`. With a `rect`/`container` in the same step, the anchor applies after it. Deleting the target removes the anchor from the anchored markings.',
      ),
    rect: rect
      .optional()
      .describe(
        "New rectangle (the minimum of each side is 8 px on a plain marking, whose children do not move and must stay inside). On a marking that draws a component (a materialized one) it gives only the **position**: `width` and `height` are ignored with an `ignored-argument` warning that names the field to edit (resize by editing the field with `update_annotation`; `sizeFields` in `get_marking` says which axes read one), and a child of a slot with a layout ignores the whole `rect`. Without `container`, it applies in the marking's current space; with `container`, in the pixels of the new container (on the canvas, in canvas units).",
      ),
    container: item('New container')
      .nullable()
      .optional()
      .describe(
        "Changes the marking's space: the new container, or `null` for the canvas. Requires `rect` in its pixels (on the canvas, in canvas units). The parent and the space of the others come from the geometry (a canvas rectangle that fits entirely inside a container becomes that container's). A floating marking only lives on the canvas. Locked geometry fails with `locked`.",
      ),
    floating: z
      .boolean()
      .optional()
      .describe(
        '`true` makes the marking floating (a comment over the canvas): it leaves the container and moves to the canvas, with the `rect` converted. `false` stops it being floating (the container that fully contains it receives it). Requires unlocked geometry.',
      ),
    ...ownLayoutOnUpdate,
    decorative: z
      .boolean()
      .optional()
      .describe(
        '`true` makes the marking decorative: a child like any marking that is never a parent, so its children go to the next parent (the smallest non-decorative marking that contains them). `false` makes it an ordinary marking again (it takes what it fully contains). It does not reorder the marking (use `move_marking`). Requires unlocked geometry (`locked`); a floating marking cannot be decorative (`decorative-floating`), nor a decorative one floating.',
      ),
    move: z
      .object({ dx: int, dy: int })
      .optional()
      .describe('Moves the marking with its children (in container pixels).'),
    parent: item('Parent marking')
      .nullable()
      .optional()
      .describe(
        "Sets the stored parent of a **materialized** marking (an instance of a type with a component; see `nature` in `get_marking`): a component marking with a slot (use `slot`) or an observation marking. It goes after the last child of the slot and, if the parent is in another container or page, takes its children there with sizes kept in component units (`rect` is its place in the parent's pixels; without it, the same place converted). `null` makes it loose: it keeps its place, no parent. Never aim a rectangle to change a parent. Errors: `parent-by-geometry` (an observation marking), `slot-missing`, `invalid-parent` (itself, a descendant, a floating or decorative marking) and `locked`. Does not apply with `container`.",
      ),
    slot: z
      .string()
      .optional()
      .describe(
        "Only with `parent`: the `id` of the parent's slot that holds the marking (see `slots` in `get_marking` and `get_component`). Required when the parent has several slots; an observation parent has none (`slot-missing`). `invalid-arguments` without `parent`.",
      ),
    locked: z.boolean().optional(),
    confirmReview: z
      .boolean()
      .optional()
      .describe('`true` confirms the position of a marking that "needs review".'),
  }),
  z.object({ op: z.literal('delete_marking'), marking: item('Marking') }),
  // Arrows (ME4): a marking that points; the route (`points`) always belongs to the person.
  z.object({
    op: z.literal('create_arrow'),
    as: alias,
    from: item('Source marking'),
    to: item('Destination marking'),
    style: arrowStyle
      .optional()
      .describe('Stroke: `straight`, `curve` (default) or `elbow`.'),
    name: name.optional(),
    points: noPoints,
  }),
  z.object({
    op: z.literal('update_arrow'),
    arrow: item('Arrow'),
    name: name.optional(),
    style: arrowStyle.optional(),
    locked: z.boolean().optional(),
    points: noPoints,
  }),
  z.object({ op: z.literal('delete_arrow'), arrow: item('Arrow') }),
  // Annotations
  z.object({
    op: z.literal('create_annotation'),
    as: alias,
    marking: markingItem,
    type: z
      .string()
      .optional()
      .describe(
        "Type of the typed annotation: `specId/typeId`, `typeId` or the type name. Omitted: free-form annotation (key-value pairs). On a marking that already exists, the fields start with only the type's `default`s (without the component's `preview`, which is sample text); `values` overrides the ones given.",
      ),
    layer: layer
      .optional()
      .describe(
        "Layer. Required for a free-form annotation; for a typed one, default: the type's layer.",
      ),
    name: name.optional(),
    entries: entries.optional(),
    values: values.optional(),
    columns: columnsArg.optional(),
    style: annotationStyle.optional(),
    owner,
    role: z
      .string()
      .nullable()
      .optional()
      .describe(
        'Role (id of a `childRoles` of the owner\'s type) in which the annotation links to the `owner`. Requires `owner` (`role-without-owner`) and a role that the owner offers (`unknown-role`). Without `role` on an owner that has roles, the batch is valid and the plan returns `missing-role` in `issues`. Changing the `owner` (or `owner: null`) clears the role that the new owner does not offer, and the plan warns with `role-cleared` in `warnings` and `; role "…" cleared` in the summary. See `childRoles` in get_specialization.',
      ),
    inherit: z
      .boolean()
      .optional()
      .describe(
        'Old, ignored (annotation inheritance left the format in v13): accepted with a warning for one version.',
      ),
  }),
  z.object({
    op: z.literal('update_annotation'),
    annotation: item('Annotation'),
    name: name.optional(),
    entries: entries.optional(),
    values: values
      .optional()
      .describe('Only the fields given change (see `values` in create_annotation).'),
    columns: columnsArg.optional(),
    style: styleRef
      .nullable()
      .optional()
      .describe(
        "Type style: its id or the alias `$name` of a `create_style` earlier in the batch applies it (the linked fields it sets are cleared so the annotation follows it, a copied field it sets is written where the annotation has none; one that already used another style leaves it first); `null` detaches (the style's linked values are written into the annotation's empty fields, so its look does not change); absent leaves the style as it is. With `values` in the same step the values apply first and the style change after, so a linked field the new style sets ends up following the style. A style of another type fails with `style-type-mismatch`, an unknown one with `unknown-style`, an untyped annotation with `not-typed`.",
      ),
    owner,
    role: z
      .string()
      .nullable()
      .optional()
      .describe(
        'Changes the role in the owner (`null` clears). It is checked against the owner already with the new `owner`, if it comes in the same step. Without `role` in the step, an `owner` change that clears the role warns with `role-cleared` in `warnings`. See `role` in create_annotation.',
      ),
    inherit: z.boolean().optional().describe('Old, ignored (see create_annotation).'),
  }),
  z.object({
    op: z.literal('delete_annotation'),
    annotation: item('Annotation').describe(
      'Annotation to delete (with the ones linked to it).',
    ),
  }),
]);

// The id (stage #4074, decision 26): the input schema of each tool carries the operation once, in
// `definitions`, and `$ref`s to it. Registered on this very schema, once per module load.
usedIds.add('Operation');
z.globalRegistry.add(operationSchema, { id: 'Operation' });

export type Operation = z.infer<typeof operationSchema>;
export type OperationName = Operation['op'];

/**
 * The op names, derived from `operationSchema` (stage #4002, B1, decision 13): a new operation enters the
 * list, the tools' lean `operations` item and `get_operations` by itself.
 */
export const OPERATION_NAMES = operationSchema.options.map(
  (option) => option.shape.op.value,
) as [OperationName, ...OperationName[]];

/**
 * The `operations` item the tools list: the op name from the enum, any other key allowed. The server validates
 * the whole operation with `operationSchema` (`resolveOperations`, the same path as an `operationsFile`), and
 * `get_operations` gives each operation's shape on demand.
 */
export const leanOperationSchema = shared(
  z
    .looseObject({
      op: z.enum(OPERATION_NAMES).describe('The operation name.'),
    })
    .describe(
      'One operation: `op` is its name and the other keys are its arguments. Read the shape of the ones you use with `get_operations({ ops: [...] })` (without `ops` it lists every operation with one line); the server validates each one and answers `invalid-arguments` with what is wrong.',
    ),
  'OperationRef',
);
