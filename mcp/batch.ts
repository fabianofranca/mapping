import {
  BatchRuleError,
  applyFormatResult,
  type FormatApplyError,
  type FormatResult,
  applyContainerSettings,
  resolveBeside,
  KIND_WITH_ARTICLE,
  containerPageArg,
  guardMinSize,
  markingRootPageId,
  resolveContainerOrMarking,
  resolveItem,
  resolveLayer,
  resolveNearTarget,
  resolvePage,
  resolveType,
  rootPageId,
  type RefContext,
  ModelError,
  addBatchBackgroundContainer,
  addBatchTypedAnnotation,
  setBatchColumns,
  annotationLabelOf,
  refuseArrowAsMarking,
  batchRefValue,
  createBatchAnnotation,
  createBatchArrow,
  refuseArrowPoints,
  setBatchValues,
  updateBatchAnnotation,
  type AnnotationResolver,
  type RowAliasTarget,
  type RowAliases,
  createBatchMarking,
  laidOutRect,
  slotChildWarnings,
  type SlotChildFit,
  externalSourceLabel as sourceLabel,
  quotedLabel as quoted,
  toExternalSource as toSource,
  updateBatchMarking,
  componentTypeName,
  type MarkingContext,
  type CreatedTreeNode,
  type TreeContext,
  type RemovedTreeMember,
  type TreeOutcome,
  type TreeProblem,
  type TreeUpdateOutcome,
  type UpdatedTreeNode,
  createBatchTreeSteps,
  updateBatchTreeSteps,
  hasComponentSlot,
  NOTICE_KINDS,
  createPage,
  deletePage,
  movePage,
  moveRootsToPage,
  pageContent,
  renamePage,
  type Page,
  changeNotices,
  type Change,
  perspectiveChanges,
  type SpecNotice,
  addContainer,
  addLayer,
  arrowDeletionImpact,
  removeArrow,
  setArrowLocked,
  setArrowName,
  setArrowStyle,
  type FloatingNearTarget,
  annotationDeletionImpact,
  annotationShortLabel,
  applySpecialization,
  checkSpecApply,
  shortCodeAfterAppend,
  annotationInstanceLabel,
  effectiveDensity,
  componentMinSize,
  EMPTY_CATALOG,
  fitToMaterialization,
  layoutAfterOperationSteps,
  layoutAllAfterOperationSteps,
  snapToAnchor,
  markingAnchorDefaults,
  componentTypes,
  loadSpecComponents,
  type ComponentCatalog,
  type ComponentType,
  type PeopleLookup,
  type TextMeasurer,
  reorderMarking,
  isBackgroundContainer,
  setBackgroundContainer,
  siblingPosition,
  extensionForMime,
  fieldOf,
  getSpecialization,
  packageDirOf,
  containerDeletionImpact,
  dropEmptiedLayers,
  layerDeletionImpact,
  markingDeletionImpact,
  nextLayerColor,
  pastedFileName,
  natureOf,
  projectIndex,
  projectIssues,
  projectLayerFor,
  removeAnnotation,
  arrangeContainers,
  removeContainer,
  removeLayer,
  removeMarking,
  removeDocRepo,
  removePlatformRepo,
  removeSpecialization,
  renameContainer,
  renameLayer,
  renameMarking,
  replaceContainer,
  roleNameOf,
  setDocRepo,
  setImageLocked,
  setContainerDensity,
  setContainerDirection,
  drawingModeText,
  setContainerDrawingMode,
  setContainerMarkingColor,
  setProjectDirection,
  setProjectDrawingMode,
  setImageMarkingsLocked,
  setContainerPlacement,
  snapPlacement,
  setImageSource,
  setLayerColor,
  setLayerIcon,
  setMarkingSource,
  setPlatformRepo,
  specializationRemovalImpact,
  updateSpecialization,
  uniqueImageFile,
  validateProject,
  type AnnotationIssue,
  type AnnotationTypeRef,
  type ItemKind,
  type JsonValue,
  type Layer,
  type Marking,
  type Project,
  type Rect,
  type Size,
  type Spec,
  type SpecField,
  type SpecAnnotationType,
  type SpecUpdateImpact,
  canWrapItems,
  wrapItems,
  type ItemRef,
} from '../src/model';
import type { FileFormatScope } from '../src/model';
import type { LibraryIssue } from '../src/model/library';
import { checkpoint, isCancelled } from './cancel';
import { applyClassChoices } from './containerClassOps';
import { applyVariantLink, applyVariantUnlink } from './containerVariantOps';
import { addMirror, refuseMirrorChange, refuseMirrorContent } from './containerMirrorOps';
import { backgroundText, checkBackgroundInput } from './backgroundInput';
import { drawingModeMap } from './drawingModeInput';
import { ToolError, type ToolErrorCode } from './errors';
import { checkLayerIcon, iconText } from './layerIconOps';
import {
  checkUpdate,
  packageFileEntries,
  parsePackage,
  requireValid,
  updateSummary,
  validatePackage,
} from './libraryUpdate';
import {
  builtinRenameFrom,
  builtinSpecInput,
  checkBuiltinArgument,
  type ReadPackage,
  type SpecInput,
} from './library';
import { MAX_BASE64_LENGTH, MIME, detectFormat } from './image/formats';
import {
  builtinFontBook,
  measurerFor,
  takeMissingGlyphs,
  type FontBook,
  type MissingGlyph,
} from './image/textMeasurer';
import {
  buildPreviewFonts,
  carriedPackageDirs,
  declaresFonts,
  inCarriedPackage,
  type FontReader,
} from './previewFonts';
import { prepareImage } from './imagePrepare';
import {
  isBlindOperation,
  isPlainCreation,
  placeOfWarning,
  type LayoutPlace,
  type TouchedMarking,
} from './batchLayoutFlush';
import { Refs } from './items';
import { containersNamed, findMarking } from './markingList';
import { describeModelError, modelErrorMessage } from './modelErrors';
import type { IconSet } from '../src/model/components/icons';
import { iconValueHint, iconValueMessage } from '../src/model/iconValueHint';
import { measuredTree, planMeasured } from './importMeasured';
import {
  MAX_BATCH_TREE_NODES,
  TreeFailure,
  checkBatchBudget,
  countTreeNodes,
  declaredAliases,
  ignoredAtNote,
  levelsOf,
  requireTreePlace,
  type CreateTreeOp,
  type UpdateTreeOp,
} from './treeOps';
import { applyIconPackOp, type IconPackInput } from './iconPackOps';
import { applyTagOp, type TagContext } from './tagOps';
import { applyPerspectiveOp, type PerspectiveContext } from './perspectiveOps';
import { resolvePerspective } from './perspectives';
import {
  applyStyleOp,
  resolveStyle,
  withAnnotationStyle,
  type StyleContext,
} from './styleOps';
import { importText, pluginOperations } from './formatImport';
import {
  findFileFormat,
  formatProjection,
  parseFormat,
  type FormatTarget,
  type FoundFormat,
  type PluginReader,
} from './formatTools';
import { containerClassIssueView } from './views';
import type { Operation } from './operations';
import { MAX_FONT_BYTES, type LoadedProject } from './projects';

// The `plan_changes` batch: applies the operations in order on a copy of the project, always through
// the pure functions of `src/model/` (which enforce invariants, locks, specializations and links).
// Nothing is written here: the result (project and new files) goes to `apply_changes`.

/** Reading of files cited by the agent (images and specializations), inside the roots. */
export interface BatchIo {
  readSource(
    path: string,
  ): Promise<{ readonly bytes: Uint8Array; readonly name: string }>;
  /**
   * Reads what a specialization operation points to: the file of a v1 to v3 specialization,
   * or the folder of a v4 package (also from the specialization file inside it).
   */
  readSpecInput(path: string): Promise<SpecInput>;
  /**
   * Reads a text file of the project by its path in the project (`specs/<id>/plugins/a.js`): the
   * plugin of a format of an applied specialization. Absent = no plugin can be read (`import_format`
   * fails with `plugin-failed`); the files a batch itself brings are looked up first.
   */
  readProjectText?(path: string): Promise<string | null>;
  /**
   * Reads a font file of a library by its path in the project (`specs/<id>/fonts/a.woff`): where the package is read
   * when the batch itself does not carry it (stage #2966, decision 5). `prepareBatch` reads the proposal folder
   * (`PrepareOptions.packagePath`) and then the project copy. Absent = only the files the batch carries.
   */
  readPackageBytes?(path: string): Promise<Uint8Array | null>;
  /**
   * The ids of the stand-in containers that only hold the space of an open proposal's creations (`withReserved`): they
   * are not the project's, so a reference to one is `not-found` (stage #4002, CL1, P5).
   */
  readonly heldContainers?: ReadonlySet<string>;
  /** Reads the `svg` and `file` inputs of the icon pack operations (the roots and scratch folders). Absent = they fail. */
  readonly iconPacks?: IconPackInput;
  /** Files that already exist in `images/` on disk (`images/…`), so they are not overwritten. */
  readonly takenImageFiles: ReadonlySet<string>;
  /**
   * Project read from the folder, when the batch starts from another one (the proposal review starts
   * from the whole proposed project): the arrows warning compares with it, not with what was already proposed.
   */
  readonly diskProject?: Project;
  /**
   * Test only (stage #3560, decision 7): lay the materialized trees out after every operation, as the batch did
   * before the flushes. The default (`false`) defers the layout to the batch's flushes: before an operation that is
   * not on the blind list (`mcp/batchLayoutFlush.ts`) and at the end. `tests/mcp/batchLayoutParity.test.ts` runs both
   * modes and requires the same result.
   */
  readonly layoutEach?: boolean;
  /**
   * The request's signal (stage #3560, decision 11): the batch checks it before each operation and between the trees of
   * a flush, and throws `Cancelled` when it is aborted. Absent = the batch cannot be cancelled.
   */
  readonly signal?: AbortSignal | undefined;
  /**
   * The most nodes the `create_tree` operations of the batch have together (stage #3590, decision 12). Absent = the
   * read-only tools' limit (`MAX_BATCH_TREE_NODES`); the tools that write pass the smaller one.
   */
  readonly maxTreeNodes?: number | undefined;
  now(): Date;
}

type AliasTarget =
  | {
      readonly kind:
        'layer' | 'page' | 'perspective' | 'style' | 'iconPack' | 'tag' | ItemKind;
      readonly id: string;
    }
  | RowAliasTarget;

/** One `update_tree` step's record: the root it updated, the instances it changed and removed, and how many stayed. */
export interface TreeUpdateRecord {
  readonly index: number;
  readonly root: string;
  readonly updated: readonly UpdatedTreeNode[];
  readonly removed: readonly RemovedTreeMember[];
  readonly unchanged: number;
}

type CreatedKind =
  'layer' | 'page' | 'perspective' | 'style' | 'iconPack' | 'tag' | ItemKind;

export interface CreatedItem {
  readonly index: number;
  readonly kind: CreatedKind;
  readonly id: string;
  readonly alias?: string;
  /** The node path of a `create_tree` item (`tree.children[1]`). */
  readonly node?: string;
}

export interface OperationError {
  readonly index: number;
  readonly op: string;
  /** The node of a `create_tree` problem. */
  readonly node?: string;
  readonly code: string;
  readonly message: string;
  readonly [key: string]: unknown;
}

export interface BatchResult {
  readonly before: Project;
  readonly project: Project;
  readonly errors: readonly OperationError[];
  /** One readable line per valid operation. */
  readonly steps: readonly { readonly index: number; readonly description: string }[];
  readonly created: readonly CreatedItem[];
  readonly aliases: ReadonlyMap<string, AliasTarget>;
  /** Content of the new images, by file (`images/…`). */
  readonly imageFiles: ReadonlyMap<string, Uint8Array>;
  /**
   * Files of the library packages applied or updated, by the final path in the
   * project (`specs/<folder>/<relative>`): the proposal stores them in `proposals/<id>/…`.
   */
  readonly packageFiles: ReadonlyMap<string, Uint8Array>;
  /** Warnings from the package validation (they block nothing). */
  readonly libraryWarnings: readonly LibraryWarning[];
  /**
   * What the continuous layout warned about while it laid the trees out (the engine's warnings, such as
   * `itemSize fill inside hug`), one line per text and in the order they came (stage #5128, decision 26).
   */
  readonly layoutWarnings: readonly string[];
  /** The operation (and `create_tree` node) of the tree each layout warning comes from, by the warning's text. */
  readonly layoutPlaces: ReadonlyMap<string, LayoutPlace>;
  /** The characters no font draws (decision 23 of #4002), each with the place of the tree whose text has it. */
  readonly missingGlyphs: readonly (MissingGlyph & Partial<LayoutPlace>)[];
  /** The nodes of the trees the batch created, in all: the report's `hint` compares them with a proposal's limit. */
  readonly treeNodes: number;
  /** What each `update_tree` did to the instances it cites (decision 17 of #3609): the report's `treeUpdates`. */
  readonly treeUpdates: readonly TreeUpdateRecord[];
  /** Old operations accepted with a warning (e.g. `add_blank_image` → `add_container`). */
  readonly deprecations: readonly {
    readonly index: number;
    readonly op: string;
    /** The node of a `create_tree` warning. */
    readonly node?: string;
    readonly message: string;
    /** Code of the warning in the report; absent = `deprecated-op`. */
    readonly code?: string;
  }[];
  /** Roles that an owner change cleared without the step asking for it (`role-cleared` warning). */
  readonly rolesCleared: readonly RoleCleared[];
  /** What each `import_format` step changed (the created items are in `created`). */
  readonly formatImports: readonly FormatImportResult[];
  /** Cross-collection rules violated by the result (should not happen). */
  readonly invariantIssues: readonly string[];
  /** Component catalog after the batch (with the specializations it applied, updated or removed). */
  readonly catalog: ComponentCatalog;
  /**
   * The font book the batch ends with when a library step changed it (stage #2966, decision 7): the report measures
   * with it. Absent = the book the batch started with.
   */
  readonly fonts?: FontBook;
}

/** What an `import_format` step updated and the warnings of its plugin. */
export interface FormatImportResult {
  readonly index: number;
  readonly format: string;
  readonly updated: readonly { readonly kind: CreatedKind; readonly id: string }[];
  readonly warnings: readonly string[];
  /** The id of the marking the file was read into (`import_format` with `marking`). */
  readonly marking?: string;
}

/** Role cleared by the owner change in `update_annotation`: becomes the `role-cleared` warning. */
export interface RoleCleared {
  readonly index: number;
  readonly annotationId: string;
  readonly role: string;
  readonly roleName: string;
  readonly message: string;
}

/** Warning from the library validator, with the originating operation and specialization. */
export interface LibraryWarning {
  readonly index: number;
  readonly specId: string;
  readonly file: string;
  readonly path: string;
  readonly message: string;
}

/** The specialization read from an operation and, if it is a v4 package, the already validated package. */
interface LoadedSpec {
  readonly spec: Spec;
  /** Only on update: the impact (the contract already checked). */
  readonly impact?: SpecUpdateImpact;
  readonly package?: {
    readonly pkg: ReadPackage;
    readonly specName: string;
    readonly warnings: readonly LibraryIssue[];
  };
}

/**
 * A child of a component's slot a step created (stage #3596): the batch quotes its size and decides its "did not fit"
 * warning at its end, from the laid-out project, so a creation inside a slot never lays out the tree of its target.
 */
/** The step's line of a slot child for the size it ends with (a module-level function: it captures nothing). */
function slotChildLine(label: string, tail: string, size: Size): string {
  return `Create the marking "${label}" (${size.width}×${size.height}, placed by the slot's layout${tail}`;
}

/** The final line of each slot child that has one, by the index of its operation. */
function slotChildLines(
  children: readonly (SlotChildStep & { index: number })[],
  markings: ReadonlyMap<string, { readonly rect: Size }>,
): Map<number, string> {
  const lines = new Map<number, string>();
  for (const child of children) {
    if (child.label === undefined || child.tail === undefined) continue;
    const { width, height } = markings.get(child.markingId)?.rect ?? child.born;
    lines.set(child.index, slotChildLine(child.label, child.tail, { width, height }));
  }
  return lines;
}

interface SlotChildStep {
  readonly markingId: string;
  readonly fit: SlotChildFit;
  /** The node of a `create_tree` (its warning carries it). */
  readonly node?: string;
  /**
   * The pieces of the step's line, for the size the marking ends with; only a `create_marking`'s (a tree's line cites no
   * rectangle). Data, never a closure: a closure would keep the project version its function captured alive (stage #4157).
   */
  readonly label?: string;
  readonly tail?: string;
  /** The size the marking was born with: the line's when the marking is gone by the end. */
  readonly born: Size;
}

interface Step {
  readonly project: Project;
  /** Role that the owner change cleared without the step asking for it. */
  readonly roleCleared?: Omit<RoleCleared, 'index'>;
  /** Warnings of the operation (ignored argument…): they go to the response's `warnings`. */
  readonly notes?: readonly string[];
  /** Library package carried by the operation: final folder and its files. */
  readonly packageFiles?: readonly [string, Uint8Array][];
  readonly warnings?: readonly LibraryIssue[];
  readonly specId?: string;
  readonly description: string;
  /** The items the step created; a `create_tree` step names each one's alias and node. */
  readonly created?: readonly {
    kind: CreatedKind;
    id: string;
    alias?: string;
    node?: string;
  }[];
  /** The children of a slot the step created: their line and their fit warning are written at the end of the batch. */
  readonly slotChildren?: readonly SlotChildStep[];
  /** Warnings of a tree's nodes: they go to the response's `warnings` with the node. */
  readonly treeNotes?: readonly { node: string; message: string }[];
  /** The `update_tree` step's record of what it updated and removed. */
  readonly treeUpdate?: Omit<TreeUpdateRecord, 'index'>;
  readonly rowAliases?: readonly [string, RowAliasTarget][];
  readonly imageFiles?: readonly [string, Uint8Array][];
  /** The `import_format` step: what it updated and the warnings of the plugin. */
  readonly imported?: Omit<FormatImportResult, 'index'>;
}

/** What a step that created tree nodes carries: their `created` entries, notes and slot children (decision 13 of #3590). */
function treeStepParts(
  created: readonly CreatedTreeNode[],
  extraNotes: readonly { node: string; message: string }[],
): Pick<Step, 'created' | 'treeNotes' | 'slotChildren'> {
  const treeNotes = [
    ...extraNotes,
    ...created.flatMap((made) =>
      made.notes.map((message) => ({ node: made.node, message })),
    ),
  ];
  const slotChildren = created.flatMap((made) =>
    made.slotChild === undefined
      ? []
      : [
          {
            markingId: made.markingId,
            fit: made.slotChild,
            node: made.node,
            born: made.marking.rect,
          },
        ],
  );
  return {
    ...(treeNotes.length > 0 ? { treeNotes } : {}),
    ...(slotChildren.length > 0 ? { slotChildren } : {}),
    created: created.flatMap((made) => [
      {
        kind: 'm' as const,
        id: made.markingId,
        node: made.node,
        ...(made.alias === undefined ? {} : { alias: made.alias }),
      },
      ...(made.annotationId === null
        ? []
        : [
            {
              kind: 'a' as const,
              id: made.annotationId,
              node: made.node,
              ...(made.annotationAlias === undefined
                ? {}
                : { alias: made.annotationAlias }),
            },
          ]),
    ]),
  };
}

const KIND_LABEL: Record<CreatedKind, string> = {
  layer: 'a layer',
  page: 'a page',
  perspective: 'a perspective',
  style: 'a style',
  iconPack: 'an icon pack',
  tag: 'a tag',
  ...KIND_WITH_ARTICLE,
};

/** Old operations accepted with a warning for one version (MCP 0.8.0), with what to use instead. */
const DEPRECATED_OPS: Partial<Record<Operation['op'], string>> = {
  add_image: 'add_image is old: use add_container with `file` (or `base64`)',
  add_blank_image:
    'add_blank_image is old: use add_container (same fields: width, height and background)',
  update_image:
    'update_image is old: use update_container (the `image` argument became `container`)',
  replace_image:
    'replace_image is old: use replace_container (the `image` argument became `container`)',
  delete_image:
    'delete_image is old: use delete_container (the `image` argument became `container`)',
  arrange_marking:
    'the layout is continuous: Arrange is no longer needed, every operation leaves the trees it touched at their materialization (`fit_marking` fixes a marking of an old project)',
  move_layer: 'the layer order follows the creation order: move_layer changes nothing',
};

/** The items of a wrap are on one page (`page-mixed` otherwise); arrows count through their ends. */
function requireSinglePage(p: Project, ids: readonly string[]): void {
  const { pageOf } = projectIndex(p);
  const pages = new Set(ids.map((id) => pageOf.get(id)));
  if (pages.size <= 1) return;
  const names = [...pages].map(
    (id) => `"${p.pages.find((g) => g.id === id)?.name ?? id}"`,
  );
  throw new ModelError('page-mixed', `the items are on ${names.join(', ')}`);
}

/** The name in quotes and a space, or nothing (for sentences like "container <name> with …"). */
const nameLabel = (name: string | undefined): string =>
  name === undefined ? '' : `${quoted(name)} `;

function isRecord(value: unknown): value is Record<string, JsonValue> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Safe file name for `images/`: just the name, without folders, control characters or a leading dot. */
function safeFileName(input: string, fallback: string): string {
  const base = input.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return cleaned === '' || cleaned.startsWith('.') ? fallback : cleaned;
}

function decodeBase64(text: string): Uint8Array {
  const payload = text.replace(/^data:[^,]*;base64,/, '').replace(/\s+/g, '');
  // Before decoding: the `Buffer` of a huge text would already be the memory peak.
  if (payload.length > MAX_BASE64_LENGTH) {
    throw new ToolError(
      'image-too-large',
      `base64 content too large (${payload.length} characters; maximum ${MAX_BASE64_LENGTH}): send large images through \`file\``,
    );
  }
  if (payload === '' || !/^[A-Za-z0-9+/_-]*={0,2}$/.test(payload)) {
    throw new ToolError('invalid-base64', 'empty or invalid base64 content');
  }
  return new Uint8Array(Buffer.from(payload, 'base64'));
}

/** Catalog without the specialization `specId`. */
function withoutSpec(catalog: ComponentCatalog, specId: string): ComponentCatalog {
  if (!catalog.has(specId)) return catalog;
  const next = new Map(catalog);
  next.delete(specId);
  return next;
}

/**
 * Catalog after applying or updating a specialization in the batch: its entry is rebuilt
 * with the package files that the operation carried (`packageFiles`, by the final path).
 * A specialization without a package (v1 to v3) has no component: the entry disappears.
 */
function catalogAfterSpecStep(
  catalog: ComponentCatalog,
  project: Project,
  specId: string | undefined,
  packageFiles: ReadonlyMap<string, Uint8Array>,
): ComponentCatalog {
  if (specId === undefined) return catalog;
  const applied = getSpecialization(project, specId);
  if (!applied?.spec || applied.spec.formatVersion < 4)
    return withoutSpec(catalog, specId);
  const decoder = new TextDecoder();
  const files = applied.file;
  const next = new Map(catalog);
  next.set(
    specId,
    loadSpecComponents(applied.spec, files, applied.version, (path) => {
      const data = packageFiles.get(path);
      return data === undefined ? undefined : decoder.decode(data);
    }),
  );
  return next;
}

type CreateMarkingValues = NonNullable<
  Extract<Operation, { op: 'create_marking' }>['annotation']
>['values'];

/**
 * The applied copy the version contract compares an update with. A copy under a former id has no
 * contract with the new id: the rename is the update (`specializationUpdateImpact` checks the migrations).
 */
function previousCopy(
  p: Project,
  spec: Spec,
  mode: 'apply' | 'update',
): Spec | undefined {
  if (mode !== 'update' || builtinRenameFrom(p, spec) !== undefined) return undefined;
  return getSpecialization(p, spec.id)?.spec ?? undefined;
}

/** Whether the library `specId` of `project` declares a non-empty `fonts`. */
function libraryDeclaresFonts(project: Project, specId: string): boolean {
  const applied = getSpecialization(project, specId);
  return applied !== null && declaresFonts(applied);
}

class Batch {
  private p: Project;
  /**
   * The last project the continuous layout ran over (stage #3560, decision 6): `p` is only ahead of it by the
   * operations of the blind list, whose trees wait for the next flush (`layOutPending`).
   */
  private laidOut: Project;
  /** Whether a marking of the project is anchored; `undefined` after an operation that may have changed it (`hasNoAnchoredMarking`). */
  private anchored: boolean | undefined;
  /**
   * The catalog `laidOut` was laid out with (stage #3883, decision 5): the one loaded at the start, and `catalog` whenever a
   * flush sets `laidOut`. A flush passes it to the layout, so an `update_specialization` lays out only the trees of the
   * types its new version changes (`layoutDelta` compares the two catalogs), not every tree of the library.
   */
  private laidOutCatalog: ComponentCatalog;
  /** Aliases of the batch; an `import_format` step swaps in its own while its operations run. */
  private aliases = new Map<string, AliasTarget>();
  /** Index of the operation being applied (the paths of an `import_format` error). */
  private current = 0;
  private readonly formatImports: FormatImportResult[] = [];

  private componentTypes: {
    specs: Project['specializations'];
    catalog: ComponentCatalog;
    map: ReadonlyMap<string, ComponentType>;
  } | null = null;

  /** Aliases of operations that failed: the ones that depend on them say why. */
  private failedAliases = new Map<string, number>();
  /** The nodes of the trees created so far (the batch's sum limit). */
  private treeNodes = 0;
  private readonly treeUpdates: TreeUpdateRecord[] = [];
  private readonly imageFiles = new Map<string, Uint8Array>();
  private readonly packageFiles = new Map<string, Uint8Array>();
  private readonly libraryWarnings: LibraryWarning[] = [];
  private readonly layoutWarnings = new Set<string>();
  /** The markings each operation created or changed, in the operations' order (what names a tree's place). */
  private readonly touchedMarkings: TouchedMarking[] = [];
  private readonly layoutPlaces = new Map<string, LayoutPlace>();
  private readonly missingGlyphs = new Map<string, MissingGlyph & Partial<LayoutPlace>>();
  /** The font book `measurer` was built from (the glyph log is read from it). */
  private book: FontBook;
  private readonly deprecations: {
    index: number;
    op: string;
    node?: string;
    message: string;
    code?: string;
  }[] = [];
  private readonly rolesCleared: RoleCleared[] = [];
  private readonly errors: OperationError[] = [];
  private steps: { index: number; description: string }[] = [];
  /** The children of a slot the batch created, with the index of their operation (`settleSlotChildren`). */
  private readonly slotChildren: (SlotChildStep & { index: number; op: string })[] = [];
  private created: CreatedItem[] = [];
  /**
   * The batch's component catalog: it starts from what was read when loading the project and follows the
   * specializations that the batch itself applies, updates or removes.
   */
  private catalog: ComponentCatalog;
  /**
   * Measures text like the server's drawing: embedded font and, if any, the library's `fonts`. A library step that changes
   * what the text measures replaces it (stage #2966, decision 5).
   */
  private measurer: TextMeasurer;
  /** The project's people names the drawing reads (`LoadedProject.people`), so the layout measures `@Name`, not the email. */
  private readonly people: PeopleLookup | undefined;
  /**
   * The measurer `laidOut` was laid out with (stage #2966, decision 6): the start one, and `measurer` whenever a flush
   * sets `laidOut`. A flush with another measurer lays out every tree: the delta compares projects, not font books.
   */
  private laidOutMeasurer: TextMeasurer;
  /**
   * The index of the first operation since the last flush whose step changed the project (stage #4157, decision 16):
   * the operation a deferred layout error is attributed to. Reset by each flush.
   */
  private pendingSince: number | undefined;
  /** The font book the batch ends with, set by the library step that changed it (`BatchResult.fonts`). */
  private fonts: FontBook | undefined;
  /** The content key of the book `measurer` was built from; computed from the start project at the first library step with fonts. */
  private fontsKey: string | undefined;

  constructor(
    private readonly loaded: LoadedProject,
    private readonly io: BatchIo,
  ) {
    this.p = loaded.project;
    this.laidOut = loaded.project;
    this.catalog = loaded.catalog ?? EMPTY_CATALOG;
    this.laidOutCatalog = this.catalog;
    this.book = loaded.fonts ?? builtinFontBook();
    // What an earlier call left in the shared log belongs to that call, not to this batch (stage #4002, CL1, P1).
    takeMissingGlyphs(this.book);
    this.measurer = measurerFor(this.book);
    this.people = loaded.people;
    this.laidOutMeasurer = this.measurer;
  }

  private refs(p: Project = this.p): Refs {
    return new Refs({ ...this.loaded, project: p });
  }

  async run(operations: readonly Operation[]): Promise<BatchResult> {
    for (const [index, op] of operations.entries()) {
      await checkpoint(this.io.signal);
      this.current = index;
      const alias = 'as' in op ? op.as : undefined;
      // Alias of the operation's second creation (the annotation of create_marking).
      const secondAlias = op.op === 'create_marking' ? op.annotationAs : undefined;
      try {
        for (const name of [alias, secondAlias]) {
          if (
            name !== undefined &&
            (this.aliases.has(name) || this.failedAliases.has(name))
          ) {
            throw new ToolError(
              'duplicate-alias',
              `alias repeated in the batch: ${name}`,
            );
          }
        }
        if (alias !== undefined && alias === secondAlias) {
          throw new ToolError('duplicate-alias', `alias repeated in the batch: ${alias}`);
        }
        // An operation that may read the geometry of a materialized tree finds the pending trees laid out.
        if (
          !isBlindOperation(
            op,
            (ref) => this.isUnanchoredTarget(ref),
            () => this.hasNoAnchoredMarking(),
          )
        )
          await this.layOutPending();
        const projectBefore = this.p;
        const step = await this.apply(op);
        if (!isPlainCreation(op)) this.anchored = undefined;
        this.checkRowAliases(step, [alias, secondAlias]);
        if (step.project !== projectBefore) this.pendingSince ??= index;
        this.p = step.project;
        this.steps.push({ index, description: step.description });
        const deprecated = DEPRECATED_OPS[op.op];
        if (deprecated !== undefined) {
          this.deprecations.push({ index, op: op.op, message: deprecated });
        }
        if (op.op === 'create_marking' && op.image !== undefined) {
          this.deprecations.push({
            index,
            op: op.op,
            message: 'the `image` argument of create_marking is old: use `container`',
          });
        }
        if (op.op === 'create_marking' && op.parent !== undefined) {
          this.deprecations.push({
            index,
            op: op.op,
            code: 'ignored-argument',
            message:
              'the `parent` argument of create_marking was ignored: to store the parent at creation use `inside` (and `slot`); the parent of an observation marking comes from the geometry',
          });
        }
        if (
          (op.op === 'create_annotation' || op.op === 'update_annotation') &&
          op.inherit !== undefined
        ) {
          this.deprecations.push({
            index,
            op: op.op,
            message:
              'the `inherit` argument left the format (v13) and was ignored: the annotation applies only to its own marking',
          });
        }
        if (step.roleCleared) this.rolesCleared.push({ index, ...step.roleCleared });
        this.takeImport(index, op.op, step);
        if (step.treeUpdate !== undefined) {
          this.treeUpdates.push({ index, ...step.treeUpdate });
        }
        for (const child of step.slotChildren ?? []) {
          this.slotChildren.push({ ...child, index, op: op.op });
        }
        for (const note of step.notes ?? []) {
          this.deprecations.push({
            index,
            op: op.op,
            message: note,
            code: 'ignored-argument',
          });
        }
        for (const { node, message } of step.treeNotes ?? []) {
          this.deprecations.push({
            index,
            op: op.op,
            node,
            message,
            code: 'ignored-argument',
          });
        }
        for (const [file, data] of step.imageFiles ?? []) this.imageFiles.set(file, data);
        this.takePackage(index, step);
        this.noteTouched(index, op, step);
        this.refreshCatalog(op, step);
        await this.refreshFonts(op, projectBefore, step);
        // The continuous layout (stage #3136, decision 10) at the batch's flushes (stage #3560): the trees this
        // operation touched wait for the next flush, or are laid out now in the test-only `layoutEach` mode.
        if (this.io.layoutEach === true) await this.layOutPending();
        for (const [name, target] of step.rowAliases ?? [])
          this.aliases.set(name, target);
        for (const [n, item] of (step.created ?? []).entries()) {
          // The operation's alias applies to the main item (the first one created); the second,
          // when the operation creates two (marking and annotation), has its own.
          const named = n === 0 ? alias : n === 1 ? secondAlias : undefined;
          if (named !== undefined) this.aliases.set(named, item);
          this.created.push({ index, ...item, ...(named ? { alias: named } : {}) });
        }
      } catch (error) {
        // A cancelled request is not an error of the operation: it ends the batch and nobody reads its result.
        if (isCancelled(error)) throw error;
        for (const name of [alias, secondAlias]) {
          if (name !== undefined && !this.aliases.has(name)) {
            this.failedAliases.set(name, index);
          }
        }
        if (error instanceof TreeFailure) this.errors.push(...error.errors);
        else this.errors.push(this.describeError(index, op.op, error));
      }
    }
    await this.layOutPending();
    this.placeMissingGlyphs(undefined);
    this.settleSlotChildren();
    this.dropEmptiedLayers();
    const invariantIssues = validateProject(this.p).map(
      (issue) => `${issue.code}: ${issue.id}`,
    );
    return {
      before: this.loaded.project,
      project: this.p,
      errors: this.errors,
      steps: this.steps,
      created: this.created,
      aliases: this.aliases,
      imageFiles: this.imageFiles,
      packageFiles: this.packageFiles,
      libraryWarnings: this.libraryWarnings,
      layoutWarnings: [...this.layoutWarnings],
      layoutPlaces: this.layoutPlaces,
      missingGlyphs: [...this.missingGlyphs.values()],
      deprecations: this.deprecations,
      treeNodes: this.treeNodes,
      treeUpdates: this.treeUpdates,
      rolesCleared: this.rolesCleared,
      formatImports: this.formatImports,
      invariantIssues,
      catalog: this.catalog,
      ...(this.fonts === undefined ? {} : { fonts: this.fonts }),
    };
  }

  /**
   * Whether `ref` (an alias, id or reference) points to an existing marking with no `anchor`, of either nature; anything
   * else, so a failing reference, is not. A creation `inside` such a target is blind (stage #3596, decision 1). An anchored
   * target is snapped again by the layout, so its rectangle may be pending: that creation still flushes first.
   */
  private isUnanchoredTarget(ref: string): boolean {
    try {
      const id = this.item(ref, 'm');
      const marking = projectIndex(this.p).markings.get(id);
      return marking !== undefined && marking.anchor == null;
    } catch {
      return false;
    }
  }

  /**
   * Whether no marking of the project is anchored. The layout moves an anchored marking along with its anchor, so only
   * without one is the rectangle a plain creation settles against already final (stage #3596, CS3).
   */
  private hasNoAnchoredMarking(): boolean {
    // One scan after an operation that may have anchored a marking, not one per creation: a plain creation anchors none,
    // so a run of them reads the answer of the scan before it. The scan is a pass over the list, not the index, which a
    // version of the project does not build for it.
    this.anchored ??= this.p.markings.some((m) => m.anchor != null);
    return !this.anchored;
  }

  /**
   * Remembers the markings an operation created (and the one an update names), so a layout warning can say which
   * operation (and node) made its tree (stage #4002, decision 27). Cheap: the tree of a marking is only looked up when
   * a warning needs it.
   */
  private noteTouched(index: number, op: Operation, step: Step): void {
    for (const item of step.created ?? []) {
      if (item.kind === 'm') {
        this.touchedMarkings.push({
          id: item.id,
          op: index,
          ...(item.node === undefined ? {} : { node: item.node }),
        });
      }
    }
    if ('marking' in op && typeof op.marking === 'string') {
      try {
        this.touchedMarkings.push({ id: this.item(op.marking, 'm'), op: index });
      } catch {
        // A reference that does not resolve is the operation's own error.
      }
    }
  }

  /** Writes the place of the operation behind each warning a layout step gave (the first place of a text stays). */
  private placeLayoutWarnings(step: {
    readonly root: string;
    readonly warnings: readonly {
      readonly text: string;
      readonly params: Readonly<Record<string, string | number>>;
    }[];
  }): void {
    this.placeMissingGlyphs(step.root);
    for (const warning of step.warnings) {
      if (this.layoutPlaces.has(warning.text)) continue;
      const place = placeOfWarning(this.p, step.root, warning, this.touchedMarkings);
      if (place !== undefined) this.layoutPlaces.set(warning.text, place);
    }
  }

  /** The characters no font drew in the tree this step laid out, with the place of its operation (the first stays). */
  private placeMissingGlyphs(root: string | undefined): void {
    const found = takeMissingGlyphs(this.book);
    if (found.length === 0) return;
    for (const glyph of found) {
      const key = `${glyph.font}|${glyph.codepoint}`;
      if (this.missingGlyphs.has(key)) continue;
      // The marking that carries the character, else the last one of the tree (CL1, P2).
      const place =
        root === undefined
          ? undefined
          : placeOfWarning(
              this.p,
              root,
              { params: { value: glyph.char } },
              this.touchedMarkings,
            );
      this.missingGlyphs.set(key, { ...glyph, ...place });
    }
  }

  /** Keeps the engine's layout warnings of a flush, once per text. */
  private collectLayoutWarnings(warnings: readonly { readonly text: string }[]): void {
    for (const warning of warnings) this.layoutWarnings.add(warning.text);
  }

  /**
   * A flush of the continuous layout (stage #3560, decision 6): lays out the trees that changed since the last
   * flush, with the batch's current catalog, through the same function as the per-operation layout (a delta of the
   * two projects by identity). The same project when nothing is pending. It passes the catalog of the last flush
   * (`laidOutCatalog`), so a library the batch updated lays out only the trees whose inputs changed (stage #3883).
   * When the measurer changed since the last flush (a library step changed the fonts), every tree is laid out (stage #2966).
   */
  private async layOutPending(): Promise<void> {
    const measurerChanged = this.measurer !== this.laidOutMeasurer;
    if (this.p === this.laidOut && !measurerChanged) return;
    try {
      // One tree at a time: between two of them the batch gives the event loop back and checks for a cancellation.
      const steps = measurerChanged
        ? layoutAllAfterOperationSteps(
            this.laidOut,
            this.p,
            this.catalog,
            this.measurer,
            true,
            this.laidOutMeasurer,
            this.people,
          )
        : layoutAfterOperationSteps(
            this.laidOut,
            this.p,
            this.catalog,
            this.measurer,
            true,
            this.laidOutCatalog,
            this.people,
          );
      for (;;) {
        await checkpoint(this.io.signal);
        const next = steps.next();
        if (next.done === true) {
          this.p = next.value.project;
          this.placeMissingGlyphs(undefined);
          this.collectLayoutWarnings(next.value.warnings);
          break;
        }
        this.placeLayoutWarnings(next.value);
      }
    } catch (error) {
      if (isCancelled(error)) throw error;
      // A layout that throws is reported once, as an error of the batch, and the pending trees stay as they are:
      // the operations and steps already done are kept, and the next flush does not repeat the same failure.
      // The error names the first operation that left the trees pending; `flushedAt` the one whose flush ran the layout.
      const index = this.pendingSince ?? this.current;
      const described = this.describeError(index, 'layout', error);
      this.errors.push(
        index === this.current ? described : { ...described, flushedAt: this.current },
      );
    }
    this.pendingSince = undefined;
    this.laidOut = this.p;
    this.laidOutCatalog = this.catalog;
    this.laidOutMeasurer = this.measurer;
  }

  /**
   * The end of the batch for the children of a slot (stage #3596, decisions 2 and 3), once the final flush laid out
   * their trees: their step lines cite the size they have in the final project (the one they were born with when a
   * later operation deleted them), and the "did not fit" warning of those that ended outside their slot is written on
   * their creation's operation, in the operations' order. The same in both layout modes: it reads the final project.
   */
  private settleSlotChildren(): void {
    if (this.slotChildren.length === 0) return;
    const { markings } = projectIndex(this.p);
    const lines = slotChildLines(this.slotChildren, markings);
    if (lines.size > 0) {
      this.steps = this.steps.map((step) => {
        const description = lines.get(step.index);
        return description === undefined ? step : { ...step, description };
      });
    }
    const warnings = slotChildWarnings(
      this.markingContext([]),
      this.p,
      this.slotChildren,
    );
    for (const child of this.slotChildren) {
      const message = warnings.get(child.markingId);
      if (message === undefined) continue;
      this.insertDeprecation({
        index: child.index,
        op: child.op,
        ...(child.node === undefined ? {} : { node: child.node }),
        message,
        code: 'ignored-argument',
      });
    }
  }

  /** Adds a deprecation after the ones of its operation, so the list stays in the operations' order. */
  private insertDeprecation(entry: (typeof this.deprecations)[number]): void {
    let at = this.deprecations.length;
    while (at > 0 && this.deprecations[at - 1]!.index > entry.index) at--;
    this.deprecations.splice(at, 0, entry);
  }

  /**
   * A free layer lives only while it has annotations (stage #3180, decisions 2 and 21): once, at the end, the
   * batch drops the free layers it left empty (against the project it started from, so the intermediate
   * state, such as a `create_layer` followed by its `create_annotation`, works). A layer the batch itself
   * created and left empty is not created, with the warning `layer-without-annotation`; one it emptied by
   * its removals simply goes away, and the proposal shows that removal.
   */
  private dropEmptiedLayers(): void {
    const after = dropEmptiedLayers(this.loaded.project, this.p);
    if (after === this.p) return;
    const kept = new Set(after.layers.map((l) => l.id));
    const gone = new Set(this.p.layers.filter((l) => !kept.has(l.id)).map((l) => l.id));
    const droppedCreations = new Set<number>();
    for (const item of this.created) {
      if (item.kind !== 'layer' || !gone.has(item.id)) continue;
      droppedCreations.add(item.index);
      const name = this.p.layers.find((l) => l.id === item.id)?.name ?? '';
      this.deprecations.push({
        index: item.index,
        op: 'create_layer',
        code: 'layer-without-annotation',
        message: `the free layer "${name}" was left with no annotation at the end of the batch: it is not created (a free layer lives only with an annotation; create its first one in the same batch)`,
      });
    }
    this.created = this.created.filter((c) => c.kind !== 'layer' || !gone.has(c.id));
    this.steps = this.steps.filter((st) => !droppedCreations.has(st.index));
    for (const [name, target] of this.aliases) {
      if (target.kind === 'layer' && gone.has(target.id)) this.aliases.delete(name);
    }
    this.p = after;
  }

  /** The operation's alias cannot repeat a row `_as` of the same operation. */
  private checkRowAliases(step: Step, names: readonly (string | undefined)[]): void {
    for (const [rowAlias] of step.rowAliases ?? []) {
      if (names.includes(rowAlias)) {
        throw new ToolError(
          'duplicate-alias',
          `alias repeated in the batch: ${rowAlias}`,
        );
      }
    }
  }

  /** The `import_format` step's record, and its plugin's warnings as warnings of the report. */
  private takeImport(index: number, op: string, step: Step): void {
    if (step.imported === undefined) return;
    this.formatImports.push({ index, ...step.imported });
    for (const message of step.imported.warnings) {
      this.deprecations.push({ index, op, message, code: 'format-warning' });
    }
  }

  /**
   * Rebuilds the catalog entry of the specialization that the operation touched, with the package it
   * already read (without reading the disk again): the following operations see the new version's components.
   */
  private refreshCatalog(op: Operation, step: Step): void {
    if (op.op === 'remove_specialization') {
      this.catalog = withoutSpec(this.catalog, op.specId);
    } else if (op.op === 'apply_specialization' || op.op === 'update_specialization') {
      this.catalog = catalogAfterSpecStep(
        this.catalog,
        step.project,
        step.specId,
        this.packageFiles,
      );
    }
  }

  /** Reads a font of a library: the batch's package files (by the final path) first, then the io's reader. */
  private readonly readFont: FontReader = async (path) => {
    const given = this.packageFiles.get(path);
    if (given !== undefined) return given.byteLength > MAX_FONT_BYTES ? null : given;
    // A package the batch carries is read only from the batch: a font its new version dropped is not there.
    if (inCarriedPackage(carriedPackageDirs(this.packageFiles.keys()), path)) return null;
    return (await this.io.readPackageBytes?.(path)) ?? null;
  };

  /**
   * After an `apply_specialization`, `update_specialization` or `remove_specialization` of a library that declares
   * `fonts` before or after the step (stage #2966, decision 5): builds the font book of the project at that step and,
   * when its content key differs from the current one, replaces the measurer, so the operations that follow
   * (`fit_marking`, `arrange_marking`, a `create_marking` without `rect`) measure with the library's fonts. A step that
   * leaves the font files as they were keeps the measurer, and with it the delta layout of the flush.
   */
  private async refreshFonts(op: Operation, before: Project, step: Step): Promise<void> {
    if (
      op.op !== 'apply_specialization' &&
      op.op !== 'update_specialization' &&
      op.op !== 'remove_specialization'
    ) {
      return;
    }
    const specId = op.op === 'remove_specialization' ? op.specId : step.specId;
    if (specId === undefined) return;
    if (
      !libraryDeclaresFonts(before, specId) &&
      !libraryDeclaresFonts(step.project, specId)
    )
      return;
    // The start key reads the project as it was when the batch began (never the files this batch carries).
    this.fontsKey ??= (
      await buildPreviewFonts(
        this.loaded.project,
        async (path) => (await this.io.readPackageBytes?.(path)) ?? null,
      )
    ).key;
    const next = await buildPreviewFonts(step.project, this.readFont);
    if (next.key === this.fontsKey) return;
    this.fontsKey = next.key;
    this.fonts = next.book;
    this.book = next.book;
    // The book may be one an earlier call used (a cache by content): its log is not this batch's (CL1, P1).
    takeMissingGlyphs(this.book);
    this.measurer = measurerFor(this.book);
  }

  /**
   * Stores the operation's package files. A later operation on the same folder
   * (apply and then update in the same batch) replaces the previous one entirely, with no leftovers.
   */
  private takePackage(index: number, step: Step): void {
    const files = step.packageFiles ?? [];
    const first = files[0];
    if (first !== undefined) {
      const dir = packageDirOf(first[0]);
      if (dir !== null) {
        for (const key of [...this.packageFiles.keys()]) {
          if (packageDirOf(key) === dir) this.packageFiles.delete(key);
        }
      }
    }
    for (const [path, data] of files) this.packageFiles.set(path, data);
    for (const issue of step.warnings ?? []) {
      this.libraryWarnings.push({
        index,
        specId: step.specId ?? '',
        file: issue.file,
        path: issue.path,
        message: issue.message,
      });
    }
  }

  private describeError(index: number, op: string, error: unknown): OperationError {
    if (error instanceof ModelError) {
      return {
        index,
        op,
        code: error.code,
        message: modelErrorMessage(error),
        ...describeModelError(error, this.refs()),
      };
    }
    if (error instanceof ToolError) {
      const { code, message, ...details } = error.toJSON().error;
      return { index, op, code: String(code), message: String(message), ...details };
    }
    throw error;
  }

  // -------------------------------------------------------------------------
  // Resolution of what the agent provided

  private alias(name: string, kind: AliasTarget['kind']): AliasTarget {
    const target = this.aliases.get(name);
    if (target) {
      if (target.kind !== kind) {
        throw new ToolError('wrong-kind', `the alias ${name} is not ${kindLabel(kind)}`);
      }
      return target;
    }
    const failed = this.failedAliases.get(name);
    if (failed !== undefined) {
      throw new ToolError(
        'alias-unavailable',
        `the alias ${name} would come from operation ${failed}, which failed`,
        { alias: name, failedOperation: failed },
      );
    }
    throw new ToolError(
      'unknown-alias',
      `unknown alias: ${name} (create the item with "as" in an earlier operation)`,
      { alias: name },
    );
  }

  /**
   * Container by reference/id or, if not found, by name or file (like `list_markings`);
   * a name shared by more than one container → `ambiguous-image`.
   */
  private containerItem(text: string, p: Project = this.p): string {
    const id = this.resolvedContainer(text, p);
    if (this.io.heldContainers?.has(id) === true) {
      throw new ToolError('not-found', `container not found: ${text}`, {
        hint: 'it exists only in an open proposal: plan over it with `proposal`',
      });
    }
    return id;
  }

  private resolvedContainer(text: string, p: Project): string {
    try {
      return this.item(text, 'i', p);
    } catch (error) {
      if (
        !(error instanceof ToolError) ||
        (error.code !== 'not-found' && error.code !== 'invalid-ref') ||
        text.trim().startsWith('$')
      ) {
        throw error;
      }
      const named = containersNamed(p, text.trim());
      if (named.length === 1) return named[0]!.id;
      if (named.length > 1) {
        throw new ToolError(
          'ambiguous-image',
          `more than one container is named "${text}": use the reference`,
          { candidates: named.map((c) => this.refs(p).ref('i', c.id)) },
        );
      }
      throw error;
    }
  }

  /** Id of a marking, container or annotation of this project: alias, reference or id. */
  private item(text: string, kind: ItemKind, p: Project = this.p): string {
    return this.rules(() => resolveItem(this.refContext(), p, text, kind));
  }

  /** What the model's lookups need from the batch: the project's name and its aliases. */
  private refContext(): RefContext {
    const { loaded } = this;
    return {
      // Read when a reference names its project (a batch built only to read values has no location).
      get projectName() {
        return loaded.location.name;
      },
      alias: (name, kind) => {
        const target = this.alias(name, kind);
        return { id: 'id' in target ? target.id : '' };
      },
      containerAlias: (name) => {
        const target = this.aliases.get(name);
        return target && 'id' in target && target.kind === 'i' ? target : undefined;
      },
    };
  }

  private layer(text: string, p: Project = this.p): Layer {
    return this.rules(() =>
      resolveLayer(
        this.refContext(),
        p,
        text,
        (specId, layerId) => projectLayerFor(p, specId, layerId) ?? null,
      ),
    );
  }

  private page(text: string, p: Project = this.p): Page {
    return this.rules(() => resolvePage(this.refContext(), p, text));
  }

  /** What the style operations resolve: a type like an annotation's `type`, a style by id or by the alias of a `create_style`. */
  private styleContext(p: Project): StyleContext {
    return {
      type: (text) => this.type(text, p),
      style: (text) =>
        resolveStyle(p, text, (name) => {
          const target = this.alias(name, 'style');
          return 'id' in target ? target.id : '';
        }),
    };
  }

  /** What the tag operations resolve: the alias of a `create_tag` earlier in the batch. */
  private tagContext(): TagContext {
    return {
      alias: (name) => {
        const target = this.alias(name, 'tag');
        return 'id' in target ? target.id : '';
      },
    };
  }

  /** What the perspective operations resolve: a perspective by id, name or alias, a root by reference, id or alias. */
  private perspectiveContext(p: Project): PerspectiveContext {
    return {
      perspective: (text) =>
        resolvePerspective(p, text, (name) => {
          const target = this.alias(name, 'perspective');
          return 'id' in target ? target.id : '';
        }),
      root: (text) => this.containerOrMarking(text).id,
    };
  }

  private rootPageId(
    p: Project,
    pageText: string | undefined,
    implied: string | null,
  ): string | undefined {
    return this.rules(() => rootPageId(this.refContext(), p, pageText, implied));
  }

  private containerPage(
    op: { readonly page?: string },
    p: Project,
    beside: string | undefined,
  ): { pageId?: string } {
    return this.rules(() => containerPageArg(this.refContext(), p, op.page, beside));
  }

  private markingPageId(
    op: { readonly page: string | undefined; readonly near: string | undefined },
    p: Project,
    containerId: string | null,
    reference: {
      readonly inside: string | null;
      readonly anchor: string | null;
      readonly nearUsed: boolean;
    },
  ): string | undefined {
    return this.rules(() =>
      markingRootPageId(this.refContext(), p, op, containerId, reference),
    );
  }

  private type(text: string, p: Project = this.p): AnnotationTypeRef {
    return this.rules(() => resolveType(p, text));
  }

  /**
   * Reads what `file` points to: a v1 to v3 specialization file, or the v4 package (the folder, or the
   * specialization file inside it). The package is validated with the same levels as
   * `validate_library`: an error blocks (`invalid-library`), a warning goes on and comes back in the result.
   * On an update, the applied copy binds the version contract (`previous`).
   */
  private async loadSpec(
    source: { file?: string | undefined; builtin?: string | undefined },
    mode: 'apply' | 'update',
    p: Project,
  ): Promise<LoadedSpec> {
    checkBuiltinArgument(source.file, source.builtin, 'file');
    const input =
      source.builtin !== undefined
        ? builtinSpecInput(source.builtin)
        : await this.io.readSpecInput(source.file!);
    if (input.kind === 'file') {
      const impact = mode === 'update' ? checkUpdate(p, input.spec) : undefined;
      return { spec: input.spec, ...(impact ? { impact } : {}) };
    }
    const { spec, specName } = parsePackage(input.pkg);
    const impact = mode === 'update' ? checkUpdate(p, spec) : undefined;
    const warnings = requireValid(
      await validatePackage(input.pkg, previousCopy(p, spec, mode), this.io.signal),
    );
    return {
      spec,
      ...(impact ? { impact } : {}),
      package: { pkg: input.pkg, specName, warnings },
    };
  }

  /** Package files with the final path, after the model has chosen the `file`. */
  private packageStep(
    loaded: LoadedSpec,
    project: Project,
  ): Pick<Step, 'packageFiles' | 'warnings' | 'specId'> {
    if (!loaded.package) return {};
    const entry = getSpecialization(project, loaded.spec.id);
    if (!entry) return {};
    return {
      specId: loaded.spec.id,
      packageFiles: packageFileEntries(
        loaded.package.pkg,
        loaded.package.specName,
        entry.file,
      ),
      warnings: loaded.package.warnings,
    };
  }

  /** Model options: the v4 package stores the copy in a folder, with the specialization file inside it. */
  private specOptions(loaded: LoadedSpec): { packageSpecName?: string } {
    return loaded.package ? { packageSpecName: loaded.package.specName } : {};
  }

  /** Reads and optimizes the given image and picks the free name in `images/`. */
  private async image(
    source: { file?: string; base64?: string; fileName?: string },
    p: Project,
  ): Promise<{
    file: string;
    data: Uint8Array;
    width: number;
    height: number;
    note: string;
  }> {
    let bytes: Uint8Array;
    let name: string;
    if (source.file !== undefined && source.base64 !== undefined) {
      throw new ToolError('invalid-image-source', 'provide `file` or `base64`, not both');
    }
    if (source.file !== undefined) {
      const read = await this.io.readSource(source.file);
      bytes = read.bytes;
      name = read.name;
    } else if (source.base64 !== undefined) {
      bytes = decodeBase64(source.base64);
      const format = detectFormat(bytes);
      name = pastedFileName(this.io.now(), extensionForMime(format ? MIME[format] : ''));
    } else {
      throw new ToolError(
        'invalid-image-source',
        "provide the image's `file` or `base64`",
      );
    }
    const fallback = pastedFileName(this.io.now(), 'png');
    const prepared = await prepareImage(
      bytes,
      safeFileName(source.fileName ?? name, fallback),
    );
    const taken = new Set([...this.io.takenImageFiles, ...this.imageFiles.keys()]);
    const file = uniqueImageFile(p, safeFileName(prepared.name, fallback), taken);
    const { original } = prepared;
    const note = prepared.optimized
      ? original.width !== prepared.width
        ? `optimized: ${original.width}×${original.height} → ${prepared.width}×${prepared.height}, WebP`
        : 'optimized: WebP'
      : 'original file';
    return {
      file,
      data: prepared.data,
      width: prepared.width,
      height: prepared.height,
      note,
    };
  }

  /** The model's `RefValue` of a reference in the agent's format (`measure_component` takes `values` this way). */
  storedRef(input: JsonValue, key: string): JsonValue {
    return this.rules(() => batchRefValue(this.annotationRefs(), input, key, this.p));
  }

  /** What the model's annotation and arrow rules need from the batch: its references, aliases and labels. */
  private annotationRefs(): AnnotationResolver {
    return {
      marking: (ref) => this.item(ref, 'm'),
      annotation: (ref, p) => this.item(ref, 'a', p),
      layer: (ref, p) => this.layer(ref, p),
      type: (ref, p) => this.type(ref, p),
      rowAlias: (name) => this.alias(name, 'row') as RowAliasTarget,
      aliasTaken: (name) => this.aliases.has(name),
      markingLabel: (p, id) => this.markingLabel(p, id),
    };
  }

  // -------------------------------------------------------------------------
  // Labels for the summary

  private markingLabel(p: Project, id: string): string {
    return this.refs(p).markingPath(id).join(' › ');
  }

  /**
   * Label of the newly created marking (`Container › Name`), the same as `markingLabel`'s, without building
   * the index: a marking with no parent and a code of its own (no other id starts the same) is labeled from its
   * 8-character code, which `shortCodeAfterAppend` derives from the version before in O(1); in the other cases it falls
   * back to `markingLabel` (which decides the name and code from the whole project).
   * `typeName` comes from `componentTypeName` (the same rule as `markingName`, with no catalog).
   */
  private createdMarkingLabel(
    before: Project,
    project: Project,
    marking: Marking,
    typeName: string | null,
    annotationId: string | null,
  ): string {
    if (marking.parentId !== null) return this.markingLabel(project, marking.id);
    const code = shortCodeAfterAppend(before, project, marking.id);
    const name =
      marking.name ?? this.unnamedName(before, project, typeName, annotationId, code);
    return [this.refs(project).imageLabelNoIndex(marking.containerId), name].join(' › ');
  }

  /** `<Type> "<label>" <code>` for an unnamed instance with a filled `labelField`, else `<Type> <code>`. */
  private unnamedName(
    before: Project,
    project: Project,
    typeName: string | null,
    annotationId: string | null,
    code: string,
  ): string {
    if (typeName === null) return `Marking ${code}`;
    // The annotation was appended last; anything else falls back to the type name alone.
    const last = project.annotations[project.annotations.length - 1];
    const label =
      last !== undefined && last.id === annotationId
        ? annotationInstanceLabel(project, last, before)
        : null;
    return label === null ? `${typeName} ${code}` : `${typeName} "${label}" ${code}`;
  }

  /**
   * Types with a component by `specialization/type`, built once per version of the
   * specializations and the catalog (`import_measured` creates one marking per node).
   */
  private componentTypeMap(
    p: Project,
    catalog: ComponentCatalog,
  ): ReadonlyMap<string, ComponentType> {
    const cached = this.componentTypes;
    if (cached?.specs === p.specializations && cached.catalog === catalog) {
      return cached.map;
    }
    const map = new Map<string, ComponentType>();
    for (const t of componentTypes(p, catalog)) {
      // The first one wins, like the `find` by specialization and type.
      const key = `${t.specId}/${t.typeId}`;
      if (!map.has(key)) map.set(key, t);
    }
    this.componentTypes = { specs: p.specializations, catalog, map };
    return map;
  }

  private annotationLabel(p: Project, id: string): string {
    return annotationLabelOf(this.annotationRefs(), p, id);
  }

  // -------------------------------------------------------------------------
  // Operations

  private async apply(op: Operation): Promise<Step> {
    const p = this.p;
    switch (op.op) {
      case 'set_platform_repo': {
        if (op.urlTemplate !== undefined) {
          throw new ToolError(
            'unknown-field',
            'the repository address comes from the specialization (`platforms[].repo`); the project only provides `localPath`',
          );
        }
        if (op.localPath === undefined) {
          throw new ToolError(
            'nothing-to-change',
            'provide `localPath` (or use remove_platform_repo)',
          );
        }
        const project = setPlatformRepo(p, op.platform, { localPath: op.localPath });
        const repo = project.platformRepos[op.platform];
        return {
          project,
          description: repo?.localPath
            ? `Set the local clone of platform "${op.platform}": localPath "${repo.localPath}"`
            : `Set the local clone of platform "${op.platform}": localPath removed`,
        };
      }
      case 'remove_platform_repo':
        return {
          project: removePlatformRepo(p, op.platform),
          description: `Remove the local clone of platform "${op.platform}"`,
        };
      case 'set_doc_repo': {
        if (op.localPath === undefined) {
          throw new ToolError(
            'nothing-to-change',
            'provide `localPath` (or use remove_doc_repo)',
          );
        }
        const project = setDocRepo(p, op.repo, { localPath: op.localPath });
        const repo = project.docRepos[op.repo];
        return {
          project,
          description: repo?.localPath
            ? `Set the local clone of the documents repository "${op.repo}": localPath "${repo.localPath}"`
            : `Set the local clone of the documents repository "${op.repo}": localPath removed`,
        };
      }
      case 'remove_doc_repo':
        return {
          project: removeDocRepo(p, op.repo),
          description: `Remove the local clone of the documents repository "${op.repo}"`,
        };
      case 'create_layer': {
        const id = crypto.randomUUID();
        const project = addLayer(p, {
          id,
          name: op.name,
          color: op.color ?? nextLayerColor(p),
          ...(op.icon === undefined
            ? {}
            : { icon: checkLayerIcon(p, this.catalog, op.icon) }),
        });
        return {
          project,
          description: `Create the layer "${op.name.trim()}"`,
          created: [{ kind: 'layer', id }],
        };
      }
      case 'update_layer': {
        const layer = this.layer(op.layer);
        let project = p;
        const changes: string[] = [];
        if (op.name !== undefined) {
          project = renameLayer(project, layer.id, op.name);
          changes.push(`name "${op.name.trim()}"`);
        }
        if (op.color !== undefined) {
          project = setLayerColor(project, layer.id, op.color);
          changes.push(`color ${op.color.toUpperCase()}`);
        }
        if (op.icon !== undefined) {
          // A specialization layer fails with `spec-layer` before the icon is looked up.
          const icon =
            op.icon === null || layer.spec !== null
              ? op.icon
              : checkLayerIcon(project, this.catalog, op.icon);
          project = setLayerIcon(project, layer.id, icon);
          changes.push(icon === null ? 'icon removed' : `icon ${iconText(icon)}`);
        }
        return {
          project,
          description: `Change the layer "${layer.name}": ${changes.join(', ') || 'nothing'}`,
        };
      }
      case 'move_layer': {
        // The order follows the creation order (stage #3180, decision 22): accepted, with its warning.
        const layer = this.layer(op.layer);
        return {
          project: p,
          description: `Keep the layer "${layer.name}" where it is (the order follows the creation order)`,
        };
      }
      case 'delete_layer': {
        const layer = this.layer(op.layer);
        const impact = layerDeletionImpact(p, layer.id);
        return {
          project: removeLayer(p, layer.id),
          description: `Delete the layer "${layer.name}" (${impact.annotations} annotation(s)${
            impact.brokenRefs > 0 ? `, ${impact.brokenRefs} broken reference(s)` : ''
          })`,
        };
      }
      case 'add_page':
        return this.addPageOp(op, p);
      case 'update_page':
        return this.updatePageOp(op, p);
      case 'delete_page':
        return this.deletePageOp(op, p);
      case 'move_to_page':
        return this.moveToPageOp(op, p);
      case 'add_perspective':
      case 'rename_perspective':
      case 'delete_perspective':
      case 'send_to_perspective':
      case 'remove_from_perspective':
      case 'move_in_perspective':
        return applyPerspectiveOp(op, p, this.perspectiveContext(p));
      case 'create_icon_pack':
      case 'update_icon_pack':
      case 'delete_icon_pack':
        return applyIconPackOp(op, p, this.io.iconPacks);
      case 'create_style':
      case 'update_style':
      case 'delete_style':
        return applyStyleOp(op, p, this.styleContext(p));
      case 'create_tag':
      case 'update_tag':
      case 'delete_tag':
        return applyTagOp(op, p, this.tagContext());
      case 'apply_specialization': {
        const loaded = await this.loadSpec({ file: op.file }, 'apply', p);
        const { spec } = loaded;
        const check = checkSpecApply(p, spec);
        if (check === 'update') {
          throw new ToolError(
            'spec-already-applied',
            `the specialization "${spec.id}" is already applied in a lower version: use update_specialization`,
          );
        }
        const project = applySpecialization(p, spec, this.specOptions(loaded));
        const layers = project.layers.slice(p.layers.length);
        const warnings = loaded.package?.warnings.length ?? 0;
        return {
          project,
          description: `Apply the specialization "${spec.name}" (${spec.id} v${spec.version}): layers ${layers
            .map((l) => `"${l.name}"`)
            .join(', ')}${
            loaded.package
              ? ` (library package${warnings > 0 ? `, ${warnings} validation warning(s)` : ''})`
              : ''
          }`,
          created: layers.map((l) => ({ kind: 'layer' as const, id: l.id })),
          ...this.packageStep(loaded, project),
        };
      }
      case 'update_specialization': {
        const loaded = await this.loadSpec(
          { file: op.file, builtin: op.builtin },
          'update',
          p,
        );
        const { spec } = loaded;
        const impact = loaded.impact!;
        const renameFrom = builtinRenameFrom(p, spec);
        const project = updateSpecialization(p, spec, {
          ...this.specOptions(loaded),
          ...(renameFrom === undefined ? {} : { renameFrom }),
        });
        const before = new Set(p.layers.map((l) => l.id));
        const added = project.layers.filter((l) => !before.has(l.id));
        const parts = updateSummary(impact);
        const warnings = loaded.package?.warnings.length ?? 0;
        if (warnings > 0) parts.push(`${warnings} library validation warning(s)`);
        return {
          project,
          description: `Update the specialization "${spec.id}" to v${spec.version}${
            parts.length > 0 ? ` (${parts.join('; ')})` : ''
          }`,
          created: added.map((l) => ({ kind: 'layer' as const, id: l.id })),
          ...this.packageStep(loaded, project),
        };
      }
      case 'remove_specialization': {
        if (!projectIndex(p).specializations.has(op.specId)) {
          throw new ToolError('not-found', `specialization not applied: ${op.specId}`);
        }
        const impact = specializationRemovalImpact(p, op.specId, op.mode);
        const layers = p.layers.filter((l) => l.spec?.specId === op.specId).length;
        const broken =
          impact.brokenRefs > 0 ? `, ${impact.brokenRefs} broken reference(s)` : '';
        return {
          project: removeSpecialization(p, op.specId, op.mode),
          description:
            op.mode === 'delete'
              ? `Remove the specialization "${op.specId}": delete ${layers} layer(s) and ${impact.annotations} annotation(s)${broken}`
              : `Remove the specialization "${op.specId}": ${layers} layer(s) and ${impact.annotations} annotation(s) become free-form${broken}`,
        };
      }
      case 'update_project':
        return this.updateProjectOp(op, p);
      case 'add_container':
        return this.addContainerOp(op, p);
      case 'add_image':
        return this.addContainerFromFile(op, p);
      case 'add_blank_image':
        return this.addContainerWithBackground(op, p);
      case 'update_container':
        return this.updateContainerOp(op, this.containerItem(op.container, p), p);
      case 'update_image':
        return this.updateContainerOp(op, this.containerItem(op.image, p), p);
      case 'replace_container':
        return this.replaceContainerOp(op, this.containerItem(op.container, p), p);
      case 'replace_image':
        return this.replaceContainerOp(op, this.containerItem(op.image, p), p);
      case 'arrange_containers':
        return this.arrangeContainersOp(op, p);
      case 'delete_container':
        return this.deleteContainerOp(this.containerItem(op.container, p), p);
      case 'delete_image':
        return this.deleteContainerOp(this.containerItem(op.image, p), p);
      case 'create_marking':
        return this.createMarkingOp(op);
      case 'wrap_items':
        return this.wrapItemsOp(op);
      case 'import_measured':
        return this.importMeasuredOp(op);
      case 'create_tree':
        return this.createTreeOp(op);
      case 'update_tree':
        return this.updateTreeOp(op);
      case 'import_format':
        return this.importFormatOp(op);
      case 'move_marking': {
        const id = this.item(op.marking, 'm');
        const before = siblingPosition(p, id);
        const label = this.markingLabel(p, id);
        if (before.index === op.index) {
          return {
            project: p,
            description: `The marking "${label}" is already at position ${op.index} among its ${before.count} siblings (in the batch state at this point): nothing changes`,
          };
        }
        return {
          project: reorderMarking(p, id, op.index),
          description: `Move the marking "${label}" to position ${op.index} among its ${before.count} siblings (0 = at the bottom)`,
        };
      }
      case 'fit_marking':
        return this.fitMarkingOp(op, p);
      case 'arrange_marking':
        return this.arrangeMarkingOp(op, p);
      case 'snap_to_anchor':
        return this.snapToAnchorOp(op, p);
      case 'update_marking': {
        const id = this.item(op.marking, 'm');
        this.requireNotArrow(id, 'update_arrow');
        const label = this.markingLabel(p, id);
        const { project, changes, notes } = this.rules(() =>
          updateBatchMarking(this.markingContext([]), p, id, op),
        );
        return {
          project,
          ...(notes.length > 0 ? { notes } : {}),
          description: `Change the marking "${label}": ${changes.join(', ') || 'nothing'}`,
        };
      }
      case 'delete_marking': {
        const id = this.item(op.marking, 'm');
        this.requireNotArrow(id, 'delete_arrow');
        const impact = markingDeletionImpact(p, id);
        return {
          project: removeMarking(p, id),
          description: `Delete the marking "${this.markingLabel(p, id)}" (${impact.descendants} descendant(s), ${impact.annotations} annotation(s)${
            impact.brokenRefs > 0 ? `, ${impact.brokenRefs} broken reference(s)` : ''
          })`,
        };
      }
      case 'create_arrow':
        return this.createArrowOp(op);
      case 'update_arrow':
        return this.updateArrowOp(op);
      case 'delete_arrow': {
        const id = this.item(op.arrow, 'm');
        this.requireArrow(id);
        const label = this.markingLabel(p, id);
        const impact = arrowDeletionImpact(p, id);
        return {
          project: removeArrow(p, id),
          description: `Delete the arrow "${label}" (${impact.annotations} annotation(s)${
            impact.brokenRefs > 0 ? `, ${impact.brokenRefs} broken reference(s)` : ''
          })`,
        };
      }
      case 'create_annotation':
        return this.createAnnotation(op);
      case 'update_annotation':
        return this.updateAnnotation(op);
      case 'delete_annotation': {
        const id = this.item(op.annotation, 'a');
        const impact = annotationDeletionImpact(p, id);
        return {
          project: removeAnnotation(p, id),
          description: `Delete the annotation ${this.annotationLabel(p, id)}${
            impact.annotations > 1
              ? ` (with ${impact.annotations - 1} linked annotation(s))`
              : ''
          }${impact.brokenRefs > 0 ? `, ${impact.brokenRefs} broken reference(s)` : ''}`,
        };
      }
    }
  }

  private checkMinSize<T>(
    minSize: { width: number; height: number } | null,
    what: string,
    run: () => T,
  ): T {
    return this.rules(() => guardMinSize(minSize, what, run));
  }

  /**
   * `create_marking`: the marking and, if requested, the typed annotation. When the type has a component
   * (in the catalog read when loading the project), the `rect` may be missing (the component's initial
   * size) and the `minSize` applies; the annotation is created as in the app's palette (`preview`), with the
   * `values` on top. `create_marking` takes only the position of a `rect` for a materialized marking: its size is the materialization's, laid out right after the step.
   */
  /** `update_project`: the project's drawing mode and reading direction. */
  /** `add_page`: a new page at the end of the tabs; `as` names it in the following operations. */
  private addPageOp(op: Extract<Operation, { op: 'add_page' }>, p: Project): Step {
    const id = crypto.randomUUID();
    const project = createPage(p, { id, name: op.name });
    return {
      project,
      description: `Add the page "${op.name.trim()}"`,
      created: [{ kind: 'page', id }],
    };
  }

  /** `update_page`: rename and/or move in the order of the tabs. */
  private updatePageOp(op: Extract<Operation, { op: 'update_page' }>, p: Project): Step {
    const page = this.page(op.page, p);
    let project = p;
    const changes: string[] = [];
    if (op.name !== undefined) {
      project = renamePage(project, page.id, op.name);
      changes.push(`name "${op.name.trim()}"`);
    }
    if (op.position !== undefined) {
      project = movePage(project, page.id, op.position);
      changes.push(`position ${op.position}`);
    }
    return {
      project,
      description: `Change the page "${page.name}": ${changes.join(', ') || 'nothing'}`,
    };
  }

  /**
   * `delete_page`: `move_to` moves the roots to another page, `discard` deletes the content with the page; a
   * page with content and neither fails with `page-not-empty` (the counts in `contents`).
   */
  private deletePageOp(op: Extract<Operation, { op: 'delete_page' }>, p: Project): Step {
    if (op.move_to !== undefined && op.discard === true) {
      throw new ToolError(
        'invalid-arguments',
        '`move_to` and `discard` are mutually exclusive: move the content to another page or delete it with the page',
      );
    }
    const page = this.page(op.page, p);
    if (p.pages.length === 1) throw new ModelError('page-last', page.id);
    const content = pageContent(p, page.id);
    if (op.move_to !== undefined) {
      const target = this.page(op.move_to, p);
      if (target.id === page.id) {
        throw new ToolError(
          'invalid-arguments',
          '`move_to` is the page being deleted: name another page',
        );
      }
      return {
        project: deletePage(p, page.id, { moveTo: target.id }),
        description: `Delete the page "${page.name}"; its ${content.roots} root(s) move to "${target.name}"`,
      };
    }
    const empty = content.containers + content.markings + content.arrows === 0;
    if (op.discard !== true && !empty) {
      throw new ModelError('page-not-empty', undefined, { contents: content });
    }
    return {
      project: deletePage(p, page.id, { discard: true }),
      description: empty
        ? `Delete the empty page "${page.name}"`
        : `Delete the page "${page.name}" and discard its content (${content.containers} container(s), ${content.markings} marking(s), ${content.arrows} arrow(s), ${content.annotations} annotation(s))`,
    };
  }

  /** `move_to_page`: the model's `moveRootsToPage`; an arrow that would cross comes back in the error's `arrows`. */
  private moveToPageOp(op: Extract<Operation, { op: 'move_to_page' }>, p: Project): Step {
    const page = this.page(op.page, p);
    const index = projectIndex(p);
    const ids = [...new Set(op.roots.map((text) => this.containerOrMarking(text).id))];
    for (const id of ids) {
      if (index.arrows.has(id)) throw new ModelError('not-root', id);
    }
    const project = moveRootsToPage(p, ids, page.id);
    const moving = ids.filter((id) => index.pageOf.get(id) !== page.id);
    return {
      project,
      description:
        moving.length === 0
          ? `Move to the page "${page.name}": nothing changes, the ${ids.length === 1 ? 'root is' : 'roots are'} already there`
          : `Move ${moving.length} ${moving.length === 1 ? 'root' : 'roots'} to the page "${page.name}"`,
    };
  }

  private updateProjectOp(
    op: Extract<Operation, { op: 'update_project' }>,
    p: Project,
  ): Step {
    let project = p;
    const changes: string[] = [];
    if (op.drawingMode !== undefined) {
      const mode = drawingModeMap(project, op.drawingMode);
      project = setProjectDrawingMode(project, mode);
      changes.push(
        mode === null || Object.keys(mode).length === 0
          ? 'drawing mode removed'
          : `drawing mode ${quoted(drawingModeText(mode))}`,
      );
    }
    if (op.direction !== undefined) {
      project = setProjectDirection(project, op.direction);
      changes.push(
        op.direction === null ? 'direction removed' : `direction ${quoted(op.direction)}`,
      );
    }
    return {
      project,
      description: `Change the project: ${changes.join(', ') || 'nothing'}`,
    };
  }

  /** `add_container` (with a file or background only) and the drawing mode it pins. */
  private async addContainerOp(
    op: Extract<Operation, { op: 'add_container' }>,
    p: Project,
  ): Promise<Step> {
    if (op.mirrorOf !== undefined) return this.addMirrorStep(op, op.mirrorOf, p);
    const step =
      op.file !== undefined || op.base64 !== undefined
        ? await this.addContainerFromFile(op, p)
        : this.addContainerWithBackground(op, p);
    const id = step.created?.find((c) => c.kind === 'i')?.id;
    if (id === undefined) return step;
    const settings = applyContainerSettings(step.project, id, {
      drawingMode: drawingModeMap(step.project, op.drawingMode ?? null),
      direction: op.direction,
      density: op.density,
    });
    let result: Step = {
      ...step,
      project: settings.project,
      description: `${step.description}${settings.changes.map((c) => `, ${c}`).join('')}`,
    };
    if (op.classes != null) {
      const classes = applyClassChoices(result.project, id, op.classes);
      result = {
        ...result,
        project: classes.project,
        description: `${result.description}${classes.changes.map((c) => `, ${c}`).join('')}`,
      };
    }
    if (op.variantOf != null) result = this.linkVariantStep(result, id, op.variantOf);
    return result;
  }

  /** `add_container` with `mirrorOf`: a mirror of the referenced container, beside it unless placed elsewhere. */
  private addMirrorStep(
    op: Extract<Operation, { op: 'add_container' }>,
    reference: string,
    p: Project,
  ): Step {
    refuseMirrorContent(op);
    const of = this.containerItem(reference, p);
    const beside = this.besideId(op, p);
    const id = crypto.randomUUID();
    const source = op.source === undefined ? undefined : toSource(op.source);
    const project = addMirror(p, {
      id,
      of,
      // Without `page` or `beside` the mirror stays on the original's page.
      ...(op.page === undefined && beside === undefined
        ? {}
        : this.containerPage(op, p, beside)),
      ...(beside === undefined ? {} : { beside }),
      ...(op.center === undefined ? {} : { center: op.center }),
      ...(op.name === undefined ? {} : { name: op.name }),
      ...(source === undefined ? {} : { source }),
    });
    const mirror = projectIndex(project).containers.get(id)!;
    const labels = this.refs(project);
    return {
      project,
      description: `Add the container "${labels.imageLabel(id)}" as a mirror of "${labels.imageLabel(mirror.mirrorOf!)}" (${mirror.width}×${mirror.height} px${
        source === undefined ? '' : `, ${sourceLabel(source)}`
      })`,
      created: [{ kind: 'i', id }],
    };
  }

  /** `variantOf` of `add_container`: links the new container to the referenced one. */
  private linkVariantStep(step: Step, id: string, reference: string): Step {
    const other = this.containerItem(reference, step.project);
    const linked = applyVariantLink(
      step.project,
      id,
      other,
      this.refs(step.project).imageLabel(other),
    );
    return {
      ...step,
      project: linked.project,
      description: `${step.description}, ${linked.change}`,
    };
  }

  /** `beside` of `add_container`: the id of the reference container; with `center` it is `invalid-arguments`. */
  private besideId(
    op: { readonly beside?: string; readonly center?: unknown },
    p: Project,
  ): string | undefined {
    return this.rules(() => resolveBeside(op, (ref) => this.containerItem(ref, p)));
  }

  /** Container with an image file: `add_container` with `file`/`base64` and the old `add_image`. */
  private async addContainerFromFile(
    op: Extract<Operation, { op: 'add_container' | 'add_image' }>,
    p: Project,
  ): Promise<Step> {
    if (
      op.op === 'add_container' &&
      (op.width !== undefined || op.height !== undefined || op.background !== undefined)
    ) {
      throw new ToolError(
        'invalid-arguments',
        'add_container is ambiguous: with `file`/`base64` the width and height come from the file; provide `file` or `base64`, or else `width`, `height` and `background`, never both groups',
      );
    }
    const beside = this.besideId(op, p);
    const pageArgs = this.containerPage(op, p, beside);
    const image = await this.image(op, p);
    const id = crypto.randomUUID();
    let project = addContainer(p, {
      id,
      file: image.file,
      width: image.width,
      height: image.height,
      ...(op.center ? { center: op.center } : {}),
      ...(beside !== undefined ? { beside } : {}),
      ...pageArgs,
    });
    if (op.name !== undefined) project = renameContainer(project, id, op.name);
    if (op.source !== undefined) {
      project = setImageSource(project, id, toSource(op.source));
    }
    return {
      project,
      description: `Add the container ${nameLabel(op.name)}with the image ${image.file} (${image.width}×${image.height} px, ${image.note}${
        op.source ? `, ${sourceLabel(toSource(op.source))}` : ''
      })`,
      created: [{ kind: 'i', id }],
      imageFiles: [[image.file, image.data]],
    };
  }

  /** Background-only container: `add_container` without a file and the old `add_blank_image`. */
  private addContainerWithBackground(
    op: Extract<Operation, { op: 'add_container' | 'add_blank_image' }>,
    p: Project,
  ): Step {
    if (op.op === 'add_container') checkBackgroundInput(p, op.background);
    const { project, id, size } = this.rules(() =>
      addBatchBackgroundContainer(p, op, () => {
        const beside = this.besideId(op, p);
        return {
          ...(beside !== undefined ? { beside } : {}),
          ...this.containerPage(op, p, beside),
        };
      }),
    );
    return {
      project,
      description: `Add the container "${this.refs(project).imageLabel(id)}" (${size.width}×${size.height} px, background ${backgroundText(size.background)}${
        op.source ? `, ${sourceLabel(toSource(op.source))}` : ''
      })`,
      created: [{ kind: 'i', id }],
    };
  }

  /** `update_container` and the old `update_image`. */
  private updateContainerOp(
    op: Extract<Operation, { op: 'update_container' | 'update_image' }>,
    id: string,
    p: Project,
  ): Step {
    refuseMirrorChange(op);
    let project = p;
    const changes: string[] = [];
    if (op.locked === false) {
      project = setImageLocked(project, id, false);
      changes.push('unlock');
    }
    if (op.name !== undefined) {
      project = renameContainer(project, id, op.name);
      changes.push(`name ${quoted(projectIndex(project).containers.get(id)!.name)}`);
    }
    if (op.source !== undefined) {
      project = setImageSource(project, id, toSource(op.source));
      changes.push(sourceLabel(projectIndex(project).containers.get(id)!.source));
    }
    if (op.x !== undefined || op.y !== undefined || op.scale !== undefined) {
      const { placement } = projectIndex(project).containers.get(id)!;
      const next = {
        x: op.x ?? placement.x,
        y: op.y ?? placement.y,
        scale: op.scale ?? placement.scale,
      };
      project = setContainerPlacement(project, id, next);
      // The value `setContainerPlacement` stores: the same pure function, free of floating-point noise
      // (if it ever adjusts the placement after snapping, this text has to follow it).
      const saved = snapPlacement(next);
      changes.push(`position (${saved.x}, ${saved.y}) scale ${saved.scale}`);
    }
    if (op.markingColor !== undefined) {
      project = setContainerMarkingColor(project, id, op.markingColor);
      changes.push(`marking color ${op.markingColor ?? 'theme'}`);
    }
    if (op.markingsLocked !== undefined) {
      project = setImageMarkingsLocked(project, id, op.markingsLocked);
      changes.push(
        op.markingsLocked ? 'lock all the markings' : 'unlock all the markings',
      );
    }
    if (
      op.background !== undefined ||
      op.width !== undefined ||
      op.height !== undefined
    ) {
      // Only a container without a file: with a file the model refuses with `container-has-file`.
      if (isBackgroundContainer(projectIndex(project).containers.get(id)!)) {
        checkBackgroundInput(project, op.background);
      }
      project = setBackgroundContainer(project, id, {
        ...(op.background !== undefined ? { background: op.background } : {}),
        ...(op.width !== undefined ? { width: op.width } : {}),
        ...(op.height !== undefined ? { height: op.height } : {}),
      });
      const container = projectIndex(project).containers.get(id)!;
      changes.push(
        `size ${container.width}×${container.height} px, background ${container.background === null ? 'none' : backgroundText(container.background)}`,
      );
    }
    if (op.drawingMode !== undefined) {
      const mode = drawingModeMap(project, op.drawingMode);
      project = setContainerDrawingMode(project, id, mode);
      changes.push(
        mode === null || Object.keys(mode).length === 0
          ? 'project drawing mode'
          : `drawing mode ${quoted(drawingModeText(mode))}`,
      );
    }
    if (op.direction !== undefined) {
      project = setContainerDirection(project, id, op.direction);
      changes.push(
        op.direction === null ? 'project direction' : `direction ${quoted(op.direction)}`,
      );
    }
    if (op.density !== undefined) {
      project = setContainerDensity(project, id, op.density);
      changes.push(op.density === null ? 'density 1x' : `density ${op.density}x`);
    }
    if (op.classes !== undefined) {
      const classes = applyClassChoices(project, id, op.classes);
      project = classes.project;
      changes.push(...classes.changes);
    }
    if (op.variantOf !== undefined) {
      const linked = this.variantOfChange(project, id, op.variantOf);
      project = linked.project;
      changes.push(linked.change);
    }
    if (op.locked === true) {
      project = setImageLocked(project, id, true);
      changes.push('lock');
    }
    return {
      project,
      description: `Change the container "${this.refs(p).imageLabel(id)}": ${changes.join(', ') || 'nothing'}`,
    };
  }

  /** `variantOf` of `update_container`: a reference links, `null` leaves the group. */
  private variantOfChange(
    p: Project,
    id: string,
    variantOf: string | null,
  ): { project: Project; change: string } {
    if (variantOf === null) return applyVariantUnlink(p, id);
    const other = this.containerItem(variantOf, p);
    return applyVariantLink(p, id, other, this.refs(p).imageLabel(other));
  }

  /** `replace_container` and the old `replace_image`: replaces the container's image file. */
  private async replaceContainerOp(
    op: Extract<Operation, { op: 'replace_container' | 'replace_image' }>,
    id: string,
    p: Project,
  ): Promise<Step> {
    const image = await this.image(op, p);
    let project = replaceContainer(
      p,
      id,
      { file: image.file, width: image.width, height: image.height },
      {
        confirmAspectChange: op.confirmAspectChange === true,
        minSizeOf: (markingId) =>
          componentMinSize(p, this.catalog, markingId, undefined, this.people),
        minSizeAt: (markingId, density) =>
          componentMinSize(p, this.catalog, markingId, density, this.people),
      },
    );
    if (op.source !== undefined) {
      project = setImageSource(project, id, toSource(op.source));
    }
    const old = projectIndex(p).containers.get(id)!;
    const before = effectiveDensity(p, id);
    const after = effectiveDensity(project, id);
    const density = before === after ? '' : `, density ${before}x → ${after}x`;
    return {
      project,
      description: `Replace the image of the container "${this.refs(p).imageLabel(id)}": ${old.file} → ${image.file} (${image.width}×${image.height} px, ${image.note}${density})`,
      imageFiles: [[image.file, image.data]],
    };
  }

  /** The minimum of any marking of `p` that draws a component (`null` for a plain one), for the settle (stage #2210). */
  private minSizeOf(p: Project): (markingId: string) => Size | null {
    return (markingId) =>
      componentMinSize(p, this.catalog, markingId, undefined, this.people);
  }

  /**
   * `fit_marking`: Fit to materialization (decision 20 of #3136): lays out the tree of the marking (the app's button),
   * writing the empty `$field` values. `not-fittable` for an observation marking; a lock does not stop it. The summary
   * gives the rectangle before and after.
   */
  private fitMarkingOp(op: Extract<Operation, { op: 'fit_marking' }>, p: Project): Step {
    const id = this.item(op.marking, 'm');
    const label = this.markingLabel(p, id);
    const before = projectIndex(p).markings.get(id)?.rect;
    if (before === undefined) throw new ModelError('not-found', id);
    const { project, warnings } = fitToMaterialization(
      p,
      this.catalog,
      id,
      this.measurer,
      {
        minSizeOf: (markingId) =>
          componentMinSize(p, this.catalog, markingId, undefined, this.people),
      },
      this.people,
    );
    const notes = warnings.map((w) => w.text);
    const rectText = (r: Rect): string => `${r.width}×${r.height} px at (${r.x}, ${r.y})`;
    if (project === p) {
      return {
        project,
        ...(notes.length > 0 ? { notes } : {}),
        description: `The marking "${label}" is already the size of its materialization (${rectText(before)}): nothing changes`,
      };
    }
    const after = projectIndex(project).markings.get(id)!.rect;
    return {
      project,
      ...(notes.length > 0 ? { notes } : {}),
      description: `Fit the marking "${label}" to its materialization: ${rectText(before)} → ${rectText(after)}`,
    };
  }

  /**
   * `arrange_marking`: an accepted no-op (decision 4 of #3136). The layout is continuous: every operation leaves the
   * trees it touched at their materialization, so Arrange is no longer needed (`fit_marking` fixes an old project).
   * The warning goes to the report's `deprecations`.
   */
  private arrangeMarkingOp(
    op: Extract<Operation, { op: 'arrange_marking' }>,
    p: Project,
  ): Step {
    const id = this.item(op.marking, 'm');
    this.requireNotArrow(id, 'update_arrow');
    if (!projectIndex(p).markings.has(id)) throw new ModelError('not-found', id);
    return {
      project: p,
      description: `The marking "${this.markingLabel(p, id)}" is already arranged: nothing changes, the layout is continuous`,
    };
  }

  /**
   * `snap_to_anchor`: the model's `snapToAnchor` (the same as the app's Snap), with the
   * marking's component defaults. The summary gives the rectangle before and after; the "clamped inside the
   * container" warning goes to `warnings`.
   */
  private snapToAnchorOp(
    op: Extract<Operation, { op: 'snap_to_anchor' }>,
    p: Project,
  ): Step {
    const id = this.item(op.marking, 'm');
    this.requireNotArrow(id, 'update_arrow');
    const label = this.markingLabel(p, id);
    const before = projectIndex(p).markings.get(id)?.rect;
    if (before === undefined) throw new ModelError('not-found', id);
    const { project, warnings } = snapToAnchor(p, id, {
      defaults: markingAnchorDefaults(p, this.catalog),
    });
    const notes = warnings.map((w) => w.text);
    const rectText = (r: Rect): string => `${r.width}×${r.height} px at (${r.x}, ${r.y})`;
    if (project === p) {
      return {
        project,
        description: `The marking "${label}" is already snapped to the anchor (${rectText(before)}): nothing changes`,
      };
    }
    const after = projectIndex(project).markings.get(id)!.rect;
    return {
      project,
      ...(notes.length > 0 ? { notes } : {}),
      description: `Snap the marking "${label}" to the anchor: ${rectText(before)} → ${rectText(after)}`,
    };
  }

  /** `arrange_containers` (stage #4002, decision 35): the pure `arrangeContainers`, which moves nothing unless asked. */
  private arrangeContainersOp(
    op: Extract<Operation, { op: 'arrange_containers' }>,
    p: Project,
  ): Step {
    const ids = op.containers.map((text) => this.containerItem(text, p));
    const pageId = op.page === undefined ? undefined : this.page(op.page, p).id;
    const project = arrangeContainers(p, {
      containers: ids,
      columns: op.columns,
      ...(op.gap === undefined ? {} : { gap: op.gap }),
      ...(op.origin === undefined ? {} : { origin: op.origin }),
      ...(pageId === undefined ? {} : { pageId }),
    });
    return {
      project,
      description: `Arrange ${ids.length} container(s) in ${op.columns} column(s)${op.gap === undefined ? '' : `, gap ${op.gap}`}`,
    };
  }

  /** `delete_container` and the old `delete_image`. */
  private deleteContainerOp(id: string, p: Project): Step {
    const impact = containerDeletionImpact(p, id);
    return {
      project: removeContainer(p, id),
      description: `Delete the container "${this.refs(p).imageLabel(id)}" (${impact.markings} marking(s), ${impact.annotations} annotation(s)${
        impact.mirrors === 0
          ? ''
          : `, ${impact.mirrors} mirror(s) with ${impact.mirrorMarkings} marking(s)`
      })`,
    };
  }

  /** The id is an arrow's (arrows share the markings' id space). */
  private requireArrow(id: string): void {
    if (!projectIndex(this.p).arrows.has(id)) {
      throw new ToolError('wrong-kind', 'the reference is not to an arrow', {
        hint: 'use the id or the reference of an arrow (`arrows` of get_marking)',
      });
    }
  }

  /** The id is an arrow's in a marking tool: a friendly error pointing to the right tool. */
  private requireNotArrow(id: string, tool: 'update_arrow' | 'delete_arrow'): void {
    this.rules(() => refuseArrowAsMarking(this.p, id, tool));
  }

  private createArrowOp(op: Extract<Operation, { op: 'create_arrow' }>): Step {
    const { project, id, from, to } = this.rules(() =>
      createBatchArrow(this.annotationRefs(), this.p, op),
    );
    return {
      project,
      description: `Create the arrow "${this.markingLabel(project, from)}" → "${this.markingLabel(project, to)}" (${projectIndex(project).arrows.get(id)!.style})`,
      created: [{ kind: 'm', id }],
    };
  }

  private updateArrowOp(op: Extract<Operation, { op: 'update_arrow' }>): Step {
    this.rules(() => refuseArrowPoints(op));
    const id = this.item(op.arrow, 'm');
    this.requireArrow(id);
    let project = this.p;
    const label = this.markingLabel(project, id);
    const changes: string[] = [];
    if (op.locked === false) {
      project = setArrowLocked(project, id, false);
      changes.push('unlock');
    }
    if (op.name !== undefined) {
      project = setArrowName(project, id, op.name);
      changes.push(`name ${quoted(projectIndex(project).arrows.get(id)!.name)}`);
    }
    if (op.style !== undefined) {
      project = setArrowStyle(project, id, op.style);
      changes.push(`style ${op.style}`);
    }
    if (op.locked === true) {
      project = setArrowLocked(project, id, true);
      changes.push('lock');
    }
    // The proposal only carries the creation and removal of an arrow: the name, style and lock of an arrow that
    // already exists in the project belong to the person and do not become a change.
    const existing = (this.io.diskProject ?? this.loaded.project).arrows.some(
      (a) => a.id === id,
    );
    return {
      project,
      description: `Change the arrow "${label}": ${changes.join(', ') || 'nothing'}`,
      ...(existing && changes.length > 0
        ? {
            notes: [
              "the proposal only carries the creation and removal of arrows: a change of name, style or lock of an arrow that already exists is not included in the proposal (it applies in this batch's preview and to an arrow created in it)",
            ],
          }
        : {}),
    };
  }

  private nearTarget(text: string): FloatingNearTarget {
    return this.rules(() => resolveNearTarget(this.refContext(), this.p, text));
  }

  private containerOrMarking(text: string): FloatingNearTarget {
    return this.rules(() => resolveContainerOrMarking(this.refContext(), this.p, text));
  }

  /**
   * `wrap_items`: the model's `wrapItems` (the same as the app's Wrap), with a new id and an optional
   * name and source. Notes and arrows do not go in (warning); if nothing goes in, `invalid-parent`.
   */
  private wrapItemsOp(op: Extract<Operation, { op: 'wrap_items' }>): Step {
    const p = this.p;
    const index = projectIndex(p);
    const refs = new Map<string, ItemRef>();
    for (const text of op.items) {
      const target = this.containerOrMarking(text);
      const kind =
        target.kind === 'container'
          ? 'image'
          : index.arrows.has(target.id)
            ? 'arrow'
            : 'marking';
      refs.set(`${kind}:${target.id}`, { kind, id: target.id });
    }
    const items = [...refs.values()];
    const entering = items.filter((item) => canWrapItems(p, [item]));
    requireSinglePage(
      p,
      entering.map((item) => item.id),
    );
    if (entering.length === 0) {
      throw new ModelError(
        'invalid-parent',
        'nothing to wrap: notes (floating) and arrows do not go in; provide at least one non-floating marking or a container',
      );
    }
    const ignored = items.length - entering.length;
    const markingId = crypto.randomUUID();
    let project = wrapItems(p, { id: markingId, items });
    if (op.name !== undefined) project = renameMarking(project, markingId, op.name);
    if (op.source !== undefined) {
      project = setMarkingSource(project, markingId, toSource(op.source));
    }
    const { rect } = projectIndex(project).markings.get(markingId)!;
    return {
      project,
      ...(ignored > 0
        ? {
            notes: [
              `${ignored} item(s) ignored: notes (floating) and arrows do not go into a parent marking`,
            ],
          }
        : {}),
      description: `Wrap ${entering.length} ${entering.length === 1 ? 'item' : 'items'} in a new marking "${this.markingLabel(project, markingId)}" (x ${rect.x}, y ${rect.y}, ${rect.width}×${rect.height}${
        op.source ? `, ${sourceLabel(toSource(op.source))}` : ''
      })`,
      created: [{ kind: 'm', id: markingId }],
    };
  }

  /**
   * Creates a marking per typed node of the measured tree, each one through `create_marking` (without `inside`, the creation rule
   * gives the parent from the geometry, never the tree). A node that cannot be created (minimum size, for example)
   * becomes a warning and the others carry on; the CF10 drawing proof looks at what the batch created.
   */
  private async importMeasuredOp(
    op: Extract<Operation, { op: 'import_measured' }>,
  ): Promise<Step> {
    const tree = await measuredTree(op, this.io);
    const plan = planMeasured(this.p, op, tree);
    this.containerItem(op.container);
    const notes = [...plan.warnings];
    const created: { kind: CreatedKind; id: string }[] = [];
    const rowAliases: RowAliases = [];
    let project = this.p;
    for (const marking of plan.markings) {
      try {
        this.p = project;
        const step = this.createMarkingOp({
          op: 'create_marking',
          container: op.container,
          rect: marking.rect,
          annotation: {
            type: `${marking.specId}/${marking.typeId}`,
            values: marking.values as CreateMarkingValues,
          },
        });
        project = step.project;
        created.push(...(step.created ?? []));
        rowAliases.push(...(step.rowAliases ?? []));
        notes.push(...(step.notes ?? []));
      } catch (error) {
        if (!(error instanceof ToolError || error instanceof ModelError)) throw error;
        notes.push(`${marking.path}: not created (${error.message})`);
      }
    }
    const made = created.filter((c) => c.kind === 'm').length;
    return {
      project,
      notes,
      created,
      rowAliases,
      description: `Import measured layout "${op.system}": ${made} marking(s) created${
        plan.markings.length > made ? `, ${plan.markings.length - made} not created` : ''
      }`,
    };
  }

  /**
   * `create_tree` (stage #3590, decisions 7 to 14): the whole tree as the model creates it (`createBatchTreeSteps`), with
   * the batch's references and aliases. Every problem of the tree is one error of the batch, by node, and a tree with a
   * problem creates nothing; its aliases become unavailable for the following operations, like a failed operation's.
   */
  private async createTreeOp(op: CreateTreeOp): Promise<Step> {
    const rowAliases = this.definingRowAliases();
    const guard = this.treeGuard(rowAliases, op.tree);
    try {
      requireTreePlace(op);
      const tree = await measuredTree(op, this.io);
      guard.read(tree);
      return await this.growTree(op, tree, rowAliases);
    } catch (error) {
      return guard.failed(error);
    }
  }

  /**
   * `update_tree` (#3609, decisions 6 to 19): the edited tree applied to the subtree it was read from
   * (`updateBatchTreeSteps`), with the batch's references and aliases. As the creation: every problem is one error of the
   * batch, by node, a tree with a problem changes nothing, and its aliases become unavailable for the following operations.
   */
  private async updateTreeOp(op: UpdateTreeOp): Promise<Step> {
    const rowAliases = this.definingRowAliases();
    const guard = this.treeGuard(rowAliases, op.tree);
    try {
      const tree = await measuredTree(op, this.io);
      guard.read(tree);
      this.takeTreeBudget(countTreeNodes(tree));
      const before = this.p;
      const rootId = this.item(op.marking, 'm', before);
      const outcome = await this.driveTree(
        updateBatchTreeSteps(this.treeContext(rowAliases), before, {
          marking: op.marking,
          tree,
        }),
      );
      if (!outcome.ok) throw this.treeFailure(outcome.problems, outcome.omitted, op.op);
      return this.updateStep(rootId, outcome, rowAliases);
    } catch (error) {
      return guard.failed(error);
    }
  }

  /**
   * What a tree operation needs to fail cleanly: the tree as far as it could be read, the batch's budget of nodes and
   * the row aliases as they were. `failed` gives them back (a tree that changes nothing leaves the budget as it found it,
   * and its declared aliases become unavailable, like a failed operation's) and rethrows the error.
   */
  private treeGuard(rowAliases: RowAliases, inline: unknown) {
    const index = this.current;
    const budget = this.treeNodes;
    let tree: unknown = inline;
    return {
      read: (read: unknown) => void (tree = read),
      failed: (error: unknown): never => {
        if (isCancelled(error)) throw error;
        this.treeNodes = budget;
        const names = [...declaredAliases(tree), ...rowAliases.map(([name]) => name)];
        for (const [name] of rowAliases) this.aliases.delete(name);
        for (const name of names) {
          if (!this.aliases.has(name)) this.failedAliases.set(name, index);
        }
        throw error;
      },
    };
  }

  /** The row aliases of a tree join the batch's at once: a later node of the tree can cite an earlier one's. */
  private definingRowAliases(): RowAliases {
    const rowAliases: RowAliases = [];
    rowAliases.push = (...items) => {
      for (const [name, target] of items) this.aliases.set(name, target);
      return Array.prototype.push.apply(rowAliases, items);
    };
    return rowAliases;
  }

  private async growTree(
    op: CreateTreeOp,
    tree: unknown,
    rowAliases: RowAliases,
  ): Promise<Step> {
    this.containerOrInside(op);
    this.takeTreeBudget(countTreeNodes(tree));
    const atNote = this.ignoredAt(op);
    const outcome = await this.driveTree(
      createBatchTreeSteps(this.treeContext(rowAliases), this.p, {
        container: op.container,
        inside: op.inside,
        at: op.at,
        tree,
      }),
    );
    if (!outcome.ok) throw this.treeFailure(outcome.problems, outcome.omitted, op.op);
    return this.treeStep(op, outcome, atNote, rowAliases);
  }

  /** The place of the root must resolve (a container or a marking); its errors are the operation's, without a node. */
  private containerOrInside(op: CreateTreeOp): void {
    if (op.container !== undefined) this.containerItem(op.container);
    else this.item(op.inside!, 'm');
  }

  /** The trees of the batch have a sum limit; this tree's nodes count once it is within it. */
  private takeTreeBudget(count: number): void {
    checkBatchBudget(count, this.treeNodes, this.io.maxTreeNodes ?? MAX_BATCH_TREE_NODES);
    this.treeNodes += count;
  }

  /** The warning of an `at` given to a root `inside` a component with a slot: the slot's layout decides. */
  private ignoredAt(op: CreateTreeOp): string | null {
    if (op.at === undefined || op.inside === undefined) return null;
    const id = this.item(op.inside, 'm');
    if (natureOf(this.p, id) === 'observation') return null;
    if (
      !hasComponentSlot(this.p, this.catalog, id, this.measurer, undefined, this.people)
    )
      return null;
    return ignoredAtNote(this.markingLabel(this.p, id));
  }

  /** Runs the model's creation to its end, giving the event loop back and honoring a cancellation between the nodes. */
  private async driveTree<T extends TreeOutcome | TreeUpdateOutcome>(
    steps: Generator<unknown, T, undefined>,
  ): Promise<T> {
    for (let next = steps.next(); ; next = steps.next()) {
      if (next.done === true) return next.value;
      await checkpoint(this.io.signal);
    }
  }

  /**
   * What the tree creation needs from the batch: the `create_marking` context, the batch's alias table and the
   * caller's own errors (a reference or an alias that does not resolve) as problems of the node. A node's marking is
   * not in `this.p` yet when its children are created, so the tree's own ids resolve without looking there.
   */
  private treeContext(rowAliases: RowAliases): TreeContext {
    const base = this.markingContext(rowAliases);
    const made = new Set<string>();
    return {
      ...base,
      refs: {
        ...base.refs,
        marking: (ref) => (made.has(ref) ? ref : base.refs.marking(ref)),
      },
      created: (markingId) => void made.add(markingId),
      aliases: {
        taken: (name) => this.aliases.has(name) || this.failedAliases.has(name),
        define: (name, kind, id) =>
          this.aliases.set(name, { kind: kind === 'marking' ? 'm' : 'a', id }),
        forget: (name) => void this.aliases.delete(name),
      },
      foreign: (error) =>
        error instanceof ToolError
          ? { code: error.code, message: error.message, details: error.details }
          : null,
    };
  }

  /** One error of the batch per problem of the tree, the way each would be reported for `create_marking`. */
  private treeFailure(
    problems: readonly TreeProblem[],
    omitted: number,
    op: 'create_tree' | 'update_tree',
  ): TreeFailure {
    const index = this.current;
    const errors = problems.map((problem) => this.treeProblemError(index, problem, op));
    if (omitted > 0) {
      const last = errors[errors.length - 1];
      if (last !== undefined) errors[errors.length - 1] = { ...last, omitted };
    }
    return new TreeFailure(errors);
  }

  private treeProblemError(
    index: number,
    problem: TreeProblem,
    op: 'create_tree' | 'update_tree',
  ): OperationError {
    const { cause, node } = problem;
    const placed = node === undefined ? {} : { node };
    if (cause instanceof BatchRuleError) {
      return {
        index,
        op,
        ...placed,
        code: cause.code,
        message: cause.message,
        ...cause.details,
      };
    }
    if (cause instanceof ModelError || cause instanceof ToolError) {
      return { ...this.describeError(index, op, cause), ...placed };
    }
    return {
      index,
      op,
      ...placed,
      code: problem.code,
      message: problem.message,
      ...problem.details,
    };
  }

  /**
   * The root's label for the summary: where it is (its container, or the marking that holds it) and its name, or the
   * type's name when it has none: the same on every run of the batch (a short code is born with the ids).
   */
  private treeRootLabel(project: Project, root: CreatedTreeNode): string {
    const { marking } = root;
    const name = marking.name ?? root.componentName ?? 'Marking';
    const place =
      marking.parentId === null
        ? this.refs(project).imageLabelNoIndex(marking.containerId)
        : this.markingLabel(project, marking.parentId);
    return `${place} › ${name}`;
  }

  /** The step of a tree created: one line, the items with their aliases and nodes, and the notes of each node. */
  private treeStep(
    op: CreateTreeOp,
    outcome: Extract<TreeOutcome, { ok: true }>,
    atNote: string | null,
    rowAliases: RowAliases,
  ): Step {
    const { project, created } = outcome;
    const root = created[0]!;
    const label = this.treeRootLabel(project, root);
    const levels = levelsOf(created.map((made) => made.node));
    return {
      project,
      ...treeStepParts(
        created,
        atNote === null ? [] : [{ node: root.node, message: atNote }],
      ),
      description: `Create the tree "${label}" (${created.length} instance${created.length === 1 ? '' : 's'}, ${levels} level${levels === 1 ? '' : 's'})`,
      rowAliases,
    };
  }

  /**
   * The step of a tree updated: one line with the counts, the instances the nodes without `ref` created (as a creation
   * reports them) and the record of what was updated and removed, which the report's `treeUpdates` carries.
   */
  private updateStep(
    rootId: string,
    outcome: Extract<TreeUpdateOutcome, { ok: true }>,
    rowAliases: RowAliases,
  ): Step {
    const { project, created, updated, removed, unchanged } = outcome;
    const label = this.updatedRootLabel(project, rootId);
    return {
      project,
      ...treeStepParts(created, []),
      description: `Update the tree "${label}" (${updated.length} updated, ${created.length} created, ${removed.length} removed, ${unchanged} unchanged)`,
      rowAliases,
      treeUpdate: { root: rootId, updated, removed, unchanged },
    };
  }

  /** The label of the updated root for the summary: where it is and its name, or its type's name when it has none. */
  private updatedRootLabel(project: Project, rootId: string): string {
    const marking = projectIndex(project).markings.get(rootId)!;
    const typed = (projectIndex(project).annotationsByMarking.get(rootId) ?? []).find(
      (annotation) => annotation.type !== null,
    );
    const name =
      marking.name ??
      (typed?.type == null ? null : componentTypeName(project, typed.type)) ??
      'Marking';
    const place =
      marking.parentId === null
        ? this.refs(project).imageLabelNoIndex(marking.containerId)
        : this.markingLabel(project, marking.parentId);
    return `${place} › ${name}`;
  }

  /** The plugin text: a file the batch itself brings (a specialization applied in it) or the project's copy. */
  private readonly readPlugin: PluginReader = async (path) => {
    const staged = this.packageFiles.get(path);
    if (staged !== undefined) return new TextDecoder().decode(staged);
    return (await this.io.readProjectText?.(path)) ?? null;
  };

  /**
   * `import_format`: `parse` runs on the projection of the project as it is at this step, and the
   * operations it returns (already checked) are applied inside the step, with aliases of their own.
   * The step is atomic: a failure leaves the project as the step found it.
   */
  private async importFormatOp(
    op: Extract<Operation, { op: 'import_format' }>,
  ): Promise<Step> {
    const found = findFileFormat(this.p, op.format);
    const notes: string[] = [];
    const target = this.formatTarget(op, found, notes);
    const text = await importText(op, found.format.extension, this.io);
    const input = formatProjection(
      { ...this.loaded, project: this.p, catalog: this.catalog },
      found,
      target,
      true,
    );
    const result = await parseFormat(found, text, input, this.readPlugin);
    const applied = this.applyPluginResult(
      {
        // Parsed by the operations' schema: the plugin's values are the right types before the model reads them.
        operations: pluginOperations(
          result.operations,
        ) as unknown as FormatResult['operations'],
        warnings: result.warnings,
      },
      op.page,
    );
    const made = (kind: CreatedKind) =>
      applied.created.filter((c) => c.kind === kind).length;
    const into =
      target.marking === undefined
        ? ''
        : ` into "${this.markingLabel(this.p, target.marking)}"`;
    return {
      project: applied.project,
      notes: [...notes, ...applied.notes],
      created: applied.created,
      imported: {
        format: found.ref,
        updated: applied.updated,
        warnings: result.warnings ?? [],
        ...(target.marking === undefined ? {} : { marking: target.marking }),
      },
      description: `Import ${found.ref} (${found.format.name})${into}: ${made('i')} container(s), ${made('m')} marking(s) and ${made('a')} annotation(s) created, ${applied.updated.length} updated`,
    };
  }

  /**
   * The target of an `import_format`: the container of a format with scope `container` (optional: without it `parse`
   * creates one) or the marking of one with scope `marking` (optional too: without it `parse` creates what it reads).
   * An argument the scope does not use is ignored with a note.
   */
  private formatTarget(
    op: Extract<Operation, { op: 'import_format' }>,
    found: FoundFormat,
    notes: string[],
  ): FormatTarget {
    const scope: FileFormatScope = found.format.scope ?? 'project';
    if (op.marking !== undefined && scope !== 'marking') {
      notes.push(`\`marking\` was ignored: ${found.ref} has scope ${scope}`);
    }
    if (scope === 'container') {
      return op.container === undefined
        ? {}
        : { container: this.containerItem(op.container) };
    }
    if (op.container !== undefined) {
      notes.push(`\`container\` was ignored: ${op.format} has scope ${scope}`);
    }
    return scope === 'marking' && op.marking !== undefined
      ? { marking: this.markingTarget(op.marking) }
      : {};
  }

  /** A marking by reference, code, id, alias or a name only one marking has (the rules of `export_format`); an arrow is `wrong-kind`. */
  private markingTarget(text: string): string {
    if (text.trim().startsWith('$')) return this.item(text, 'm');
    return this.rules(() => findMarking(this.refs(), text).id);
  }

  /**
   * Applies the plugin's operations through the model's `applyFormatResult` (the plugin cites the references of
   * its input and the aliases it created, never the batch's). A refused operation fails the whole step with
   * the batch error at `operations[i].result[j]`; the project stays as the step found it.
   */
  private applyPluginResult(
    result: FormatResult,
    page: string | undefined,
  ): {
    project: Project;
    created: { kind: CreatedKind; id: string }[];
    updated: { kind: CreatedKind; id: string }[];
    notes: string[];
  } {
    const outcome = applyFormatResult(this.p, result, {
      input: { project: { name: this.loaded.location.name } },
      catalog: this.catalog,
      measure: this.measurer,
      people: this.people,
      page,
      labels: {
        markingLabel: (p, id) => this.markingLabel(p, id),
        containerLabel: (p, id) => this.refs(p).imageLabel(id),
      },
    });
    if (!outcome.ok) throw this.refusedByModel(outcome.error);
    for (const cleared of outcome.rolesCleared) {
      const { annotationId, role, roleName, message } = cleared;
      this.rolesCleared.push({
        index: this.current,
        annotationId,
        role,
        roleName,
        message,
      });
    }
    return {
      project: outcome.project,
      created: [...outcome.created],
      updated: [...outcome.updated],
      notes: [...outcome.notes],
    };
  }

  /** The error of operation `j` of the result as the step's error: the model's own code, at `operations[i].result[j]`. */
  private refusedByModel(failure: FormatApplyError): ToolError {
    const { cause, op, index: j } = failure;
    const path = `operations[${this.current}].result[${j}]`;
    if (!(
      cause instanceof ToolError ||
      cause instanceof ModelError ||
      cause instanceof BatchRuleError
    )) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      return new ToolError(
        'plugin-output-invalid',
        `${path}: a value of the plugin result has the wrong type (${detail})`,
        { path, resultOp: op },
      );
    }
    const error =
      cause instanceof BatchRuleError
        ? new ToolError(cause.code, cause.message, cause.details)
        : cause;
    const described = this.describeError(this.current, op, error);
    const { code, message } = described;
    const details = Object.fromEntries(
      Object.entries(described).filter(
        ([key]) => !['index', 'op', 'code', 'message'].includes(key),
      ),
    );
    return new ToolError(code as ToolErrorCode, message, {
      ...details,
      // A `path` of the original error (the bad file, for example) is kept as `itemPath`.
      ...(typeof details.path === 'string' ? { itemPath: details.path } : {}),
      path,
      resultOp: op,
    });
  }

  private createMarkingOp(op: Extract<Operation, { op: 'create_marking' }>): Step {
    const p = this.p;
    const rowAliases: RowAliases = [];
    const made = this.rules(() =>
      createBatchMarking(this.markingContext(rowAliases), p, op),
    );
    const { marking: created, typeRef, notes } = made;
    const styled = this.withStyle(made.project, made.annotationId, op.annotation);
    const { project } = styled;
    const label = this.createdMarkingLabel(
      p,
      project,
      created,
      made.componentName,
      made.annotationId,
    );
    const tail = `${op.rect === undefined ? ', initial size of the component' : ''}${
      op.source ? `, ${sourceLabel(toSource(op.source))}` : ''
    })${typeRef ? ` with the annotation ${typeRef.specId}/${typeRef.typeId}` : ''}${styled.tail}`;
    // A child of a slot cites only its size, read once the batch is laid out (stage #3596, decision 2): its position
    // depends on the siblings the layout has not placed yet, and reading it here would lay out the target's whole tree.
    // The summary quotes the size the layout gives, like the ignored-size note (a fixed-height leaf is not born at it).
    const rect =
      made.slotChild !== null
        ? created.rect
        : (laidOutRect(this.markingContext(rowAliases), project, made.markingId) ??
          created.rect);
    return {
      project,
      ...(notes.length > 0 ? { notes: [...notes] } : {}),
      description:
        made.slotChild !== null
          ? slotChildLine(label, tail, rect)
          : `Create the marking "${label}" (x ${rect.x}, y ${rect.y}, ${rect.width}×${rect.height}${tail}`,
      ...(made.slotChild === null
        ? {}
        : {
            slotChildren: [
              {
                markingId: made.markingId,
                fit: made.slotChild,
                label,
                tail,
                born: { width: rect.width, height: rect.height },
              },
            ],
          }),
      created: [
        { kind: 'm', id: made.markingId },
        ...(made.annotationId ? [{ kind: 'a' as const, id: made.annotationId }] : []),
      ],
      rowAliases,
    };
  }

  /**
   * The model's rules of the marking operations need the batch's references, labels and annotation values:
   * this is what the batch hands them (the row aliases of a `create_marking` collect in `rowAliases`).
   */
  private markingContext(rowAliases: RowAliases): MarkingContext {
    const { catalog } = this;
    return {
      catalog,
      measurer: this.measurer,
      refs: {
        marking: (ref) => this.item(ref, 'm'),
        container: (ref, p = this.p) => this.containerItem(ref, p),
        layer: (ref) => this.layer(ref),
        type: (ref) => this.type(ref),
        nearTarget: (ref) => this.nearTarget(ref),
        pageFor: (p, containerId, args) =>
          this.markingPageId({ page: args.page, near: args.near }, p, containerId, args),
        componentType: (p, type) =>
          this.componentTypeMap(p, catalog).get(`${type.specId}/${type.typeId}`) ?? null,
        markingLabel: (p, id) => this.markingLabel(p, id),
        containerLabel: (p, id) => this.refs(p).imageLabel(id),
        guardMinSize: (minSize, what, run) => this.checkMinSize(minSize, what, run),
      },
      annotate: {
        typed: (p, id, markingId, args) =>
          addBatchTypedAnnotation(
            this.annotationRefs(),
            p,
            id,
            markingId,
            { ...args, ownerId: null },
            rowAliases,
          ),
        setColumns: (p, annotationId, columns) =>
          setBatchColumns(p, annotationId, columns),
        setValues: (p, annotationId, values) =>
          setBatchValues(this.annotationRefs(), p, annotationId, values, rowAliases),
      },
      people: this.people,
    };
  }

  /** Runs a rule of the model: its `BatchRuleError` becomes the batch's `ToolError`, with the same code and message. */
  private rules<T>(run: () => T): T {
    try {
      return run();
    } catch (error) {
      if (error instanceof BatchRuleError) {
        throw new ToolError(error.code, error.message, error.details);
      }
      throw error;
    }
  }

  /**
   * Adds the icon suggestion (decision 17) to the `invalid-value` of an `icon` field: the model refuses the value
   * without the icon set, which only the catalog has, so the batch looks it up through the annotation's type.
   */
  private withIconSuggestion<T>(
    typeRef: () => AnnotationTypeRef | null,
    run: () => T,
  ): T {
    try {
      return run();
    } catch (error) {
      throw this.iconSuggested(error, typeRef);
    }
  }

  /** The error, or one with the icon `suggestion` when it is the `invalid-value` of an `icon` field the set can answer. */
  private iconSuggested(
    error: unknown,
    typeRef: () => AnnotationTypeRef | null,
  ): unknown {
    const data =
      error instanceof ModelError && error.code === 'invalid-value'
        ? error.data
        : undefined;
    const { key, value } = data ?? {};
    if (typeof key !== 'string' || typeof value !== 'string') return error;
    const hint = iconValueHint(value, this.iconSetOf(typeRef));
    if (hint.suggestion === undefined) return error;
    return new ModelError('invalid-value', iconValueMessage(key, value, hint), {
      ...data,
      ...hint,
    });
  }

  /** The icon set that the component of the annotation's type draws from, when the type is known and has one. */
  private iconSetOf(typeRef: () => AnnotationTypeRef | null): IconSet | undefined {
    try {
      const ref = typeRef();
      return ref === null
        ? undefined
        : this.componentTypeMap(this.p, this.catalog).get(`${ref.specId}/${ref.typeId}`)
            ?.component.resolvedIcons;
    } catch {
      return undefined;
    }
  }

  /** The `style` argument of an annotation operation, applied once the annotation has its values (`mcp/styleOps.ts`). */
  private withStyle(
    p: Project,
    annotationId: string | null | undefined,
    arg: { readonly style?: string | null | undefined } | undefined,
  ): { project: Project; change: string; tail: string } {
    if (!annotationId || arg?.style === undefined) {
      return { project: p, change: '', tail: '' };
    }
    const styled = withAnnotationStyle(p, annotationId, arg.style, this.styleContext(p));
    return { ...styled, tail: ` and ${styled.change}` };
  }

  private createAnnotation(op: Extract<Operation, { op: 'create_annotation' }>): Step {
    const {
      project: built,
      annotationId: id,
      ownerId,
      rowAliases,
    } = this.rules(() =>
      this.withIconSuggestion(
        () => (op.type === undefined ? null : this.type(op.type)),
        () => createBatchAnnotation(this.annotationRefs(), this.p, op),
      ),
    );
    const styled = this.withStyle(built, id, op);
    const { project } = styled;
    const ownerAnnotation = ownerId
      ? projectIndex(project).annotations.get(ownerId)
      : undefined;
    const owner = ownerAnnotation
      ? `, linked to ${annotationShortLabel(project, ownerAnnotation)}${
          op.role ? ` (role "${roleNameOf(project, ownerAnnotation, op.role)}")` : ''
        }`
      : '';
    const layerName = projectIndex(project).layers.get(
      projectIndex(project).annotations.get(id)!.layerId,
    )!.name;
    return {
      project,
      description: `Create the annotation ${this.annotationLabel(project, id)} in the layer "${layerName}"${owner}${styled.change ? `, ${styled.change}` : ''}`,
      created: [{ kind: 'a', id }],
      rowAliases,
    };
  }

  private updateAnnotation(op: Extract<Operation, { op: 'update_annotation' }>): Step {
    const label = this.annotationLabel(this.p, this.item(op.annotation, 'a'));
    const made = this.rules(() =>
      this.withIconSuggestion(
        () =>
          projectIndex(this.p).annotations.get(this.item(op.annotation, 'a'))?.type ??
          null,
        () => updateBatchAnnotation(this.annotationRefs(), this.p, op),
      ),
    );
    const { changes, rowAliases, roleCleared } = made;
    // The values of the step are in the project already: the style applies after them (see `style` in update_annotation).
    const styled = this.withStyle(made.project, made.annotationId, op);
    const { project } = styled;
    if (styled.change) changes.push(styled.change);
    return {
      project,
      description: `Change the annotation ${label}: ${changes.join(', ') || 'nothing'}`,
      rowAliases,
      ...(roleCleared ? { roleCleared } : {}),
    };
  }
}

function kindLabel(kind: AliasTarget['kind']): string {
  return kind === 'row' ? 'a table row' : KIND_LABEL[kind];
}

/** Batch with no operations: only to read references (the io is not used by `storedRef`). */
const NO_IO: BatchIo = {
  readSource: () => Promise.reject(new ToolError('invalid-arguments', 'no io')),
  readSpecInput: () => Promise.reject(new ToolError('invalid-arguments', 'no io')),
  takenImageFiles: new Set(),
  now: () => new Date(0),
};

/**
 * `values` of a typed annotation with the `ref` fields and `ref` cells of the type in the agent's format
 * (`{ annotation: "mapping://…" }`) turned into the model's stored `RefValue`, as `create_marking` does.
 * An alias (`$name`) fails: there is no batch to have created it.
 */
export function storedRefValues(
  loaded: LoadedProject,
  type: SpecAnnotationType,
  values: Readonly<Record<string, JsonValue>>,
): Record<string, JsonValue> {
  const batch = new Batch(loaded, NO_IO);
  const out: Record<string, JsonValue> = {};
  for (const [key, value] of Object.entries(values)) {
    const field = fieldOf(type, key);
    if (field?.type === 'ref') out[key] = batch.storedRef(value, key);
    else if (field?.type === 'table' && Array.isArray(value)) {
      out[key] = value.map((row) => refCells(batch, field, row));
    } else out[key] = value;
  }
  return out;
}

function refCells(
  batch: Batch,
  field: Extract<SpecField, { type: 'table' }>,
  row: JsonValue,
): JsonValue {
  if (!isRecord(row)) return row;
  const cells: Record<string, JsonValue> = {};
  for (const [column, cell] of Object.entries(row)) {
    const isRef = field.columns.find((c) => c.key === column)?.type === 'ref';
    cells[column] = isRef ? batch.storedRef(cell, column) : cell;
  }
  return cells;
}

/** Applies the batch on the loaded project, without writing anything. */
export function runBatch(
  loaded: LoadedProject,
  operations: readonly Operation[],
  io: BatchIo,
): Promise<BatchResult> {
  return new Batch(loaded, io).run(operations);
}

/** Items created, changed and deleted, per collection (comparing before and after). */
export function changeCounts(before: Project, after: Project): Record<string, unknown> {
  const count = <T extends { readonly id: string }>(a: readonly T[], b: readonly T[]) => {
    const old = new Map(a.map((item) => [item.id, JSON.stringify(item)]));
    const next = new Set(b.map((item) => item.id));
    let created = 0;
    let updated = 0;
    for (const item of b) {
      const previous = old.get(item.id);
      if (previous === undefined) created++;
      else if (previous !== JSON.stringify(item)) updated++;
    }
    const deleted = a.filter((item) => !next.has(item.id)).length;
    return { created, updated, deleted };
  };
  const specs = (p: Project) =>
    p.specializations.map((s) => ({ id: s.id, version: s.version, file: s.file }));
  const repos = (p: Project) =>
    Object.entries(p.platformRepos).map(([id, repo]) => ({ id, ...repo }));
  const docRepos = (p: Project) =>
    Object.entries(p.docRepos).map(([id, repo]) => ({ id, ...repo }));
  return {
    specializations: count(specs(before), specs(after)),
    layers: count(before.layers, after.layers),
    containers: count(before.containers, after.containers),
    markings: count(before.markings, after.markings),
    arrows: count(before.arrows, after.arrows),
    annotations: count(before.annotations, after.annotations),
    platformRepos: count(repos(before), repos(after)),
    docRepos: count(docRepos(before), docRepos(after)),
    perspectives: perspectiveCounts(before, after),
    iconPacks: count(before.iconPacks ?? [], after.iconPacks ?? []),
    tags: count(before.tags ?? [], after.tags ?? []),
  };
}

/**
 * Perspectives created, changed (renamed, a root sent, moved or removed) and deleted, from the perspective changes
 * a proposal would carry (stage #2802, decision 3): a root the batch deletes or wraps leaves its perspective without a change.
 */
function perspectiveCounts(
  before: Project,
  after: Project,
): { created: number; updated: number; deleted: number } {
  const kinds = new Map<string, Change['kind']>();
  for (const draft of perspectiveChanges(before, after)) {
    const known = kinds.get(draft.entityId);
    if (draft.kind !== 'update' || known === undefined)
      kinds.set(draft.entityId, draft.kind);
  }
  const of = (kind: Change['kind']) =>
    [...kinds.values()].filter((k) => k === kind).length;
  return { created: of('create'), updated: of('update'), deleted: of('remove') };
}

/** What tells two pending items of an annotation apart (the same code on another field or slot is another item). */
const issueKey = (i: AnnotationIssue): string =>
  [
    i.code,
    i.key ?? '',
    i.slot?.id ?? '',
    i.rowId ?? '',
    i.column ?? '',
    i.set?.id ?? '',
  ].join('\u0000');

/** The items of `next` that `old` did not have. */
function gainedIssues(
  old: readonly AnnotationIssue[] | undefined,
  next: readonly AnnotationIssue[],
): AnnotationIssue[] {
  const had = new Set((old ?? []).map(issueKey));
  return next.filter((i) => !had.has(issueKey(i)));
}

/**
 * Pending items (incomplete annotations) that the batch creates or resolves: `new` lists, per annotation, only
 * the items it gained (an annotation that already had one and gets another lists just the new one); `resolved`
 * counts the annotations that ended with no item.
 */
export function issueChanges(refs: Refs, before: Project): Record<string, unknown> {
  const after = refs.project;
  const old = projectIssues(before);
  const next = projectIssues(after);
  const added = [...next.entries()].flatMap(([id, issues]) => {
    const gained = gainedIssues(old.get(id), issues);
    if (gained.length === 0) return [];
    return [
      {
        annotation: refs.ref('a', id),
        issues: gained.map((i) => ({
          code: i.code,
          ...(i.key ? { key: i.key } : {}),
          ...containerClassIssueView(i),
        })),
      },
    ];
  });
  const resolved = [...old.keys()].filter((id) => !next.has(id)).length;
  return { before: old.size, after: next.size, resolved, new: added };
}

/**
 * The specialization notices that the annotations created or changed by the batch come to have
 * (stage #486, decision 11), read with `changeNotices` (the proposal review no longer shows them),
 * grouped per notice (stage #2085, decision 7): one entry per specialization, type, place (`key`,
 * `column`), `kind` and `message`, with the number of distinct annotations of the batch that have it.
 * From the most serious to the least and, within the same `kind`, in the order they first appear.
 */
export function noticeChanges(
  refs: Refs,
  changes: readonly Change[],
): Record<string, unknown> {
  const after = refs.project;
  const groups = new Map<
    string,
    { kind: SpecNotice['kind']; view: Record<string, unknown>; ids: Set<string> }
  >();
  for (const change of changes) {
    for (const usage of changeNotices(after, change, change.field ?? '')) {
      const id = JSON.stringify([
        usage.specId,
        usage.typeId,
        usage.key,
        usage.column,
        usage.notice.kind,
        usage.notice.message,
      ]);
      let group = groups.get(id);
      if (!group) {
        group = {
          kind: usage.notice.kind,
          ids: new Set(),
          view: {
            type: usage.typeId,
            kind: usage.notice.kind,
            message: usage.notice.message,
            ...(usage.key ? { key: usage.key } : {}),
            ...(usage.column ? { column: usage.column } : {}),
          },
        };
        groups.set(id, group);
      }
      group.ids.add(change.entityId);
    }
  }
  const entries = [...groups.values()];
  entries.sort((a, b) => NOTICE_KINDS.indexOf(a.kind) - NOTICE_KINDS.indexOf(b.kind));
  return { new: entries.map((e) => ({ ...e.view, annotations: e.ids.size })) };
}
