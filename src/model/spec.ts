import {
  ANCHOR_ALIGNS,
  ANCHOR_SIDES,
  type AnchorAlign,
  type AnchorSide,
} from './anchorSides';
import { HEX_COLOR_RE } from './hexColor';
import { z } from 'zod';
import { isValidCodePath, isValidUrlTemplate } from './codeLocations';
import { MAX_CONTAINER_SIZE } from './containers';
import {
  backgroundTokenRefs,
  parseOrigins,
  parsePath,
  toSpecOrigin,
  type SpecOrigin,
} from './components/origin';
import {
  TOKEN_NAME_PATTERN,
  knownTokenKinds,
  type SpecTokens,
} from './components/tokens';
import {
  checkTokenSuggestions,
  expandTokenSuggestions,
  MAX_SUGGESTIONS,
} from './specSuggestions';
import {
  checkCompletion,
  completionShape,
  expandTokenCompletion,
  type SpecCompletion,
  type SpecCompletionSource,
} from './specCompletion';
import { checkTokens, NAMED_VALUES_VERSION } from './specTokens';
import { isPackagePath, packagePathError } from './packagePaths';
import { childSets } from './specChildren';
import {
  accessibilityShape,
  checkAccessibilityKeys,
  typeAccessibilityShape,
  type SpecAccessibility,
  type SpecTypeAccessibility,
} from './specAccessibility';
import { checkCaseNulls, checkSignatureKeys } from './specSignature';
import { checkMigrations as checkMigrationSteps } from './specMigrationChecks';
import { NESTING_MAX_DEPTH } from './nestingDepth';
import { checkFileFormats, type SpecFileFormat } from './fileFormats';
import {
  checkContainerClasses,
  type SpecAppliesIn,
  type SpecContainerChoice,
  type SpecContainerClassSet,
} from './containerClasses';
import {
  CATALOG_NOTES_VERSION,
  checkCatalogPage,
  type SpecCatalogPage,
} from './catalogPage';
import { checkDesign, checkDocumentTopics, type SpecDesign } from './specDesign';
import { checkPatterns, type SpecPattern } from './specPatterns';
import { checkUsage, type SpecUsage } from './specUsage';
import { checkArrows, type SpecArrows } from './specArrows';
import { checkInlineFormats, type SpecInlineFormat } from './inlineFormats';
import {
  STYLES_VERSION,
  checkStyles,
  isColorValue,
  isIconValue,
  type SpecStyle,
} from './specStyles';
import { personValueProblem } from './personValue';
import { FORMAT_PLACEHOLDER } from './codeParams';
import {
  checkPlatformLayouts,
  FIELD_TO_MARKING_PROPERTIES,
  type FieldToMarkingProperty,
  type SpecPlatformLayout,
} from './specPlatformLayout';
import type { ModelMessageTemplateCode } from './messages';
import {
  addSpecIssue,
  forwardIssue,
  issueCoding,
  packagePathMsg,
  pathErrorMsg,
  specMsg,
  type MessageParams,
  type SpecMsg,
} from './specIssueCode';

export { isPackagePath };
export {
  ACCESSIBILITY_ROLES,
  ACCESSIBILITY_SPACING_VERSION,
  ACCESSIBILITY_VERSION,
  INTERACTIVE_ROLES,
  type AccessibilityRole,
  type SpecAccessibility,
  type SpecAccessibilityCase,
  type SpecAccessibilityLabel,
  type SpecAccessibilityPart,
  type SpecAccessibilityVariants,
  type SpecTouchTarget,
  type SpecTypeAccessibility,
  type TouchTargetMode,
} from './specAccessibility';
import {
  checkFieldDisplay,
  fieldGroupShape,
  visibleWhenShape,
  type SpecFieldGroup,
  type SpecVisibleWhen,
} from './specFieldDisplay';

/** "only allowed with formatVersion N" (the Ns with no catalog message of their own), with the code. */
function onlyFormat(version: number): SpecMsg {
  return specMsg('spec.onlyFormat', { version: String(version) });
}

/** "only allowed up to formatVersion N" (a key that a later version refuses), with the code. */
function onlyUpTo(version: number): SpecMsg {
  return specMsg('spec.onlyUpToFormat', { version: String(version) });
}

/** The first `formatVersion` where `sources` are plain data and `origins` is refused. */
const PLAIN_SOURCES_VERSION = 22;

// Specialization format (`formatVersion` 1 to 37), see docs/SPEC-FORMAT.md. Version 2 adds
// `platforms` and `code`; version 1 is 2 without platforms and without `code`; version 3 is 2 plus
// `sources` (external origins on types and fields, including `table` columns); version 4 is 3
// plus the library: the package (the specialization's folder) with `component`, `doc` and
// `examples` on types, `fonts`, `origins` (executable origins, with `slot`, `ignore` and `path`
// on `sources`) and `migrations` (the version contract); version 5 is 4 plus `repo` in
// `platforms[]` (the library's repository on the platform, where the files cited in the `code`
// `path`s live); version 6 is 5 plus `containers` (size presets of the New container dialog);
// version 7 is 6 plus `floating` on the type (the instance is a floating marking, like a note),
// `appliesTo` on the type (where the annotation applies: marking, arrow or both) and `ref` as a
// `table` column type (the list of references as data, ME4); version 8 is 7 plus `suggestions`
// and `linkedRef` on `string` fields and columns (vocabulary suggested while typing, without
// restricting the value; `linkedRef` links the text to a `ref` field/column of the same
// type/table); version 9 is 8 plus `variants` on the `code` entry (an `enum` field of the type
// picks, by value, the composable/class/file: `resolveCode` in `codeVariants.ts` applies the
// case); version 10 is 9 plus `notices` (`removed`, `deprecated`, `diverges` or `pending`
// notices on the type, the field and the `table` column: they inform, they do not create
// pending items; see `notices.ts`); version 11 is 10 plus children by layer and group
// (`allowedChildren` accepts `{ layer, groups? }` clauses and the layer and the type have
// `groups`; the resolver is `specChildren.ts`), the roles in the link (`childRoles` and
// `childRolesLabel`) and the document in an external repository (`docRepos` at the root and
// `doc` as a `{ repo, path }` object); version 12 is 11 plus the role steps in `migrations`
// (`rename-role`, `remove-role` and `set-role`); version 13 is 12 plus `allowedChildren` with
// types of the owner's own layer (link between annotations of the same layer).
// Version 14 is 13 plus `accepts.annotations` (the whole annotation as the target of a `ref`
// field or column); version 15 is 14 plus tokens, icons, `structural` and `origins[].kind`
// (`tree` or `measured`: the measured origin, only with `system`, `kind`, `name` and
// `booleans`; the tree comes from the MCP `import_measured` op); version 16 is 15 plus the
// signature sheet (stage #1079): `fieldModels` at the root and, in the `code` (and in each
// `variants` case), `signature`, `ignore`, `calls` and `formats`, with `params` by path
// (`colors.containerColor`) or positional (`#0`), plus `signature` on the type's `sources`, which also lets `ignore` stand outside
// `origins` (see `specSignature.ts`); version 17 is 16 plus the named slots (stage #1080): `slots` on the type
// (`id`, `name`, `description`, `accepts`, `max`) and, in the `code` (and in each `variants` case),
// `slots` (slot id → parameter name), outside the version contract (see `diffSpecs`); version 18 is
// 17 plus `accessibility` (stage #1126): at the root (`touchTarget`) and on the type (`role`,
// `label`, `touchTarget`, `parts`), outside the version contract too (see `specAccessibility.ts`);
// version 19 is 18 plus the `copy-field` migration step in `migrations` (`{ type, from, to, when? }`:
// it copies a field into another on the annotations that match `when`; it covers no break, see
// `specVersions.ts`); version 20 is 19 plus `fileFormats` at the root (stage #1923: the file
// formats the specialization reads and writes, each one handled by an isolated `.js` plugin of the
// package; see `fileFormats.ts`), outside the version contract too; version 21 is 20 plus container
// classes (stage #1901: `containerClasses` at the root, `classes` on a ready-made size of
// `containers` and `appliesIn` on the type; see `containerClasses.ts`) and the library documents
// (`documents` at the root: general documents of the library, a package `.md` or `{ repo, path }`
// like the type's `doc`), both outside the version contract too; version 22 is 21 with `sources` as
// plain data (stage #2035: the plugin of a file format replaces `origins`): it refuses `origins` at
// the root and `system` + `file` on a type example, and `path`, `slot` and `ignore` of `sources`
// stand for any `system`, with no tie to `origins` (the plugins read them; the core checks the shape);
// version 23 is 22 plus named values in `tokens` (stage #1900): `axes` (several mode axes), aliases
// (`{ "$token": … }`), composite values, per-axis values (`{ "$axis": … }`) and the `{ "$value": … }`
// metadata wrapper, outside the version contract too (see `specTokens.ts`); version 24 is 23 plus
// `codeOnly: true` on a top-level field (stage #2829: a deliberately non-visual property, which
// silences the library validator's `library.fieldUnused`), additive in the version contract;
// version 25 is 24 plus `decorative: true` on the type (stage #2826: the instance is a decorative
// marking, a child like any marking and never a parent), additive in the version contract;
// version 26 is 25 plus `except` in a slot's `accepts` clause (stage #2918: the clause's types
// minus the listed ids), additive in the version contract, and, still in version 26, `fieldGroups` on
// the type and `group` and `visibleWhen` on a top-level field (stage #2918, FG2: field groups and
// conditional display in Details, see `specFieldDisplay.ts`), outside the version contract;
// version 27 is 26 plus `accessibility.touchTarget.spacing` at the root and on the type (stage
// #1998: the opt-in of the WCAG 2.5.8 spacing audit; `true` needs mode `visual` and a square
// minimum; see `specAccessibility.ts`), outside the version contract too; version 28 is 27 plus
// `completion` on a `string` field and column (stage #3166: rules that give the suggestions from the text
// before the cursor, with a linear-time pattern; see `specCompletion.ts`), outside the version contract too;
// version 29 is 28 plus `design` at the root (stage #3585: the library's design rules, its spacing scale,
// screen margins, type roles, primary actions and changes to the generic rules) and `topics` on a library
// document, kept as written and outside the version contract too (see `specDesign.ts`);
// version 30 is 29 plus `usage` on the type (stage #3588: when to use it, when not, the other names
// people ask for it by, its emphasis and the types it is confused with), kept as written and outside
// the version contract too (see `specUsage.ts`);
// version 31 is 30 plus the `color` and `icon` field types, `appearance` on a top-level field (linked or
// copied into the project) and example `styles` on the type (stage #4147: named sets of values for the
// appearance fields), `appearance` and `styles` outside the version contract (see `specStyles.ts`);
// version 32 is 31 plus `patterns` at the root (stage #3591: the screen patterns of a library, each one a
// file of the package), kept as written and outside the version contract too (see `specPatterns.ts`);
// version 33 is 32 plus `catalogPage` at the root (stage #4351: which sections the component page of the
// Catalog shows, in what order, and which optional parts of its header), kept as written and outside the
// version contract too (see `catalogPage.ts`);
// version 34 is 33 plus the nested `table` column (stage #4119: a `table` column inside a `table`'s `columns`,
// a list of row objects, up to `NESTING_MAX_DEPTH` levels; the top-level table is level 1), which takes part in
// the version contract (the comparison by path comes with the stage's migrations phase);
// version 35 is 34 plus the `object` field (stage #4557: a field that holds `fields` of its own, as a top-level
// field, an inner field of an object or a `table` column, under one depth cap with the tables, up to
// `NESTING_MAX_DEPTH` levels; inside an object `visibleWhen` reads the siblings of the same object), which takes
// part in the version contract (the comparison by path comes with the stage's migrations phase);
// version 36 is 35 plus `arrows` on the type (stage #4150: the look of every arrow that leaves or reaches a marking
// of the type, `{ line?, end? }`), outside the version contract (drawing only; see `specArrows.ts`).
// version 37 adds `scope: "marking"` to a file format (stage #4555: the plugin receives one marking and its
// descendants, `fileFormats` stays outside the version contract; the number is provisional until the closing).
// version 38 is 37 plus `notes` on a type (stage #4355: a package `.md` that is the free section of the
// component page of the Catalog), the `notes` section id and `catalogPage.notesTitle`, all kept as written
// and outside the version contract too (see `catalogPage.ts`).
// version 39 is 38 plus the `person` field type and `mentions` on a top-level `string` field (stage #4149).
// version 40 is 39 plus two additions of the delivery #4300, both drawing only and outside the version contract:
// the arrow look on a type that applies to arrows (`arrows` with `start`, the new markers, `color` and `variants`;
// see `specArrows.ts`, `ARROW_LOOKS_VERSION`) and `inlineFormats` at the root (the tag tables of a marked-up text;
// see `inlineFormats.ts`, `INLINE_FORMATS_VERSION`, an alias of the same number).
// version 41 is 40 plus the field resources of the stage #5100 (the number is provisional until the closing; every
// gate reads `SPEC_FIELD_RESOURCES_FORMAT_VERSION`): `placeholder` on a top-level `string` field, `swatches` on a
// `color` field or column, `$any` and `$style` in a `visibleWhen` (on a field and on a field group) and a `map-values`
// step into a field that became `color`; all of them outside the version contract except the `map-values` rule, which
// widens what covers a `field-type` break (see `specFieldTuning.ts`, `specFieldDisplay.ts` and `specVersions.ts`).
// version 43 is 42 plus the generic format resources of the delivery #5319, A1 (the number is provisional until the
// closing; every gate reads `SPEC_VALUE_MAPPING_FORMAT_VERSION`): a `map-values` step into a field that became `icon`,
// a `null` translation in `code.<platform>.values`, one argument per `params` parameter and `{hex}` in a `formats`
// template of a `color` field (see `specMigrationChecks.ts`, `specVersions.ts`, `codeArgs.ts` and `specSignature.ts`).
// version 44 is 43 plus the layer `icon` of the stage #5127, LM1 (the number is provisional until the closing; every
// gate reads `SPEC_LAYER_ICON_FORMAT_VERSION`): an optional `icon` on a layer, a name of the specialization's own
// icon set; it makes the layer a marker, is drawing only and sits outside the version contract (see `libraryIcons.ts`).
// version 45 is 44 plus the removal of the signature sheet of the delivery #5492, D2 (the number is provisional until the
// closing; every gate reads `SPEC_NO_SIGNATURES_FORMAT_VERSION`; see `specSignature.ts` and `codeVariants.ts`).
// version 46 is 45 plus the child layout of the stage #5491, A6 (the number is provisional until the closing; every
// gate reads `SPEC_CHILD_LAYOUT_FORMAT_VERSION`): `platforms[].layout` (how a library writes a child's `weight`, `align`,
// `justify` and `span` in its slot, see `specPlatformLayout.ts`) and the migration step `field-to-marking`; the first
// is outside the version contract, the second covers a `removed-field` break like `remove-field`.
// version 47 is 46 plus the weight fill of the stage #5622, WF4 (the number is provisional until the closing; every
// gate reads `SPEC_WEIGHT_FILL_FORMAT_VERSION`): the `{weightFill}` placeholder (and `values.<layout type>.weightFill`)
// in `platforms[].layout`, and the `weightFill` property of `field-to-marking`; outside the version contract.
// version 48 is 47 plus `suggestions` on numbers (stage #5789, B1; the number is provisional until the closing; every
// gate reads `SPEC_NUMBER_SUGGESTIONS_FORMAT_VERSION`): a `number` field, a `number` column at any level and a `number`
// inner field of an object take a list of numbers. It never restricts the value and sits outside the version contract.
// version 49 is 48 plus the migration steps that create markings of the delivery #5493, A1 (the number is provisional until
// the closing; every gate reads `SPEC_CHILD_MARKINGS_FORMAT_VERSION`): `rows-to-children`, `fields-to-children` and
// `fields-to-anchor` (see `libraryChildMigrations.ts`); each covers the `removed-field` break of what it consumes.
// The zod here is the source of truth; `docs/spec.schema.json` mirrors it for those who do not
// use TypeScript. No browser APIs: reusable by the MCP server.
//
// Removed field (stage 9, project schema v9): the field type `REMOVED_FIELD_TYPE` (where the
// instance was implemented) left the format. An old file that declares it stays valid: the field
// is read and ignored (it leaves the type, and so do the `code` `params` that cite it), and
// whoever imports receives the list in `ignored` to warn (`specWarnings`).

export const SPEC_FORMAT = 'mapping-spec';
/** Value used before the product rename: import still accepts it. */
export const LEGACY_SPEC_FORMAT = 'mapeador-spec';
/** Current format version (the one that the documentation and new examples use). */
export const SPEC_FORMAT_VERSION = 49;
/** Versions accepted on import. */
export const SPEC_FORMAT_VERSIONS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24,
  25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46,
  47, 48, 49,
] as const;
/**
 * First `formatVersion` of the field resources of stage #5100 (provisional until the closing renumbers it): `placeholder`,
 * `swatches`, `$any` and `$style` in a `visibleWhen`, and a `map-values` into a `color` field. Every gate reads this
 * constant, never a bare number.
 */
export const SPEC_FIELD_RESOURCES_FORMAT_VERSION = 41;
/**
 * First `formatVersion` of `values` on an `icon` field (`sources[].values` and `code.<platform>.values`) and of the
 * lossless `enum` to `icon` change (stage #5128, B1; provisional until the closing renumbers it). Every gate reads this
 * constant, never a bare number.
 */
export const SPEC_ROWS_ICONS_FORMAT_VERSION = 42;
/**
 * First `formatVersion` of the generic format resources of the delivery #5319, A1 (provisional until the closing
 * renumbers it): a `map-values` step into an `icon` field, a `null` translation in `code.<platform>.values`, one
 * argument per parameter and `{hex}` in a `formats` template of a `color` field. Every gate reads this constant,
 * never a bare number.
 */
export const SPEC_VALUE_MAPPING_FORMAT_VERSION = 43;
/**
 * First `formatVersion` of the layer `icon` (stage #5127, LM1; provisional until the closing renumbers it): the name
 * of an icon of the specialization's own set, which makes the layer a marker. Every gate reads this constant, never a
 * bare number.
 */
export const SPEC_LAYER_ICON_FORMAT_VERSION = 44;
/**
 * First `formatVersion` with no signature sheet (delivery #5492, D2; provisional until the closing renumbers it):
 * `signature` and `ignore` in a `code` entry and in a `variants` case, `fieldModels` at the root and `signature` in a
 * type's `sources` are `only allowed up to formatVersion N-1`, and a `variants` case's `params` or `slots` entry with
 * the value `null` removes the inherited entry. Every gate reads this constant, never a bare number.
 */
export const SPEC_NO_SIGNATURES_FORMAT_VERSION = 45;
/**
 * First `formatVersion` of the child layout (stage #5491, A6; provisional until the closing renumbers it):
 * `platforms[].layout` and the migration step `field-to-marking`. Every gate reads this constant, never a bare number.
 */
export const SPEC_CHILD_LAYOUT_FORMAT_VERSION = 46;
/**
 * First `formatVersion` of the weight fill (stage #5622, WF4; provisional until the closing renumbers it): `{weightFill}`
 * and `values.<layout type>.weightFill` in `platforms[].layout`, and `property: "weightFill"` in `field-to-marking`.
 * Every gate reads this constant, never a bare number.
 */
export const SPEC_WEIGHT_FILL_FORMAT_VERSION = 47;
/**
 * First `formatVersion` of `suggestions` on a `number` field or column (stage #5789, B1; provisional until the closing
 * renumbers it). Every gate reads this constant, never a bare number.
 */
export const SPEC_NUMBER_SUGGESTIONS_FORMAT_VERSION = 48;
/**
 * First `formatVersion` of the migration steps that create markings (delivery #5493, A1; provisional until the
 * closing renumbers it): `rows-to-children`, `fields-to-children` and `fields-to-anchor`. Every gate reads this
 * constant, never a bare number.
 */
export const SPEC_CHILD_MARKINGS_FORMAT_VERSION = 49;
export type SpecFormatVersion = (typeof SPEC_FORMAT_VERSIONS)[number];

export type SimpleFieldType =
  'string' | 'number' | 'date' | 'enum' | 'color' | 'icon' | 'person' | 'tagSet';
export type FieldType = SimpleFieldType | 'table' | 'ref';

/** Field type that left the format in stage 9: read and ignored (see the header). */
export const REMOVED_FIELD_TYPE = 'codeRef';

/** Field of a type removed from the format, ignored on reading. */
export interface IgnoredSpecField {
  /** Path of the field in the file (e.g. `layers[3].annotationTypes[0].fields[2]`). */
  readonly path: string;
  readonly typeId: string;
  readonly key: string;
}

/**
 * The library's repository on a platform (`formatVersion` 5 only): where the files cited in the
 * `code` `path`s live.
 */
export interface SpecRepo {
  /** Repository address (`http(s)://`). */
  url: string;
  /** Template of a file's address, with `{path}` (and optional `{line}`); without it, no link. */
  urlTemplate?: string;
  /** Revision (tag, branch or commit) the `code` corresponds to; informative. */
  ref?: string;
}

/** Platform declared by the specialization: a code target (an app, the BFF). */
export interface SpecPlatform {
  id: string;
  name: string;
  /** Informative: helps the agent know what language the code is in. */
  language?: string;
  /** The library's repository on this platform (`formatVersion` 5 only). */
  repo?: SpecRepo;
  /** How the child's own layout keys become code on this platform (`SPEC_CHILD_LAYOUT_FORMAT_VERSION`). */
  layout?: SpecPlatformLayout;
}

/**
 * What a variant value changes in the `code` (`formatVersion` 9 only): `symbol`, `path` and
 * `notes` replace the base's; `params` and `values` are added to the base's, key by key.
 */
export interface SpecCodeCase {
  symbol?: string;
  path?: string;
  /** A `null` removes the base's entry for the key (`SPEC_NO_SIGNATURES_FORMAT_VERSION`). */
  params?: Record<string, string | null>;
  values?: Record<string, Record<string, string | null>>;
  /** Row code per `table` field (`SPEC_ROWS_ICONS_FORMAT_VERSION`): added to the base's, key by key. */
  rows?: Record<string, SpecRowCode>;
  notes?: string;
  /** Signature sheet of the case (`formatVersion` 16 only); replaces the base's. */
  signature?: string;
  /** Parameters left out on purpose (`formatVersion` 16 only); replaces the base's. */
  ignore?: string[];
  /** Factories (`formatVersion` 16 only): added to the base's, key by key. */
  calls?: Record<string, string>;
  /** Templates with `{value}` (`formatVersion` 16 only): added to the base's, key by key. */
  formats?: Record<string, string>;
  /** Slot id → parameter name (`formatVersion` 17 only): added to the base's, key by key; `null` removes the base's. */
  slots?: Record<string, string | null>;
}

/**
 * What creates each row of a `table` field on a platform (`SPEC_ROWS_ICONS_FORMAT_VERSION`): a constructor
 * (`symbol`, with `params`, `values` and `formats` keyed by the table's columns) or a key/value `map` of two columns.
 */
export interface SpecRowCode {
  symbol?: string;
  /** File that defines the `symbol`, as `SpecCode.path`. */
  path?: string;
  /** Column key → parameter name in the row's call. */
  params?: Record<string, string>;
  /** Column key of an `enum` or `icon` column → (value in the mapping → value in the code). */
  values?: Record<string, Record<string, string>>;
  /** Column key → value template, with `{value}`. */
  formats?: Record<string, string>;
  /** The table is a map: the column that gives each key and the column that gives its value. */
  map?: { key: string; value: string };
}

/** An `enum` field of the type picks, by value, the case applied over the `code` base. */
export interface SpecCodeVariants {
  /** Key of an `enum` field of the type (top level, never a `table` column). */
  field: string;
  /** Field value (one of the `options`) → what changes. */
  cases: Record<string, SpecCodeCase>;
}

/** The code that creates an instance of the annotation type on a platform. */
export interface SpecCode {
  /** What is called to create the instance: composable, view, class or the node-making function. */
  symbol: string;
  /**
   * File that defines the symbol, relative to the root of the platform's repository (without
   * a line). Becomes a link through the `urlTemplate` and a local path through the repository's
   * `localPath`.
   */
  path?: string;
  /**
   * Key of the type's field → parameter name in the code. In `formatVersion` 16 the value may also
   * be a path (`colors.containerColor`: the `containerColor` argument of the `calls.colors`
   * factory) or positional (`#0`: the first unnamed argument); see `codeParams.ts`.
   */
  params?: Record<string, string>;
  /**
   * Key of an `enum` or `icon` field → (value in the mapping → value in the code). A value translated to `null`
   * (`SPEC_VALUE_MAPPING_FORMAT_VERSION`) is not passed: no argument.
   */
  values?: Record<string, Record<string, string | null>>;
  /** Key of a `table` field → what creates its rows (`SPEC_ROWS_ICONS_FORMAT_VERSION`; see `SpecRowCode`). */
  rows?: Record<string, SpecRowCode>;
  notes?: string;
  /** Path of the `mapping-signature` sheet in the package (`formatVersion` 16 only). */
  signature?: string;
  /** Parameter names left out on purpose, without a warning (`formatVersion` 16 only). */
  ignore?: string[];
  /** Parameter name → symbol of the nested argument's factory (`formatVersion` 16 only). */
  calls?: Record<string, string>;
  /** Field key → value template, with `{value}` (`{value}.dp`; `formatVersion` 16 only). */
  formats?: Record<string, string>;
  /**
   * Slot id of the component → parameter of the code that receives its content (`formatVersion` 17
   * only); without an entry, the parameter is the slot's own `id`.
   */
  slots?: Record<string, string>;
  /** Variants by value of an `enum` field (`formatVersion` 9 only); see `resolveCode`. */
  variants?: SpecCodeVariants;
}

/** `code` of an annotation type, by platform id. */
export type SpecCodeMap = Record<string, SpecCode>;

/**
 * Element of an external system that an annotation type corresponds to (v3), e.g.
 * `{ system: "design-tool", name: "DS/Button" }`. Has `id`, `name` or both. Up to v21 `slot` and
 * `ignore` (v4) only apply to a system declared in `origins`; from v22 they stand for any
 * system, as plain data for the file format plugins.
 */
export interface SpecTypeSource {
  system: string;
  id?: string;
  name?: string;
  /** Name of the component slot that receives the children (v4; up to v21 only in an executable system). */
  slot?: string;
  /**
   * Props accepted and not drawn (v4; up to v21 only in an executable system); with `signature`, also those that
   * import leaves out on purpose, without a warning.
   */
  ignore?: string[];
  /** Path of the design component's `mapping-signature` sheet (`formatVersion` 16 only). */
  signature?: string;
}

/**
 * Origin property of a field (v3), e.g. `{ system: "design-tool", name: "Style" }`.
 * `values` (only on `enum`) translates the origin value into one of the `options`. In a system
 * declared in `origins` (v4 to v21), `path` applies (the path of the value in the external node's
 * `props`, required) and `name` is only the display name; in the others, `name` is required and
 * `path` is forbidden (being required is a validation rule, not part of the type). From v22
 * `path` stands for any system, as plain data, and a source needs `name` or `path`.
 */
export interface SpecFieldSource {
  system: string;
  name?: string;
  path?: string;
  values?: Record<string, string>;
}

/** Font of the package (v4): `file` is a package path (`.ttf`, `.otf`, `.woff`, `.woff2`). */
export interface SpecFont {
  family: string;
  file: string;
  /** Integer from 100 to 1000 or a range such as `"100 900"`. */
  weight?: number | string;
  style?: 'normal' | 'italic';
}

/** A row of a `table` field in an example: column → text, number or `null`. */
export type SpecExampleRow = Record<string, string | number | null>;

/** Value of a field in an example: text, number, `null` or, in a `table` field, the list of rows. */
export type SpecExampleValue = string | number | null | SpecExampleRow[];

/**
 * Example of a type (v4), in one of two modes: `values` (values of the type's fields) or
 * `system` + `file` (the JSON of a node of an external system declared in `origins`; up to v21,
 * refused from v22).
 */
export interface SpecExample {
  name: string;
  description?: string;
  values?: Record<string, SpecExampleValue>;
  system?: string;
  file?: string;
}

/** Migration step of the version contract (v4); see `docs/SPEC-FORMAT.md`. */
export type SpecMigrationStep =
  | { op: 'rename-type'; from: string; to: string }
  | { op: 'remove-type'; type: string; mode: 'convert' | 'delete' }
  | { op: 'rename-field'; type: string; from: string; to: string }
  | { op: 'remove-field'; type: string; field: string }
  | { op: 'map-values'; type: string; field: string; values: Record<string, string> }
  | { op: 'fill-field'; type: string; field: string; default: string | number }
  // Role steps of the link (`formatVersion` 12 only); `type` is the owner's type.
  | { op: 'rename-role'; type: string; from: string; to: string }
  | { op: 'remove-role'; type: string; role: string; mode: 'clear' | 'unlink' }
  | { op: 'set-role'; type: string; role: string; childType?: string }
  // `formatVersion` 19 only: copies `from` into an empty `to` (field or `table.column`), on the
  // annotations of `type` whose values match every key of `when`; `from` keeps its value.
  | { op: 'copy-field'; type: string; from: string; to: string; when?: CopyFieldWhen }
  // `formatVersion` 24 only (stage #2829): the field (or `table.column`) enters, or comes back after a
  // `remove-field`; it moves no value. It is what lets a version that removed the field be followed by one that returns it.
  | { op: 'add-field'; type: string; field: string }
  // `formatVersion` `SPEC_FIELD_RESOURCES_FORMAT_VERSION` only (stage #5100, decision 21): a table turned `customColumns`
  // takes the listed columns, which are no longer declared, as annotation columns; a listed column may be a boolean.
  | { op: 'custom-columns'; type: string; field: string; columns: CustomColumnsItem[] }
  // The same version: a table turned `sections: true` takes the rows whose `column` starts with `prefix` as section rows.
  | { op: 'section-rows'; type: string; field: string; column: string; prefix: string }
  // `SPEC_CHILD_LAYOUT_FORMAT_VERSION` only (stage #5491, A6): the field's value moves to the marking's `property`.
  | {
      op: 'field-to-marking';
      type: string;
      field: string;
      property: FieldToMarkingProperty;
      values?: Record<string, string>;
    }
  // `SPEC_CHILD_MARKINGS_FORMAT_VERSION` only (delivery #5493, A1, decision 12): each row of the table `field` becomes a
  // child marking of `childType` in the parent's `slot`; `columns` maps a column to the child's field, `parentFields`
  // copies parent fields into every child.
  | {
      op: 'rows-to-children';
      type: string;
      field: string;
      slot: string;
      childType: string;
      columns: Record<string, string>;
      parentFields?: Record<string, string>;
      when?: CopyFieldWhen;
    }
  // The same version (decision 13): each group of parent fields with a filled value becomes one child marking.
  | {
      op: 'fields-to-children';
      type: string;
      slot: string;
      childType: string;
      groups: Record<string, string>[];
    }
  // The same version (decision 14): a new marking of `childType` takes the source marking's place and the listed
  // fields; the source marking is loose and anchored to it.
  | {
      op: 'fields-to-anchor';
      type: string;
      childType: string;
      fields: Record<string, string>;
      anchor: { side: AnchorSide; align?: AnchorAlign };
      when?: CopyFieldWhen;
    };

/** A column listed by `custom-columns`: its key, or its key as a boolean (a cell equal to `true` is true, any other filled one false). */
export type CustomColumnsItem = string | { key: string; type: 'boolean'; true: string };

/** A value of `when` in a `copy-field` step: text, a number or a non-empty list of them (any one matches). */
export type CopyFieldWhenValue = string | number | readonly (string | number)[];
/** `when` of `copy-field`: top-level field key → value; every key must match. */
export type CopyFieldWhen = Readonly<Record<string, CopyFieldWhenValue>>;

/** How to go from the package's version `from` to `to` (v4). */
export interface SpecMigration {
  from: number;
  to: number;
  steps: SpecMigrationStep[];
}

export interface SpecRefAccepts {
  tags?: string[];
  free?: boolean;
  /**
   * Whole annotation as the target (`formatVersion` 14 only): type ids or layer and group
   * clauses of the same specialization, with the same syntax and resolver as `allowedChildren`.
   */
  annotations?: SpecAllowedChild[];
}

/** Notice kinds (v10), in display order; the severity is in `notices.ts`. */
export const SPEC_NOTICE_KINDS = [
  'removed',
  'deprecated',
  'diverges',
  'pending',
] as const;
export type SpecNoticeKind = (typeof SPEC_NOTICE_KINDS)[number];

/** Notice on a type, field or column (`formatVersion` 10 only). */
export interface SpecNotice {
  kind: SpecNoticeKind;
  message: string;
  /** Real date `YYYY-MM-DD` since when the notice applies. */
  since?: string;
  /** Free reference (issue, ticket, link) that explains the notice. */
  ref?: string;
}

interface SpecFieldBase {
  key: string;
  label?: string;
  required?: boolean;
  description?: string;
  tags?: string[];
  /** Origin properties (`formatVersion` 3 onward). */
  sources?: SpecFieldSource[];
  /**
   * A column of a `customColumns` table that can be moved but never renamed, retyped or removed
   * (`SPEC_FIELD_RESOURCES_FORMAT_VERSION`); only such a column may be `required`.
   */
  fixed?: boolean;
  /**
   * A deliberately non-visual property (`formatVersion` 24, top-level fields only): the library
   * validator does not warn that the drawing leaves it out, and warns if the drawing uses it.
   */
  codeOnly?: boolean;
  /** A group of the type's `fieldGroups` (`formatVersion` 26, top-level fields only). */
  group?: string;
  /** The field shows in Details only while the condition holds (`formatVersion` 26, top-level fields only). */
  visibleWhen?: SpecVisibleWhen;
  /**
   * Whether the field's value is linked to the library's style (`true`) or copied into the project (`false`);
   * absent = by type (`isLinkedField`). `formatVersion` 31, top-level fields only, never a `ref`.
   */
  appearance?: boolean;
  /** Notices of the field or column (`formatVersion` 10 only). */
  notices?: SpecNotice[];
}

/** Simple field (and simple column): text, number, date or enum. */
export type SpecSimpleColumn =
  | (SpecFieldBase & {
      type: 'string';
      default?: string;
      /** Vocabulary suggested while typing (`formatVersion` 8 only); does not restrict the value. */
      suggestions?: string[];
      /**
       * The list as written when it has `{ "$tokens": "<group>" }` items (`formatVersion` 23): `suggestions` holds
       * the expanded texts, and `serializeSpec` writes this list back, so the file keeps the items.
       */
      suggestionsSource?: readonly (string | { readonly $tokens: string })[];
      /** Key of a sibling `ref` field/column whose targets also join the list (`formatVersion` 8). */
      linkedRef?: string;
      /** Completion rules for the text before the cursor (`formatVersion` 28); the `$tokens` items are expanded. */
      completion?: SpecCompletion;
      /** The `completion` as written when it has `{ "$tokens": "<group>" }` items; `serializeSpec` writes it back. */
      completionSource?: SpecCompletionSource;
      /**
       * `@` opens the project's people list in the editor and the stored text keeps `@[email]` (`formatVersion` 39,
       * top-level fields only). It never restricts the value.
       */
      mentions?: boolean;
      /**
       * A gray text Details shows in the empty control (`SPEC_FIELD_RESOURCES_FORMAT_VERSION`, top-level fields only,
       * not empty). It is never a value: no default, no pending item, no code hint.
       */
      placeholder?: string;
    })
  | (SpecFieldBase & {
      type: 'number';
      default?: number;
      /**
       * Common values offered next to the typed field (`SPEC_NUMBER_SUGGESTIONS_FORMAT_VERSION`), in the order
       * written; does not restrict the value.
       */
      suggestions?: number[];
    })
  | (SpecFieldBase & { type: 'date'; default?: string })
  | (SpecFieldBase & { type: 'enum'; options: string[]; default?: string })
  /** A `#RRGGBB` text (`formatVersion` 31). */
  | (SpecFieldBase & {
      type: 'color';
      default?: string;
      /**
       * The palette Details shows for the field (`SPEC_FIELD_RESOURCES_FORMAT_VERSION`): 1 to `SWATCHES_MAX` distinct
       * `#RRGGBB` values (compared without case). It suggests and never limits.
       */
      swatches?: string[];
    })
  /** An icon of the library's set (`check`) or of a project pack (`brand:bolt`) (`formatVersion` 31). */
  | (SpecFieldBase & { type: 'icon'; default?: string })
  | SpecPersonField
  | SpecTagSetField;

/**
 * A tag set field (`SPEC_FIELD_RESOURCES_FORMAT_VERSION`, top-level fields only): the value is a list of ids of the
 * project's tags of `set` (a name in `TAG_SET_RE`), unique and in the order added. It takes no `default`, `options`,
 * `required`, `tags` or `appearance: true`, and a style never holds it.
 */
export type SpecTagSetField = SpecFieldBase & {
  type: 'tagSet';
  set: string;
  /** Never set: a `tagSet` takes no `default` (the type exists so `field.default` reads on every simple field). */
  default?: undefined;
};

/**
 * A person (`formatVersion` 39, top-level fields only): the value is one email, or with `multiple` a list of emails
 * with no two equal after `normalizeEmail`. It takes no `default`, `suggestions`, `completion`, `linkedRef`,
 * `mentions` or `tags`.
 */
export type SpecPersonField = SpecFieldBase & {
  type: 'person';
  multiple?: boolean;
  /** Never set: a `person` takes no `default` (the type exists so `field.default` reads on every simple field). */
  default?: undefined;
};

/**
 * `ref` column of a `table` (`formatVersion` 7): the cell holds a reference to a target, with
 * the same `accepts` as a `ref` field. It is data: it does not draw an arrow.
 */
export type SpecRefColumn = SpecFieldBase & { type: 'ref'; accepts: SpecRefAccepts };

/**
 * `table` field, or a `table` column inside a `table` (`formatVersion` 34, up to `NESTING_MAX_DEPTH` levels): the
 * cell holds a list of row objects. `rowLabel` (a `string` column of its own table) and `tags` make its rows
 * `ref` targets.
 */
export type SpecTableColumn = SpecFieldBase & {
  type: 'table';
  columns: SpecColumn[];
  rowLabel?: string;
  /**
   * The declared columns are only the initial ones: the user adds, renames, retypes, moves and removes columns
   * (`SPEC_FIELD_RESOURCES_FORMAT_VERSION`, top-level tables only; declared columns are `string` or `number`).
   */
  customColumns?: boolean;
  /** Section rows (`{ _id, _section }`) are allowed (`SPEC_FIELD_RESOURCES_FORMAT_VERSION`, top-level tables only). */
  sections?: boolean;
};

/**
 * `object` field (`formatVersion` 35), a top-level field, an inner field of an object or a `table` column: the
 * value is an object keyed by the inner keys. It shares the depth cap of the tables (`NESTING_MAX_DEPTH`). It takes
 * no `required`, `default`, `options`, `accepts`, `tags` or `rowLabel` (its inner fields carry them), and at the
 * top level only `group`, `visibleWhen`, `codeOnly` and `appearance`; an inner field reads the siblings of the same
 * object in its `visibleWhen`.
 */
export type SpecObjectField = SpecFieldBase & { type: 'object'; fields: SpecField[] };

export type SpecColumn =
  SpecSimpleColumn | SpecRefColumn | SpecTableColumn | SpecObjectField;

export type SpecField =
  SpecSimpleColumn | SpecTableColumn | SpecRefColumn | SpecObjectField;

/** First `formatVersion` where a `table` column may sit inside a `table` (decision 10 of stage #4119). */
export const NESTED_TABLES_VERSION = 34;

/** First `formatVersion` where the `object` field exists (decision 6 of stage #4557). */
export const OBJECT_FIELDS_VERSION = 35;

/** First `formatVersion` of the `person` field type, its `multiple` key and `mentions` (decisions 8 and 9 of stage #4149). */
export const MENTIONS_VERSION = 39;

export { NESTING_MAX_DEPTH };

/**
 * `allowedChildren` clause (`formatVersion` 11 only): the types of layer `layer`; with `groups`,
 * only those in one of those groups of the layer.
 */
export interface SpecChildClause {
  layer: string;
  groups?: string[];
}

/** `allowedChildren` item: a type's id or a layer and groups clause. */
export type SpecAllowedChild = string | SpecChildClause;

/**
 * A clause of a slot's `accepts` (`formatVersion` 26 only for `except`): the types the clause covers
 * minus the `except` ids. Only a slot's `accepts` takes it; `allowedChildren` and `accepts.annotations`
 * keep the strict `SpecChildClause`.
 */
export interface SpecSlotClause extends SpecChildClause {
  /** Type ids the clause covers (its layer and, with `groups`, one of its groups) that it leaves out. */
  except?: string[];
}

/** An item of a slot's `accepts`: a type's id or a `{ layer, groups?, except? }` clause. */
export type SpecSlotAccept = string | SpecSlotClause;

/** Group of types of a layer (`formatVersion` 11 only): groups the types under a heading. */
export interface SpecLayerGroup {
  /** Unique within the layer. */
  id: string;
  name: string;
  description?: string;
}

/** Role a child takes in the link with the owner (`formatVersion` 11 only). */
export interface SpecChildRole {
  /** Unique within the type. */
  id: string;
  name: string;
  description?: string;
}

/** Repository where the external documents live (`formatVersion` 11 only); see `doc`. */
export interface SpecDocRepo extends SpecRepo {
  /** Id cited by `doc.repo`: `[a-z0-9-]+`, unique in the specialization. */
  id: string;
}

/** Document of a type that lives in a repository declared in `docRepos` (v11). */
export interface SpecDocRef {
  repo: string;
  /** `.md` file relative to the repository root, without `#`. */
  path: string;
}

/** General document of the library, outside any type (`formatVersion` 21 only); see `documents`. */
export interface SpecDocument {
  /** `[a-z0-9-]+`, unique in the specialization. */
  id: string;
  name: string;
  /** A package `.md` or `{ repo, path }` of a `docRepos` repository, like the type's `doc`. */
  doc: string | SpecDocRef;
  /** The design topics the document speaks about (`formatVersion` 29 only), distinct, from the twelve. */
  topics?: string[];
}

/**
 * A slot of the type's component (`formatVersion` 17 only): what it accepts and how many children it
 * holds. Declaring `slots` is what turns on the validation of what goes in each slot.
 */
export interface SpecSlot {
  /** The `id` of a `slot` of the component (the one that has no `id` cannot be declared). */
  id: string;
  /** Shown name; absent = the slot's `label`, else its `id`. */
  name?: string;
  description?: string;
  /** Type ids and layer and group clauses, like `allowedChildren` (plus `except`, from 26); absent = any type. */
  accepts?: SpecSlotAccept[];
  /** Number of children the slot holds, an integer >= 1; absent = no limit. */
  max?: number;
}

export interface SpecAnnotationType {
  id: string;
  name: string;
  description?: string;
  labelField?: string | null;
  requiresOwner?: boolean;
  /** Type ids and, in `formatVersion` 11, layer and group clauses (see `specChildren.ts`). */
  allowedChildren?: SpecAllowedChild[];
  /** Groups of the own layer the type belongs to (`formatVersion` 11 only). */
  groups?: string[];
  /** Roles a child may have in the link with this type (`formatVersion` 11 only). */
  childRoles?: SpecChildRole[];
  /** Label of the role in the UI; absent = "Role" (`formatVersion` 11 only, with `childRoles`). */
  childRolesLabel?: string;
  fields: SpecField[];
  /** Groups of fields shown as subheadings in Details (`formatVersion` 26 only). */
  fieldGroups?: SpecFieldGroup[];
  /** The component's slots with what they accept (`formatVersion` 17 only). */
  slots?: SpecSlot[];
  /** Role, accessible label, touch target and parts (`formatVersion` 18 only). */
  accessibility?: SpecTypeAccessibility;
  code?: SpecCodeMap;
  /** Origin elements the type corresponds to (`formatVersion` 3 onward). */
  sources?: SpecTypeSource[];
  /** Package path of the `.json` component that draws the type (`formatVersion` 4 only). */
  component?: string;
  /**
   * `.md` document of the type: a package path (`formatVersion` 4 onward) or, in
   * `formatVersion` 11, `{ repo, path }` of a repository declared in `docRepos`.
   */
  doc?: string | SpecDocRef;
  /**
   * `.md` package path of the type's free section on the Catalog's component page (`formatVersion` 38
   * only; the section is placed by `catalogPage.sections`). A package file only, never `{ repo, path }`.
   */
  notes?: string;
  /** Examples of the type (`formatVersion` 4 only). */
  examples?: SpecExample[];
  /**
   * The type's instance is a **floating** marking (`formatVersion` 7 only): it lives on the
   * canvas, outside the containment tree, and is drawn above everything. Absent = `false`.
   */
  floating?: boolean;
  /**
   * The type's instance is a **decorative** marking (`formatVersion` 25 only): a child like any
   * marking, never a parent (a frame, a bracket or a divider drawn in its space). Not together with
   * `floating` or `structural`, nor on an arrow-only type. Absent = `false`.
   */
  decorative?: boolean;
  /**
   * Where the annotation applies (`formatVersion` 7 only): `marking` (default), `arrow` or both.
   * An arrow-only type has no `component` or `floating`: the arrow has no component drawing.
   */
  appliesTo?: SpecAppliesTo[];
  /** When to use the type, as written (`formatVersion` 30 only; checked by `checkUsage`). */
  usage?: SpecUsage;
  /** Example styles: named sets of values for the type's fields (`formatVersion` 31 only; `checkStyles`). */
  styles?: SpecStyle[];
  /** The look of the arrows that leave or reach a marking of the type (`formatVersion` 36 only; `checkArrows`). */
  arrows?: SpecArrows;
  /** Notices of the type (`formatVersion` 10 only). */
  notices?: SpecNotice[];
  /**
   * The type groups and does not draw (`formatVersion` 15 only): no `component`; the marking does
   * not show the name header and the outline only appears on hover or when selected. Absent = `false`.
   */
  structural?: boolean;
  /**
   * The container classes the type is meant for, set id → class ids (`formatVersion` 21 only);
   * checked as a pending item (OR inside a set, AND across sets).
   */
  appliesIn?: SpecAppliesIn;
}

/** Items an annotation type applies to (ME4, decision 14). */
export type SpecAppliesTo = 'marking' | 'arrow';
export const SPEC_APPLIES_TO: readonly SpecAppliesTo[] = ['marking', 'arrow'];

/**
 * Does the type apply to this item? Without `appliesTo` (or in the old specialization), only
 * markings; a type declared only for the arrow does not apply to the marking.
 */
export function typeAppliesTo(
  type: Pick<SpecAnnotationType, 'appliesTo'>,
  kind: SpecAppliesTo,
): boolean {
  return (type.appliesTo ?? ['marking']).includes(kind);
}

/** Container preset of the specialization (`formatVersion` 6 only): initial size and background. */
export interface SpecContainer {
  /** `[a-z0-9-]+`, unique in the specialization. */
  id: string;
  name: string;
  /** Pixels, integer from 1 to `MAX_CONTAINER_SIZE`. */
  width: number;
  height: number;
  /** `#RRGGBB` or (`formatVersion` 23) `{ "$token": "<name>" }`, a color token of this specialization; absent = white. */
  background?: string | { $token: string };
  /** The choice the size carries, set id → class id, chosen sets only (`formatVersion` 21 only). */
  classes?: SpecContainerChoice;
}

export interface SpecLayer {
  id: string;
  name: string;
  color: string;
  /** Name of an icon of the specialization's own `icons` set; having it makes the layer a marker (`formatVersion` 44 only). */
  icon?: string;
  /** Groups of types of the layer, in the order of the headings (`formatVersion` 11 only). */
  groups?: SpecLayerGroup[];
  annotationTypes: SpecAnnotationType[];
}

export interface Spec {
  format: typeof SPEC_FORMAT | typeof LEGACY_SPEC_FORMAT;
  formatVersion: SpecFormatVersion;
  id: string;
  name: string;
  version: number;
  description?: string;
  platforms?: SpecPlatform[];
  /** Repositories of the external documents (`formatVersion` 11 only). */
  docRepos?: SpecDocRepo[];
  /** Presets of the New container dialog (`formatVersion` 6 only). */
  containers?: SpecContainer[];
  layers: SpecLayer[];
  /** Fonts of the package (`formatVersion` 4 only). */
  fonts?: SpecFont[];
  /** Executable origins, validated by `parseOrigins` (`formatVersion` 4 only). */
  origins?: SpecOrigin[];
  /** Version contract (`formatVersion` 4 only). */
  migrations?: SpecMigration[];
  /** Design tokens (color, number, family) per mode, read by `$token` (`formatVersion` 15 only). */
  tokens?: SpecTokens;
  /** Package `.json` file with the icon set (`mapping-icons`; `formatVersion` 15 only). */
  icons?: string;
  /** Field models of the signature sheets (`formatVersion` 16 to 44 only); accepted and never read. */
  fieldModels?: unknown;
  /** Minimum touch target of the interactive types (`formatVersion` 18 only). */
  accessibility?: SpecAccessibility;
  /** File formats handled by a plugin of the package (`formatVersion` 20 only). */
  fileFormats?: SpecFileFormat[];
  /** Sets of container classes, computed by size or chosen per container (`formatVersion` 21 only). */
  containerClasses?: SpecContainerClassSet[];
  /** General documents of the library: conventions, glossary (`formatVersion` 21 only). */
  documents?: SpecDocument[];
  /** The library's design rules, as written (`formatVersion` 29 only; checked by `checkDesign`). */
  design?: SpecDesign;
  /** The library's screen patterns, as written (`formatVersion` 32 only; checked by `checkPatterns`). */
  patterns?: SpecPattern[];
  /** The Catalog's component page layout, as written (`formatVersion` 33 only; checked by `checkCatalogPage`). */
  catalogPage?: SpecCatalogPage;
  /** The inline text formats, as written (`formatVersion` 40 only; checked by `checkInlineFormats`). */
  inlineFormats?: SpecInlineFormat[];
}

const KEY_RE = /^[A-Za-z0-9_]+$/;
const TAG_RE = /^[a-z0-9-]+$/;
/** Format of a platform id (`platforms[].id`, keys of `code` and of `platformRepos`). */
export const PLATFORM_ID_RE = /^[a-z0-9-]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const nonEmpty = z.string().min(1, 'cannot be empty');
const color = z.string().regex(HEX_COLOR_RE, 'invalid color; use the format #RRGGBB');
const tag = z.string().regex(TAG_RE, 'invalid tag; use [a-z0-9-]+');
const tags = z.array(tag);

const key = z
  .string()
  .regex(KEY_RE, 'invalid key; use only [A-Za-z0-9_], without spaces')
  .refine((k) => !k.startsWith('_'), 'a key cannot start with "_" (reserved)');

const platformId = z
  .string()
  .regex(PLATFORM_ID_RE, 'invalid platform id; use [a-z0-9-]+');

// The removed type is still accepted here so the field can be read and ignored (`dropRemovedFields`).
const fieldType = z.enum(
  [
    'string',
    'number',
    'date',
    'enum',
    'color',
    'icon',
    'person',
    'tagSet',
    'table',
    'object',
    'ref',
    REMOVED_FIELD_TYPE,
  ],
  {
    error: (issue) =>
      typeof issue.input === 'string'
        ? specMsg('spec.fieldTypeInvalid', { value: issue.input }).text
        : 'required',
  },
);

/** `true` for an existing date in ISO format `YYYY-MM-DD`. */
export function isIsoDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}

const dateString = z
  .string()
  .regex(DATE_RE, 'invalid date; use YYYY-MM-DD')
  .refine(isIsoDate, 'nonexistent date');

/** Package file path with the given extension (or one of the extensions). */
function packagePath(ext: string | readonly string[]) {
  return z.string({ error: () => 'must be text' }).superRefine((path, ctx) => {
    const error = packagePathError(path, ext);
    if (error !== undefined) addSpecIssue(ctx, [], packagePathMsg(error));
  });
}

const typeSourceShape = z
  .object({
    system: nonEmpty,
    id: nonEmpty.optional(),
    name: nonEmpty.optional(),
    slot: nonEmpty.optional(),
    ignore: z.array(nonEmpty).optional(),
    // `formatVersion` 16 only (`specSignature.ts`).
    signature: packagePath('.json').optional(),
  })
  .strict()
  .refine((s) => s.id !== undefined || s.name !== undefined, 'needs "id" or "name"');

// `name` and `path` are optional here; which one is required depends on whether the `system` is in
// `origins` (cross rule, `checkFieldSources`).
const fieldSourceShape = z
  .object({
    system: nonEmpty,
    name: nonEmpty.optional(),
    path: nonEmpty.optional(),
    values: z.record(z.string(), nonEmpty).optional(),
  })
  .strict();

const acceptsSchema = z
  .object({
    tags: tags.optional(),
    free: z.boolean().optional(),
    // `formatVersion` 14 only; the items use the form and the resolver of `allowedChildren`.
    annotations: z
      .array(z.lazy(() => allowedChildShape))
      .refine(
        (a) => a.length > 0,
        'cannot be empty; remove the key or list at least one item',
      )
      .optional(),
  })
  .strict()
  .refine(
    (a) =>
      (a.tags?.length ?? 0) > 0 || a.free === true || (a.annotations?.length ?? 0) > 0,
    'needs at least one tag, "free": true or "annotations"',
  );

const noticeShape = z
  .object({
    kind: z.enum(SPEC_NOTICE_KINDS, {
      error: (issue) =>
        issue.input === undefined
          ? 'required'
          : typeof issue.input === 'string'
            ? specMsg('spec.noticeKindInvalid', { value: issue.input }).text
            : 'must be "removed", "deprecated", "diverges" or "pending"',
    }),
    message: z
      .string({
        error: (issue) => (issue.input === undefined ? 'required' : 'must be text'),
      })
      .refine((m) => m.trim() !== '', 'cannot be empty'),
    since: dateString.optional(),
    ref: nonEmpty.optional(),
  })
  .strict();

const noticesShape = z.array(noticeShape);

/** Two notices with the same `kind` and the same `message` in the same `notices` (v10). */
function checkNotices(
  notices: readonly { kind: string; message: string }[] | undefined,
  ctx: z.RefinementCtx,
  path: (string | number)[],
  key = 'notices',
): void {
  const seen = new Set<string>();
  (notices ?? []).forEach((notice, i) => {
    const id = `${notice.kind}\u0000${notice.message}`;
    if (seen.has(id)) {
      ctx.addIssue({
        code: 'custom',
        path: [...path, key, i],
        message: 'repeated notice',
      });
    }
    seen.add(id);
  });
}

/** Shape of a field (column or top-level field); cross rules come further down. */
const fieldShape = z
  .object({
    key,
    label: z.string().min(1).optional(),
    type: fieldType,
    required: z.boolean().optional(),
    default: z.unknown().optional(),
    options: z.array(z.string()).optional(),
    // A text, a number (on a `number`) or (`formatVersion` 23) a group of tokens; which of them a list takes and
    // the versions are checked by `checkTokenSuggestions`. Any number passes here, so that a non-finite one gets
    // the item's own message.
    suggestions: z
      .array(
        z.union([
          z.string(),
          z.custom<number>((value) => typeof value === 'number'),
          z.object({ $tokens: z.string() }).strict(),
        ]),
      )
      .optional(),
    linkedRef: z.string().optional(),
    // `formatVersion` 28 (the version and the type are checked by `checkCompletion`).
    completion: completionShape.optional(),
    columns: z.array(z.unknown()).optional(),
    // `formatVersion` 35, an `object` only (the version is `checkNoObjects`, the type `checkField`).
    fields: z.array(z.unknown()).optional(),
    tags: tags.optional(),
    rowLabel: z.string().optional(),
    accepts: acceptsSchema.optional(),
    // Only existed on the removed type: accepted there (where it is ignored) and refused in the others.
    platforms: z.unknown().optional(),
    description: z.string().optional(),
    sources: z.array(fieldSourceShape).optional(),
    notices: noticesShape.optional(),
    // `formatVersion` 24, top-level fields only (a column is an error, the version a gate in `checkNoCodeOnly`).
    codeOnly: z.boolean().optional(),
    // `formatVersion` 26, top-level fields only (a column is an error in `checkField`, the version a gate
    // in `checkFieldDisplay`).
    group: z.string().optional(),
    visibleWhen: visibleWhenShape.optional(),
    // `formatVersion` 31, top-level fields only (a column or a `ref` is an error in `checkField`, the version
    // a gate in `checkNoV31Keys`).
    appearance: z.boolean().optional(),
    // `formatVersion` 39 (the version is a gate in `checkNoV39Keys`; the field type and a column are `checkField`).
    multiple: z.boolean().optional(),
    mentions: z.boolean().optional(),
    // `SPEC_FIELD_RESOURCES_FORMAT_VERSION` (the version is a gate in `checkNoFieldResources`; the field type, the
    // placement and the values are `checkFieldResources`).
    placeholder: z.string().optional(),
    swatches: z.array(z.unknown()).optional(),
    // The same version: `customColumns` and `sections` on a top-level table, `fixed` on a column of one
    // (`checkFieldResources` and `checkCustomColumnMember`).
    customColumns: z.boolean().optional(),
    sections: z.boolean().optional(),
    fixed: z.boolean().optional(),
    // The same version: the set of a `tagSet` field (the field type, its placement and the shape are `checkTagSetKeys`).
    set: z.string().optional(),
  })
  .strict();

export type RawField = z.infer<typeof fieldShape>;

/**
 * Why `value` does not work as the value of a field of type `type` (a field's `default`, the
 * `default` of a `fill-field` step, the value of an example); `undefined` if it works.
 */
function valueProblem(
  type: string,
  options: readonly string[] | undefined,
  value: unknown,
  multiple?: boolean,
): string | undefined {
  switch (type) {
    case 'string':
      return typeof value === 'string' ? undefined : 'must be text';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
        ? undefined
        : 'the value must be a number';
    case 'date':
      return dateString.safeParse(value).success
        ? undefined
        : 'must be a valid date YYYY-MM-DD';
    case 'enum':
      return typeof value === 'string' && (options ?? []).includes(value)
        ? undefined
        : 'must be one of the options';
    case 'color':
      return isColorValue(value) ? undefined : 'must be a color #RRGGBB';
    case 'icon':
      return isIconValue(value) ? undefined : ICON_NAME_PROBLEM;
    case 'tagSet':
      return Array.isArray(value) &&
        value.every((v) => typeof v === 'string' && v !== '') &&
        new Set(value).size === value.length
        ? undefined
        : 'must be a list of tag ids with no repeats';
    case 'table':
      return 'does not exist for table';
    case 'object':
      return 'does not exist for object';
    case 'ref':
      return 'does not exist for ref';
    case 'person':
      return personValueProblem(multiple === true, value) === null
        ? undefined
        : multiple === true
          ? 'must be a list of emails with no repeats'
          : 'must be an email';
    default:
      return undefined;
  }
}

/**
 * `suggestions` (v8): non-empty list, up to 200 unique, non-empty texts without edge spaces. The
 * `{ "$tokens": … }` items (v23) are checked by `checkTokenSuggestions`; here only the texts are.
 */
function checkSuggestions(
  list: readonly (string | number | object)[],
  add: (sub: string, message: string | SpecMsg) => void,
): void {
  if (list.length === 0) {
    add('suggestions', 'cannot be empty; remove the key or list at least one suggestion');
    return;
  }
  const suggestions = list.filter((x): x is string => typeof x === 'string');
  if (suggestions.length > MAX_SUGGESTIONS) {
    add('suggestions', specMsg('spec.suggestionsMax', { max: MAX_SUGGESTIONS }));
  }
  if (suggestions.some((x) => x === ''))
    add('suggestions', 'suggestions cannot be empty');
  if (suggestions.some((x) => x !== x.trim())) {
    add('suggestions', 'suggestions cannot have spaces at the start or the end');
  }
  if (new Set(suggestions).size !== suggestions.length) {
    add('suggestions', 'repeated suggestions');
  }
}

/**
 * The `suggestions` key of a field or column. A number list only has its size checked here; its items and version,
 * like the items of the wrong kind in a text list, are `checkTokenSuggestions`'.
 */
function checkSuggestionsKey(
  type: string,
  list: readonly (string | number | object)[],
  add: (sub: string, message: string | SpecMsg) => void,
): void {
  if (type === 'string') checkSuggestions(list, add);
  else if (type !== 'number') {
    add('suggestions', specMsg('spec.onlyStringOrNumberField'));
  } else if (list.length === 0) {
    add('suggestions', specMsg('spec.suggestionsEmpty'));
  } else if (list.length > MAX_SUGGESTIONS) {
    add('suggestions', specMsg('spec.suggestionsMax', { max: MAX_SUGGESTIONS }));
  }
}

/** The most colors a `swatches` palette lists. */
export const SWATCHES_MAX = 24;

/**
 * `customColumns`, `sections` and `fixed` of the field itself: the first two only on a top-level `table`
 * (`spec.customColumnsNested` on a nested one, "only allowed in a table" on another type), `fixed` only on a column
 * (the parent's `customColumns` is `checkCustomColumnMember`).
 */
function checkTableKeys(
  field: RawField,
  scope: FieldScope,
  add: (sub: (string | number)[], message: string | SpecMsg) => void,
): void {
  for (const key of ['customColumns', 'sections'] as const) {
    if (field[key] === undefined) continue;
    if (field.type !== 'table') add([key], 'only allowed in a table');
    else if (scope.parent !== 'type') add([key], specMsg('spec.customColumnsNested'));
  }
  if (field.fixed !== undefined && scope.parent !== 'table') {
    add(['fixed'], specMsg('spec.fixedNeedsCustomColumns'));
  }
}

/**
 * A column of a `customColumns` table (`SPEC_FIELD_RESOURCES_FORMAT_VERSION`): a `string` or `number` column
 * (`spec.customColumnType`), `required` only when it is also `fixed` (`spec.requiredNotFixed`); `fixed` needs the
 * table's `customColumns` (`spec.fixedNeedsCustomColumns`).
 */
function checkCustomColumnMember(
  member: RawField,
  table: RawField,
  ctx: z.RefinementCtx,
  at: (string | number)[],
): void {
  if (table.type !== 'table') return;
  const add = (sub: string, message: SpecMsg) => addSpecIssue(ctx, [...at, sub], message);
  if (table.customColumns !== true) {
    if (member.fixed !== undefined) add('fixed', specMsg('spec.fixedNeedsCustomColumns'));
    return;
  }
  if (member.type !== 'string' && member.type !== 'number') {
    add('type', specMsg('spec.customColumnType', { type: member.type }));
  }
  if (member.required === true && member.fixed !== true) {
    add('required', specMsg('spec.requiredNotFixed'));
  }
}

/**
 * `placeholder` and `swatches` (`SPEC_FIELD_RESOURCES_FORMAT_VERSION`; the version is `checkNoFieldResources`):
 * `placeholder` only on a top-level `string` field and not empty; `swatches` only on a `color` field or column, 1 to
 * `SWATCHES_MAX` distinct `#RRGGBB` values (compared without case).
 */
function checkFieldResources(
  field: RawField,
  scope: FieldScope,
  ctx: z.RefinementCtx,
  path: (string | number)[],
): void {
  const add = (sub: (string | number)[], message: string | SpecMsg) =>
    addSpecIssue(ctx, [...path, ...sub], message);
  if (field.placeholder !== undefined) {
    if (scope.parent !== 'type') add(['placeholder'], specMsg('spec.topLevelOnly'));
    else if (field.type !== 'string') {
      add(['placeholder'], specMsg('spec.onlyStringField'));
    } else if (field.placeholder === '') add(['placeholder'], specMsg('spec.notEmpty'));
  }
  checkTableKeys(field, scope, add);
  const { swatches } = field;
  if (swatches === undefined) return;
  if (field.type !== 'color') {
    add(['swatches'], specMsg('spec.swatchesOnlyColor'));
    return;
  }
  if (swatches.length === 0 || swatches.length > SWATCHES_MAX) {
    add(['swatches'], specMsg('spec.swatchesCount', { max: SWATCHES_MAX }));
  }
  const seen = new Set<string>();
  swatches.forEach((value, i) => {
    if (typeof value !== 'string')
      return add(['swatches', i], specMsg('spec.mustBeText'));
    if (!isColorValue(value)) {
      return add(['swatches', i], specMsg('spec.notAColor', { value }));
    }
    const key = value.toLowerCase();
    if (seen.has(key)) add(['swatches', i], specMsg('spec.swatchesRepeated', { value }));
    seen.add(key);
  });
}

/** The shape of the `set` of a `tagSet` field: lowercase letters, digits and hyphens, not starting with a hyphen. */
export const TAG_SET_RE = /^[a-z0-9][a-z0-9-]*$/;

/**
 * `tagSet` and `set` (`SPEC_FIELD_RESOURCES_FORMAT_VERSION`; the version is `checkNoFieldResources`): the type needs a
 * `set` of the shape `TAG_SET_RE` and only it takes one (`spec.tagSetKey`), it is a top-level field only
 * (`spec.tagSetTopLevel`), and it takes no `default`, `options`, `required`, `tags` or `appearance: true`.
 */
function checkTagSetKeys(
  field: RawField,
  column: boolean,
  add: (sub: string, message: string | SpecMsg) => void,
): void {
  if (field.type !== 'tagSet') {
    if (field.set !== undefined) add('set', specMsg('spec.tagSetKey'));
    return;
  }
  if (column) add('type', specMsg('spec.tagSetTopLevel'));
  if (field.set === undefined || !TAG_SET_RE.test(field.set)) {
    add('set', specMsg('spec.tagSetKey'));
  }
  const refused: [string, boolean][] = [
    ['default', field.default !== undefined],
    ['options', field.options !== undefined],
    ['required', field.required === true],
    ['tags', field.tags !== undefined],
    ['appearance', field.appearance === true],
  ];
  for (const [key, present] of refused) {
    if (present) add(key, specMsg('spec.notAllowedForFieldType'));
  }
}

/**
 * `person` and `mentions` (`formatVersion` 39; the version is `checkNoV39Keys`): `multiple` only on a `person`
 * field, `mentions` only on a `string` field, and both only on a top-level field. A `person` takes no `tags`.
 */
function checkPersonKeys(
  field: RawField,
  column: boolean,
  add: (sub: string, message: string | SpecMsg) => void,
): void {
  const { type } = field;
  if (column && type === 'person') add('type', specMsg('spec.topLevelOnly'));
  if (field.multiple !== undefined && type !== 'person') {
    add('multiple', specMsg('spec.onlyPersonField'));
  }
  if (field.mentions !== undefined) {
    if (column) add('mentions', specMsg('spec.topLevelOnly'));
    else if (type !== 'string') add('mentions', specMsg('spec.onlyStringField'));
  }
  if (type === 'person' && field.tags !== undefined) {
    add('tags', specMsg('spec.notAllowedForFieldType'));
  }
}

/**
 * Where a field sits: `parent` is the kind of its container (`type` = a top-level field, `table` = a column,
 * `object` = an inner field of an `object`), `viaTable` whether a `table` is anywhere on its path (the rows are
 * then the reference targets, so a simple field takes no `tags`).
 */
interface FieldScope {
  parent: 'type' | 'table' | 'object';
  viaTable: boolean;
}

const TOP_SCOPE: FieldScope = { parent: 'type', viaTable: false };

/**
 * Validates a field at `scope` (a column: simple types, `ref` and, from `formatVersion` 34, `table`; an inner field
 * of an object: any type, from `formatVersion` 35 `object` too; the versions and the depth are `checkNestedTables`,
 * `checkNoObjects` and `checkMembers`).
 */
function checkField(
  field: RawField,
  ctx: z.RefinementCtx,
  path: (string | number)[],
  scope: FieldScope,
  siblings: ReadonlyMap<string, string>,
): void {
  const column = scope.parent !== 'type';
  const add = (sub: string, message: string | SpecMsg) =>
    addSpecIssue(ctx, [...path, sub], message);
  const add2 = (sub: (string | number)[], message: string | SpecMsg) =>
    addSpecIssue(ctx, [...path, ...sub], message);

  const { type } = field;
  if (column && type === REMOVED_FIELD_TYPE) {
    add(
      'type',
      specMsg(
        scope.parent === 'object'
          ? 'spec.innerTypeNotAllowed'
          : 'spec.columnTypeNotAllowed',
        { type },
      ),
    );
    return;
  }
  // Removed type: the whole field is ignored (with a warning from whoever imports), nothing is checked.
  if (type === REMOVED_FIELD_TYPE) return;
  checkNotices(field.notices, ctx, path);
  checkFieldResources(field, scope, ctx, path);
  if (type === 'object') {
    checkPersonKeys(field, column, add);
    checkTagSetKeys(field, column, add);
    checkObjectField(field, ctx, path, scope);
    return;
  }
  if (type === 'enum') {
    const options = field.options;
    if (!options || options.length === 0) {
      add('options', 'required and not empty in an enum');
    } else {
      if (options.some((o) => o === '')) add('options', 'options cannot be empty');
      if (new Set(options).size !== options.length) add('options', 'repeated options');
    }
  } else if (field.options !== undefined) {
    add('options', 'only allowed in an enum');
  }

  if (field.suggestions !== undefined) {
    checkSuggestionsKey(type, field.suggestions, add);
  }

  if (field.linkedRef !== undefined) {
    if (type !== 'string') {
      add('linkedRef', 'only allowed in a string field or column');
    } else {
      const target = siblings.get(field.linkedRef);
      const key = field.linkedRef;
      if (target === undefined) {
        add('linkedRef', specMsg(linkedRefMissing(scope), { key }));
      } else if (target !== 'ref') {
        add(
          'linkedRef',
          specMsg(
            scope.parent === 'table'
              ? 'spec.linkedRefNotRefColumn'
              : 'spec.linkedRefNotRefField',
            {
              key,
            },
          ),
        );
      }
    }
  }

  if (type !== 'table') {
    if (field.columns !== undefined) add('columns', 'only allowed in a table');
    if (field.rowLabel !== undefined) add('rowLabel', 'only allowed in a table');
  }
  if (field.fields !== undefined) add('fields', specMsg('spec.onlyObject'));
  if (type !== 'ref' && field.accepts !== undefined) {
    add('accepts', 'only allowed in a ref');
  }
  if (field.platforms !== undefined) {
    add('platforms', 'not allowed in this field type');
  }

  if (field.default !== undefined) {
    // A `person` takes no default (the person is not known when the type is written), as a `ref` takes none.
    const problem =
      type === 'person'
        ? 'does not exist for person'
        : valueProblem(type, field.options, field.default);
    if (problem !== undefined) add('default', problem);
  }

  if (type === 'ref') {
    if (!field.accepts) add('accepts', 'required in a ref');
    if (field.tags !== undefined) add('tags', 'a ref cannot have tags');
  }
  checkPersonKeys(field, column, add);
  checkTagSetKeys(field, column, add);
  (field.sources ?? []).forEach((source, i) => {
    if (source.values === undefined) return;
    // An `icon` field takes `values` from `SPEC_ROWS_ICONS_FORMAT_VERSION` (the version is `checkNoIconValues`).
    if (type !== 'enum' && type !== 'icon') {
      add2(['sources', i, 'values'], 'only allowed in enum fields');
      return;
    }
    for (const [from, to] of Object.entries(source.values)) {
      if (type === 'icon') {
        if (!isIconValue(to)) add2(['sources', i, 'values', from], ICON_NAME_PROBLEM);
      } else if (!(field.options ?? []).includes(to)) {
        add2(['sources', i, 'values', from], specMsg('spec.notInOptions', { value: to }));
      }
    }
  });

  checkPlacement(field, add, scope);
  if (type === 'table' && column) return;
  if (scope.parent === 'table' && field.tags !== undefined) {
    add('tags', 'columns have no tags; use "tags" on the table');
  } else if (scope.viaTable && field.tags !== undefined) {
    add('tags', specMsg('spec.innerNoTags'));
  }
}

/** The text for a `linkedRef` that names no sibling: a table column, an inner field or a top-level field. */
function linkedRefMissing(
  scope: FieldScope,
): 'spec.linkedRefNotColumn' | 'spec.linkedRefNotInnerField' | 'spec.notTypeField' {
  if (scope.parent === 'table') return 'spec.linkedRefNotColumn';
  return scope.parent === 'object' ? 'spec.linkedRefNotInnerField' : 'spec.notTypeField';
}

/**
 * The keys that belong on a top-level field: a column takes none of them; an inner field of an object takes
 * `visibleWhen` (its siblings are checked by `checkInnerConditions`) but not `group`, `codeOnly` or `appearance`.
 */
function checkPlacement(
  field: RawField,
  add: (sub: string, message: string | SpecMsg) => void,
  scope: FieldScope,
): void {
  if (scope.parent === 'type') {
    if (field.type === 'ref' && field.appearance !== undefined) {
      add('appearance', specMsg('spec.appearanceOnRef'));
    }
    return;
  }
  const keys = ['codeOnly', 'group', 'visibleWhen', 'appearance'] as const;
  for (const sub of keys) {
    if (field[sub] === undefined) continue;
    if (scope.parent === 'object') {
      if (sub !== 'visibleWhen') add(sub, specMsg('spec.topLevelFieldOnly'));
    } else {
      add(sub, specMsg('spec.topLevelOnly'));
    }
  }
}

/** The keys an `object` refuses: its inner fields carry them. */
const OBJECT_REFUSED_KEYS = [
  'required',
  'default',
  'options',
  'accepts',
  'tags',
  'rowLabel',
] as const;

/**
 * An `object` field (`formatVersion` 35): the keys it refuses, its placement and its `sources`; its inner fields
 * are `checkMembers`.
 */
function checkObjectField(
  field: RawField,
  ctx: z.RefinementCtx,
  path: (string | number)[],
  scope: FieldScope,
): void {
  const add = (sub: string, message: string | SpecMsg) =>
    addSpecIssue(ctx, [...path, sub], message);
  for (const key of OBJECT_REFUSED_KEYS) {
    if (field[key] !== undefined) add(key, specMsg('spec.objectKeyNotAllowed', { key }));
  }
  if (field.columns !== undefined) add('columns', 'only allowed in a table');
  if (field.suggestions !== undefined) {
    add('suggestions', specMsg('spec.onlyStringOrNumberField'));
  }
  if (field.linkedRef !== undefined) {
    add('linkedRef', 'only allowed in a string field or column');
  }
  if (field.platforms !== undefined) add('platforms', 'not allowed in this field type');
  (field.sources ?? []).forEach((source, i) => {
    if (source.values !== undefined) {
      addSpecIssue(ctx, [...path, 'sources', i, 'values'], 'only allowed in enum fields');
    }
  });
  checkPlacement(field, add, scope);
}

/** The zod issues carry the `input`, which the default text's `received` comes from (not the model). */
const REPORT_INPUT = { reportInput: true } as const;

/** Validates and normalizes the fields of a type (including table columns). */
type ColumnParse = ReturnType<typeof fieldShape.safeParse>;
let columnParses = new WeakMap<object, ColumnParse>();

/** Reads a `table` column by the shape of the fields; the same column is read only once. */
function parseColumn(raw: unknown): ColumnParse {
  if (typeof raw !== 'object' || raw === null) {
    return fieldShape.safeParse(raw, REPORT_INPUT);
  }
  let hit = columnParses.get(raw);
  if (hit === undefined) {
    hit = fieldShape.safeParse(raw, REPORT_INPUT);
    columnParses.set(raw, hit);
  }
  return hit;
}

function checkFields(
  fields: RawField[],
  ctx: z.RefinementCtx,
  path: (string | number)[],
): void {
  const seen = new Set<string>();
  const siblings = new Map(fields.map((f) => [f.key, f.type as string]));
  fields.forEach((field, i) => {
    const p = [...path, i];
    if (seen.has(field.key)) {
      addSpecIssue(ctx, [...p, 'key'], specMsg('spec.keyRepeated', { key: field.key }));
    }
    seen.add(field.key);
    checkField(field, ctx, p, TOP_SCOPE, siblings);
    if (field.type === 'table' || field.type === 'object') {
      checkMembers(field, ctx, p, 1, false);
    }
  });
}

/** The key that holds the members of a container field: a table's `columns`, an object's `fields`. */
const membersKey = (parent: RawField): 'columns' | 'fields' =>
  parent.type === 'object' ? 'fields' : 'columns';

/** The sibling types of the members of a container, read before each member is checked. */
function memberTypes(list: readonly unknown[]): Map<string, string> {
  const types = new Map<string, string>();
  for (const raw of list) {
    if (isRecord(raw) && typeof raw.key === 'string' && typeof raw.type === 'string') {
      types.set(raw.key, raw.type);
    }
  }
  return types;
}

/**
 * The members of a `table` (its columns) or of an `object` (its inner fields) at `depth` (the top-level field is
 * 1): each one by `checkField`, the keys, then for a table `rowLabel` and `tags`, for an object the conditions of
 * its fields, and the containers among them recursively. A table or an object that would be level
 * `NESTING_MAX_DEPTH + 1` is `spec.nestingTooDeep` at its `type`, and its content is not read.
 */
function checkMembers(
  parent: RawField,
  ctx: z.RefinementCtx,
  p: (string | number)[],
  depth: number,
  parentViaTable: boolean,
): void {
  const key = membersKey(parent);
  const list = parent[key];
  if (!list || list.length === 0) {
    const required =
      key === 'fields'
        ? 'required and not empty in an object'
        : 'required and not empty in a table';
    ctx.addIssue({ code: 'custom', path: [...p, key], message: required });
    return;
  }
  const scope: FieldScope = {
    parent: parent.type === 'object' ? 'object' : 'table',
    viaTable: parentViaTable || parent.type === 'table',
  };
  const seen = new Set<string>();
  const types = new Map<string, string>();
  const parsedMembers = new Map<string, RawField>();
  const siblings = memberTypes(list);
  list.forEach((raw, j) => {
    const cp = [...p, key, j];
    const parsed = parseColumn(raw);
    if (!parsed.success) {
      for (const issue of parsed.error.issues)
        forwardIssue(ctx, issue, cp, false, KNOWN_SPEC_MSGS);
      return;
    }
    const member = parsed.data;
    if (seen.has(member.key)) {
      addSpecIssue(ctx, [...cp, 'key'], specMsg('spec.keyRepeated', { key: member.key }));
    } else {
      parsedMembers.set(member.key, member);
    }
    seen.add(member.key);
    types.set(member.key, member.type);
    checkField(member, ctx, cp, scope, siblings);
    checkCustomColumnMember(member, parent, ctx, cp);
    if (member.type === 'table' || member.type === 'object') {
      checkNestedMember(member, ctx, cp, depth + 1, scope.viaTable);
    }
  });
  if (parent.type === 'object')
    checkInnerConditions(list, parsedMembers, ctx, [...p, key]);
  else checkRowLabel(parent, types, ctx, p);
}

/** A `table` or `object` member at `depth`: past `NESTING_MAX_DEPTH` it is `spec.nestingTooDeep` (its content is not read). */
function checkNestedMember(
  member: RawField,
  ctx: z.RefinementCtx,
  at: (string | number)[],
  depth: number,
  viaTable: boolean,
): void {
  if (depth > NESTING_MAX_DEPTH) {
    addSpecIssue(ctx, [...at, 'type'], specMsg('spec.nestingTooDeep', {}));
    return;
  }
  checkMembers(member, ctx, at, depth, viaTable);
}

/** The types an inner `visibleWhen` may cite (the top-level rule: `enum`, `string` and `number`). */
const CITABLE_INNER = new Set(['enum', 'string', 'number']);

/**
 * `visibleWhen` of the inner fields of an object (`formatVersion` 35): it reads only the siblings of the same
 * object (an `enum`, `string` or `number`, never the field itself), with the values of the top-level rule. `required`
 * with `visibleWhen` is allowed here: the subfield is required only while it is shown.
 */
function checkInnerConditions(
  list: readonly unknown[],
  members: ReadonlyMap<string, RawField>,
  ctx: z.RefinementCtx,
  at: (string | number)[],
): void {
  list.forEach((raw, j) => {
    const parsed = parseColumn(raw);
    if (!parsed.success || parsed.data.visibleWhen === undefined) return;
    const when = parsed.data.visibleWhen;
    if (!isRecord(when)) return;
    for (const [key, wanted] of Object.entries(when)) {
      const path = [...at, j, 'visibleWhen', key];
      const problem = innerCiteProblem(key, members.get(key), parsed.data.key);
      if (problem !== undefined) addSpecIssue(ctx, path, problem);
      else checkInnerWhenValues(members.get(key), wanted, path, ctx);
    }
  });
}

/** Why an inner `visibleWhen` cannot cite `key`; `undefined` if it can. */
function innerCiteProblem(
  key: string,
  target: RawField | undefined,
  self: string,
): SpecMsg | undefined {
  if (key.startsWith('$')) return specMsg('spec.visibleWhenInnerKey', { key });
  if (target === undefined) return specMsg('spec.visibleWhenUnknownSibling', { key });
  if (key === self) return specMsg('spec.visibleWhenSelf');
  if (!CITABLE_INNER.has(target.type)) {
    return specMsg('spec.visibleWhenFieldType', { key, type: target.type });
  }
  return undefined;
}

/** The value (or list of values) of an inner condition against the sibling it reads. */
function checkInnerWhenValues(
  target: RawField | undefined,
  wanted: unknown,
  path: (string | number)[],
  ctx: z.RefinementCtx,
): void {
  if (target === undefined) return;
  const one = (value: unknown, at: (string | number)[]) => {
    const problem = innerValueProblem(target, value);
    if (problem !== undefined) addSpecIssue(ctx, at, problem);
  };
  if (!Array.isArray(wanted)) {
    one(wanted, path);
    return;
  }
  if (wanted.length === 0) addSpecIssue(ctx, path, 'cannot be empty');
  wanted.forEach((item, i) => one(item, [...path, i]));
}

function innerValueProblem(target: RawField, value: unknown): SpecMsg | undefined {
  if (target.type === 'string') {
    return typeof value === 'string' ? undefined : specMsg('spec.mustBeText');
  }
  if (target.type === 'number') {
    return typeof value === 'number' && Number.isFinite(value)
      ? undefined
      : specMsg('spec.valueMustBeNumber');
  }
  return typeof value === 'string' && (target.options ?? []).includes(value)
    ? undefined
    : specMsg('spec.notInOptions', { value: String(value) });
}

/** `rowLabel` names a `string` column of its own table, and `tags` need a `rowLabel`. */
function checkRowLabel(
  table: RawField,
  colTypes: ReadonlyMap<string, string>,
  ctx: z.RefinementCtx,
  p: (string | number)[],
): void {
  if ((table.tags?.length ?? 0) > 0 && table.rowLabel === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: [...p, 'rowLabel'],
      message: 'required in a table with tags',
    });
  }
  if (table.rowLabel !== undefined && colTypes.get(table.rowLabel) !== 'string') {
    addSpecIssue(
      ctx,
      [...p, 'rowLabel'],
      specMsg('spec.rowLabelNotStringColumn', { key: table.rowLabel }),
    );
  }
}

/**
 * The new keys of the `code` (and of the `variants` case): those of `formatVersion` 16 (the version
 * and the content are in `specSignature.ts`) and `slots`, of 17 (`checkSlotKeys`).
 */
const signatureKeys = {
  signature: packagePath('.json').optional(),
  ignore: z.array(nonEmpty).optional(),
  calls: z.record(z.string(), nonEmpty).optional(),
  formats: z.record(z.string(), nonEmpty).optional(),
  // `formatVersion` 17 only (`checkSlotKeys`): slot id → parameter name.
  slots: z.record(z.string(), nonEmpty).optional(),
};

const codePathShape = z
  .string({ error: () => 'must be text' })
  .min(1, 'cannot be empty')
  .refine(isValidCodePath, {
    error:
      'invalid path: use a path relative to the repository root, with "/", without "." or ".." and without a drive (e.g. app/src/Main.kt)',
  });

/** `code.<platform>.rows[<table>]`: a constructor or a `map`, one of them (the cross rules are `checkRowsCode`). */
const rowCodeShape = z
  .object({
    symbol: z
      .string({ error: () => 'must be text' })
      .min(1, 'cannot be empty')
      .optional(),
    path: codePathShape.optional(),
    params: z.record(z.string(), nonEmpty).optional(),
    values: z.record(z.string(), z.record(z.string(), nonEmpty)).optional(),
    formats: z.record(z.string(), nonEmpty).optional(),
    map: z
      .object({
        key: nonEmpty,
        value: nonEmpty,
      })
      .strict()
      .optional(),
  })
  .strict();

const rowsShape = z.record(z.string(), rowCodeShape);

/** `code.<platform>.values`: field key → value → code text, or `null` (`SPEC_VALUE_MAPPING_FORMAT_VERSION`, `checkNoNullTranslations`). */
const codeValuesShape = z.record(z.string(), z.record(z.string(), nonEmpty.nullable()));

const codeCaseShape = z
  .object({
    symbol: z
      .string({ error: () => 'must be text' })
      .min(1, 'cannot be empty')
      .optional(),
    path: codePathShape.optional(),
    params: z.record(z.string(), nonEmpty.nullable()).optional(),
    values: codeValuesShape.optional(),
    rows: rowsShape.optional(),
    notes: z.string().optional(),
    ...signatureKeys,
    // A `null` removes the base's entry (`SPEC_NO_SIGNATURES_FORMAT_VERSION`; `checkCaseNulls`).
    slots: z.record(z.string(), nonEmpty.nullable()).optional(),
  })
  .strict();

const codeVariantsShape = z
  .object({
    field: z
      .string({
        error: (issue) => (issue.input === undefined ? 'required' : 'must be text'),
      })
      .min(1, 'cannot be empty'),
    cases: z.record(z.string(), codeCaseShape, {
      error: (issue) => (issue.input === undefined ? 'required' : 'must be an object'),
    }),
  })
  .strict();

const codeEntryShape = z
  .object({
    symbol: z
      .string({
        error: (issue) => (issue.input === undefined ? 'required' : 'must be text'),
      })
      .min(1, 'cannot be empty'),
    path: codePathShape.optional(),
    params: z.record(z.string(), nonEmpty).optional(),
    values: codeValuesShape.optional(),
    rows: rowsShape.optional(),
    notes: z.string().optional(),
    ...signatureKeys,
    variants: codeVariantsShape.optional(),
  })
  .strict();

type RawFieldMap = ReadonlyMap<string, RawField>;

/** The keys of an `enum` column's (or field's) `values` cite its options; of an `icon`'s, icon names. */
function checkTranslationKeys(
  field: { key: string; type: string; options?: string[] },
  translation: Record<string, string | null>,
  base: (string | number)[],
  add: (path: (string | number)[], message: string | SpecMsg) => void,
): void {
  for (const option of Object.keys(translation)) {
    if (field.type === 'icon') {
      if (!isIconValue(option)) add([...base, option], ICON_NAME_PROBLEM);
    } else if (!(field.options ?? []).includes(option)) {
      add(
        [...base, option],
        specMsg('spec.notInOptionsOf', { value: option, field: field.key }),
      );
    }
  }
}

/** One field's `values` of a `code` section: an `enum` cites its options, an `icon` (`SPEC_ROWS_ICONS_FORMAT_VERSION`) icon names. */
function checkCodeTranslation(
  field: RawField,
  translation: Record<string, string | null>,
  base: (string | number)[],
  add: (path: (string | number)[], message: string | SpecMsg) => void,
): void {
  if (field.type !== 'enum' && field.type !== 'icon') {
    add(base, specMsg('spec.codeFieldNotEnum', { key: field.key }));
    return;
  }
  checkTranslationKeys(field, translation, base, add);
}

/** `params`, `values` and `rows` of a `code` section (the base or a case) only cite the type's fields, options and table columns. */
function checkCodeMaps(
  entry: Pick<z.infer<typeof codeCaseShape>, 'params' | 'values' | 'rows'>,
  fields: RawFieldMap,
  base: (string | number)[],
  add: (path: (string | number)[], message: string | SpecMsg) => void,
): void {
  for (const k of Object.keys(entry.params ?? {})) {
    if (!fields.has(k))
      add([...base, 'params', k], specMsg('spec.notTypeField', { key: k }));
  }
  for (const [k, translation] of Object.entries(entry.values ?? {})) {
    const field = fields.get(k);
    if (!field) {
      add([...base, 'values', k], specMsg('spec.notTypeField', { key: k }));
      continue;
    }
    checkCodeTranslation(field, translation, [...base, 'values', k], add);
  }
  if (entry.rows !== undefined) checkRowsCode(entry.rows, fields, base, add);
}

type CodeAdd = (path: (string | number)[], message: string | SpecMsg) => void;

/** A column of a `table` field, as `checkRowCode` reads it. */
interface RowColumn {
  readonly key: string;
  readonly type: string;
  readonly options?: string[];
}

/** The columns of a raw `table` field by key (a malformed member is the field's own error). */
function rowColumns(field: RawField): ReadonlyMap<string, RowColumn> {
  const found = new Map<string, RowColumn>();
  for (const raw of field.columns ?? []) {
    if (isRecord(raw) && typeof raw.key === 'string' && typeof raw.type === 'string') {
      const options = Array.isArray(raw.options)
        ? raw.options.filter((o): o is string => typeof o === 'string')
        : undefined;
      found.set(raw.key, {
        key: raw.key,
        type: raw.type,
        ...(options === undefined ? {} : { options }),
      });
    }
  }
  return found;
}

/** The keys of a map of `rows` (`params`, `formats`) are columns of the table. */
function checkRowColumnKeys(
  map: Readonly<Record<string, unknown>> | undefined,
  columns: ReadonlyMap<string, RowColumn>,
  table: string,
  at: (string | number)[],
  add: CodeAdd,
): void {
  for (const k of Object.keys(map ?? {})) {
    if (!columns.has(k))
      add([...at, k], specMsg('spec.rowsNotColumn', { key: k, table }));
  }
}

/** `values` of a row's code: an `enum` column cites its options, an `icon` column icon names, no other column has them. */
function checkRowValues(
  values: Record<string, Record<string, string>> | undefined,
  columns: ReadonlyMap<string, RowColumn>,
  table: string,
  at: (string | number)[],
  add: CodeAdd,
): void {
  for (const [k, translation] of Object.entries(values ?? {})) {
    const column = columns.get(k);
    const here = [...at, 'values', k];
    if (column === undefined) add(here, specMsg('spec.rowsNotColumn', { key: k, table }));
    else if (column.type !== 'enum' && column.type !== 'icon')
      add(here, specMsg('spec.rowsValuesNotEnum', { key: k }));
    else checkTranslationKeys(column, translation, here, add);
  }
}

/** The `map` of a row's code: two different columns of the table. */
function checkRowMap(
  map: { key: string; value: string },
  columns: ReadonlyMap<string, RowColumn>,
  table: string,
  at: (string | number)[],
  add: CodeAdd,
): void {
  for (const side of ['key', 'value'] as const) {
    if (!columns.has(map[side])) {
      add([...at, 'map', side], specMsg('spec.rowsNotColumn', { key: map[side], table }));
    }
  }
  if (map.key === map.value) add([...at, 'map', 'value'], specMsg('spec.rowsMapSame'));
}

/** One table's row code: exactly one of `symbol` and `map`, and every key cites a column of the table. */
function checkRowCode(
  row: z.infer<typeof rowCodeShape>,
  field: RawField,
  at: (string | number)[],
  add: CodeAdd,
): void {
  const columns = rowColumns(field);
  const table = field.key;
  if ((row.symbol === undefined) === (row.map === undefined)) {
    add(at, specMsg('spec.rowsOneOf'));
  }
  if (row.map !== undefined) {
    checkRowMap(row.map, columns, table, at, add);
    for (const key of ['params', 'path'] as const) {
      if (row[key] !== undefined) add([...at, key], specMsg('spec.rowsMapOnlySymbol'));
    }
  } else {
    checkRowColumnKeys(row.params, columns, table, [...at, 'params'], add);
  }
  checkRowValues(row.values, columns, table, at, add);
  checkRowColumnKeys(row.formats, columns, table, [...at, 'formats'], add);
  for (const [k, format] of Object.entries(row.formats ?? {})) {
    if (columns.has(k) && !format.includes(FORMAT_PLACEHOLDER)) {
      add(
        [...at, 'formats', k],
        specMsg('spec.formatNeedsPlaceholder', { placeholder: FORMAT_PLACEHOLDER }),
      );
    }
  }
}

/** `rows` of a `code` section (the base or a case): each key is a `table` field of the type. */
function checkRowsCode(
  rows: Record<string, z.infer<typeof rowCodeShape>>,
  fields: RawFieldMap,
  base: (string | number)[],
  add: CodeAdd,
): void {
  for (const [key, row] of Object.entries(rows)) {
    const at = [...base, 'rows', key];
    const field = fields.get(key);
    if (field?.type !== 'table') add(at, specMsg('spec.rowsNotTable', { key }));
    else checkRowCode(row, field, at, add);
  }
}

/** `variants`: the field is an `enum` of the type, the cases use its `options`, each case changes something. */
function checkCodeVariants(
  variants: z.infer<typeof codeVariantsShape>,
  fields: RawFieldMap,
  base: (string | number)[],
  add: (path: (string | number)[], message: string | SpecMsg) => void,
): void {
  const vp = [...base, 'variants'];
  const field = fields.get(variants.field);
  let options: readonly string[] | undefined;
  if (!field) {
    add([...vp, 'field'], specMsg('spec.notTypeField', { key: variants.field }));
  } else if (field.type !== 'enum') {
    add([...vp, 'field'], specMsg('spec.codeFieldNotEnum', { key: variants.field }));
  } else {
    options = field.options ?? [];
  }
  const entries = Object.entries(variants.cases);
  if (entries.length === 0) add([...vp, 'cases'], 'declare at least one case');
  for (const [value, kase] of entries) {
    const cp = [...vp, 'cases', value];
    if (options !== undefined && !options.includes(value)) {
      add(cp, specMsg('spec.notInOptionsOf', { value, field: variants.field }));
    }
    if (Object.keys(kase).length === 0) {
      add(cp, 'empty case: declare symbol, path, params, values, rows or notes');
      continue;
    }
    checkCodeMaps(kase, fields, cp, add);
  }
}

/** `params`, `values` and `variants` of each `code` platform only cite the type's fields (and options). */
function checkCode(
  type: { fields: RawField[]; code?: Record<string, z.infer<typeof codeEntryShape>> },
  ctx: z.RefinementCtx,
): void {
  const fields = new Map(type.fields.map((f) => [f.key, f]));
  const add = (path: (string | number)[], message: string | SpecMsg) =>
    addSpecIssue(ctx, path, message);

  for (const [platform, entry] of Object.entries(type.code ?? {})) {
    const base = ['code', platform];
    checkCodeMaps(entry, fields, base, add);
    if (entry.variants !== undefined)
      checkCodeVariants(entry.variants, fields, base, add);
  }
}

const exampleShape = z
  .object({
    name: nonEmpty,
    description: z.string().optional(),
    values: z
      .record(
        z.string(),
        // The list of rows of a `table` field; the rows and cells are checked in
        // `checkExamples`, with the exact message and path.
        z.union(
          [
            z.string(),
            z.number(),
            z.null(),
            z.array(z.unknown()),
            z.record(z.string(), z.unknown()),
          ],
          {
            error:
              'must be text, a number or null (or a list of rows in a table field, or an object in an object field)',
          },
        ),
      )
      .optional(),
    system: nonEmpty.optional(),
    file: packagePath('.json').optional(),
  })
  .strict();

type RawExample = z.infer<typeof exampleShape>;

/** Reports a problem of an example's values at a path inside them, with a text or a catalog message. */
export type ExampleReport = (
  path: (string | number)[],
  message: string | SpecMsg,
) => void;

/** The part of a field the value checks read (a type's field as parsed, or as the raw file has it). */
export interface ExampleField {
  readonly key: string;
  readonly type: string;
  readonly multiple?: boolean | undefined;
  readonly options?: readonly string[] | undefined;
  readonly columns?: readonly unknown[] | undefined;
  /** The inner fields of an `object` (`formatVersion` 35). */
  readonly fields?: readonly unknown[] | undefined;
}

/**
 * The values of a type example (a field's key → its value) against the fields of the type: a key that is not a
 * field, a `ref`, a value of the wrong kind or outside the options, and the rows of a `table`. `report` gets the
 * path inside `values` (`[key]`, or `[key, rowIndex, column]`), under `base`. A pattern file's node `values` use it too.
 */
export function checkExampleValues(
  fields: readonly ExampleField[],
  values: Readonly<Record<string, unknown>>,
  base: (string | number)[],
  report: ExampleReport,
): void {
  const byKey = new Map(
    fields.filter((f) => f.type !== REMOVED_FIELD_TYPE).map((f) => [f.key, f]),
  );
  for (const [k, value] of Object.entries(values)) {
    const field = byKey.get(k);
    const at = [...base, k];
    if (!field) {
      report(at, specMsg('spec.notTypeField', { key: k }));
    } else if (value === null) {
      continue;
    } else if (field.type === 'table' || field.type === 'object') {
      checkExampleContainer(field, value, at, report);
    } else if (field.type === 'ref') {
      report(at, 'a "ref" field takes no value in an example');
    } else {
      const problem = valueProblem(field.type, field.options, value, field.multiple);
      if (problem !== undefined) report(at, problem);
    }
  }
}

/** Unique names and values that fit the fields (the mode is `checkExampleModes`, which knows the version). */
function checkExamples(
  type: { fields: RawField[]; examples?: RawExample[] },
  ctx: z.RefinementCtx,
): void {
  const names = new Set<string>();
  (type.examples ?? []).forEach((example, i) => {
    const p = ['examples', i];
    if (names.has(example.name)) {
      addSpecIssue(
        ctx,
        [...p, 'name'],
        specMsg('spec.exampleNameRepeated', { name: example.name }),
      );
    }
    names.add(example.name);
    checkExampleValues(
      type.fields,
      example.values ?? {},
      [...p, 'values'],
      (path, message) => addSpecIssue(ctx, path, message),
    );
  });
}

/** The value of a `table` (a list of rows) or of an `object` (an object of its inner fields) at `at`. */
function checkExampleContainer(
  field: ExampleField,
  value: unknown,
  at: (string | number)[],
  report: ExampleReport,
): void {
  if (field.type === 'object') {
    checkExampleObject(field, value, at, report);
  } else if (Array.isArray(value)) {
    checkExampleRows(field, value, at, report);
  } else {
    report(at, specMsg('spec.exampleTableNeedsRows'));
  }
}

/** The fields of an example container by key, as parsed (the members that do not parse are left out). */
function exampleMembers(list: readonly unknown[] | undefined): Map<string, RawField> {
  const members = new Map<string, RawField>();
  for (const raw of list ?? []) {
    const member = parseColumn(raw);
    if (member.success) members.set(member.data.key, member.data);
  }
  return members;
}

/** One cell of a row or one inner value of an object: null clears, a `ref` takes none, else by its type. */
function checkExampleCell(
  member: RawField,
  cell: unknown,
  at: (string | number)[],
  report: ExampleReport,
): void {
  if (cell === null) return;
  if (member.type === 'ref') report(at, specMsg('spec.exampleRefCell'));
  else if (member.type === 'table' || member.type === 'object') {
    // A nested table (`formatVersion` 34) or an object (35): checked the same way, with the full path.
    checkExampleContainer(member, cell, at, report);
  } else {
    const problem = valueProblem(member.type, member.options, cell);
    if (problem !== undefined) report(at, problem);
  }
}

/** The value of an `object` field's example: key → value of each inner field, at every level. */
function checkExampleObject(
  field: ExampleField,
  value: unknown,
  path: (string | number)[],
  report: ExampleReport,
): void {
  if (!isRecord(value)) {
    report(path, specMsg('spec.exampleObjectNeedsObject'));
    return;
  }
  const members = exampleMembers(field.fields);
  for (const [key, inner] of Object.entries(value)) {
    const member = members.get(key);
    if (member === undefined) {
      report(
        [...path, key],
        specMsg('spec.exampleNotInnerField', { key, field: field.key }),
      );
    } else {
      checkExampleCell(member, inner, [...path, key], report);
    }
  }
}

/** The rows of a `table` field's example: column → value objects, each cell of the column's type. */
function checkExampleRows(
  field: ExampleField,
  rows: readonly unknown[],
  path: (string | number)[],
  report: ExampleReport,
): void {
  const columns = exampleMembers(field.columns);
  rows.forEach((row, i) => {
    const rowPath = [...path, i];
    if (typeof row !== 'object' || row === null || Array.isArray(row)) {
      report(rowPath, specMsg('spec.exampleRowNotObject'));
      return;
    }
    for (const [key, cell] of Object.entries(row)) {
      const cellPath = [...rowPath, key];
      const column = columns.get(key);
      if (column === undefined) {
        report(cellPath, specMsg('spec.exampleNotColumn', { key, field: field.key }));
      } else {
        checkExampleCell(column, cell, cellPath, report);
      }
    }
  });
}

/** One value of an example style against its field: a scalar by its type, a `table` by its rows. */
function checkStyleValue(
  field: RawField,
  value: unknown,
  path: (string | number)[],
  ctx: z.RefinementCtx,
): void {
  if (field.type === 'table' || field.type === 'object') {
    checkExampleContainer(field, value, path, (at, message) =>
      addSpecIssue(ctx, at, message),
    );
    return;
  }
  const problem = valueProblem(field.type, field.options, value);
  if (problem !== undefined) addSpecIssue(ctx, path, problem);
}

/** `appliesTo`: non-empty, no repetition; an arrow-only type has no `component` or `floating`. */
function checkAppliesTo(
  type: { appliesTo?: SpecAppliesTo[]; component?: string; floating?: boolean },
  ctx: z.RefinementCtx,
): void {
  const { appliesTo } = type;
  if (appliesTo === undefined) return;
  const add = (path: (string | number)[], message: string) =>
    addSpecIssue(ctx, path, message);
  if (appliesTo.length === 0) {
    add(['appliesTo'], 'cannot be empty; use "marking", "arrow" or both');
    return;
  }
  if (new Set(appliesTo).size !== appliesTo.length) {
    add(['appliesTo'], 'repeated values');
  }
  if (!appliesTo.includes('marking')) {
    if (type.component !== undefined) {
      add(['component'], 'an arrow-only type cannot have a component');
    }
    if (type.floating !== undefined) {
      add(['floating'], 'an arrow-only type cannot have floating');
    }
  }
}

/**
 * `decorative: true` (`formatVersion` 25): the instance is a child that is never a parent, so it
 * cannot be `floating` (outside the tree) or `structural` (a grouping type), nor sit on an
 * arrow-only type (an arrow is not a marking).
 */
function checkDecorative(
  type: {
    decorative?: boolean;
    floating?: boolean;
    structural?: boolean;
    appliesTo?: SpecAppliesTo[];
  },
  ctx: z.RefinementCtx,
): void {
  if (type.decorative !== true) return;
  const add = (message: SpecMsg) => addSpecIssue(ctx, ['decorative'], message);
  if (type.floating === true) add(specMsg('spec.decorativeFloating'));
  if (type.structural === true) add(specMsg('spec.decorativeStructural'));
  if (type.appliesTo !== undefined && !type.appliesTo.includes('marking')) {
    add(specMsg('spec.arrowOnlyNoDecorative'));
  }
}

const GROUPS_EMPTY = 'cannot be empty; remove the key or list at least one group';
const EXCEPT_EMPTY = 'cannot be empty; remove the key or list at least one type';
const EXCEPT_LIST = 'must be a list of type ids';
const ALLOWED_CHILD_SHAPE_MESSAGE =
  'must be a type id (text) or a clause { layer, groups }';
const SLOT_ACCEPT_SHAPE_MESSAGE =
  'must be a type id (text) or a clause { layer, groups, except }';
const DOC_SHAPE_MESSAGE = 'must be text (a package file) or an object { repo, path }';

/** Required, non-empty text (the messages of the new v11 objects). */
const requiredText = z
  .string({
    error: (issue) => (issue.input === undefined ? 'required' : 'must be text'),
  })
  .min(1, 'cannot be empty');

const childClauseShape = z
  .object({
    layer: requiredText,
    groups: z.array(nonEmpty, { error: 'must be a list of group ids' }).optional(),
  })
  .strict();

/** Re-emits on `ctx` the issues of an object read by another schema, at the same relative path. */
function forwardIssues(
  result: { success: boolean; error?: { issues: readonly z.core.$ZodIssue[] } },
  ctx: z.RefinementCtx,
): void {
  // The extra property comes out in English, in the mold of the other specialization errors.
  for (const issue of result.error?.issues ?? [])
    forwardIssue(ctx, issue, [], true, KNOWN_SPEC_MSGS);
}

/** A slot's `accepts` clause (`formatVersion` 26 adds `except`): strict like `childClauseShape`. */
const slotClauseShape = z
  .object({
    layer: requiredText,
    groups: z.array(nonEmpty, { error: 'must be a list of group ids' }).optional(),
    except: z.array(nonEmpty, { error: EXCEPT_LIST }).optional(),
  })
  .strict();

/** An item of a list of type ids and clauses: a type's id or a clause read by `shape`. */
function checkClauseItem(
  value: unknown,
  ctx: z.RefinementCtx,
  shape: typeof childClauseShape | typeof slotClauseShape,
  shapeMessage: string,
): void {
  if (typeof value === 'string') {
    if (value === '') ctx.addIssue({ code: 'custom', message: 'cannot be empty' });
    return;
  }
  if (!isRecord(value)) {
    ctx.addIssue({ code: 'custom', message: shapeMessage });
    return;
  }
  const parsed = shape.safeParse(value, REPORT_INPUT);
  forwardIssues(parsed, ctx);
  if (!parsed.success) return;
  const { groups, except } = parsed.data as { groups?: string[]; except?: string[] };
  if (groups?.length === 0) {
    ctx.addIssue({ code: 'custom', path: ['groups'], message: GROUPS_EMPTY });
  }
  if (except?.length === 0) {
    ctx.addIssue({ code: 'custom', path: ['except'], message: EXCEPT_EMPTY });
  }
}

/** An `allowedChildren` item: a type's id or a `{ layer, groups? }` clause. */
function checkAllowedChild(value: unknown, ctx: z.RefinementCtx): void {
  checkClauseItem(value, ctx, childClauseShape, ALLOWED_CHILD_SHAPE_MESSAGE);
}

const allowedChildShape = z
  .custom<SpecAllowedChild>()
  .superRefine((value: unknown, ctx) => checkAllowedChild(value, ctx));

/** An item of a slot's `accepts`: a type's id or a `{ layer, groups?, except? }` clause. */
const slotAcceptShape = z
  .custom<SpecSlotAccept>()
  .superRefine((value: unknown, ctx) =>
    checkClauseItem(value, ctx, slotClauseShape, SLOT_ACCEPT_SHAPE_MESSAGE),
  );

/** Why the `path` does not work as the `.md` file of a repository; `undefined` if it works. */
function docPathProblem(path: string): SpecMsg | undefined {
  if (path.includes('#')) return specMsg('spec.docAnchor');
  if (!isValidCodePath(path)) return specMsg('spec.docPathInvalid');
  const base = path.slice(path.lastIndexOf('/') + 1);
  return base.length > '.md'.length && base.endsWith('.md')
    ? undefined
    : specMsg('spec.invalidExtension', { exts: '.md' });
}

const docRefShape = z
  .object({
    repo: requiredText,
    path: z
      .string({
        error: (issue) => (issue.input === undefined ? 'required' : 'must be text'),
      })
      .superRefine((path, ctx) => {
        const problem = docPathProblem(path);
        if (problem !== undefined) addSpecIssue(ctx, [], problem);
      }),
  })
  .strict();

const docPackageShape = packagePath('.md');

/** `doc`: a package `.md` path or, in v11, `{ repo, path }` of a `docRepos` repository. */
const docShape = z.custom<string | SpecDocRef>().superRefine((value: unknown, ctx) => {
  if (typeof value === 'string') {
    forwardIssues(docPackageShape.safeParse(value, REPORT_INPUT), ctx);
  } else if (isRecord(value)) {
    forwardIssues(docRefShape.safeParse(value, REPORT_INPUT), ctx);
  } else {
    ctx.addIssue({ code: 'custom', message: DOC_SHAPE_MESSAGE });
  }
});

/** A library document (v21): `id`, `name` and a `doc` that follows the type's `doc` rules. */
const documentShape = z
  .object({
    id: requiredText.regex(TAG_RE, 'invalid document id; use [a-z0-9-]+'),
    name: requiredText,
    doc: docShape,
    // `formatVersion` 29 only: checked by `checkDocumentTopics` (the version, the ids and the repeats).
    topics: z.array(requiredText).min(1, 'cannot be empty').optional(),
  })
  .strict();

const childRoleShape = z
  .object({ id: requiredText, name: requiredText, description: z.string().optional() })
  .strict();

const layerGroupShape = z
  .object({ id: requiredText, name: requiredText, description: z.string().optional() })
  .strict();

/** `childRoles` and `childRolesLabel` (v11): non-empty, unique roles, only on a type with children. */
function checkChildRoles(
  type: {
    allowedChildren?: readonly unknown[] | undefined;
    childRoles?: readonly { id: string }[] | undefined;
    childRolesLabel?: string | undefined;
  },
  ctx: z.RefinementCtx,
): void {
  const add = (path: (string | number)[], message: string | SpecMsg) =>
    addSpecIssue(ctx, path, message);
  const { childRoles } = type;
  if (childRoles === undefined) {
    if (type.childRolesLabel !== undefined) {
      add(['childRolesLabel'], 'only allowed with childRoles');
    }
    return;
  }
  if ((type.allowedChildren ?? []).length === 0) {
    add(['childRoles'], 'only allowed in a type with allowedChildren');
  }
  if (childRoles.length === 0) {
    add(['childRoles'], 'cannot be empty; remove the key or declare at least one role');
  }
  const seen = new Set<string>();
  childRoles.forEach((role, i) => {
    if (seen.has(role.id)) {
      add(['childRoles', i, 'id'], specMsg('spec.idRepeated', { id: role.id }));
    }
    seen.add(role.id);
  });
}

/** `groups` of a type (v11): non-empty, no repetition; existence is checked on the layer. */
function checkTypeGroups(
  groups: readonly string[] | undefined,
  ctx: z.RefinementCtx,
): void {
  if (groups === undefined) return;
  if (groups.length === 0) {
    ctx.addIssue({ code: 'custom', path: ['groups'], message: GROUPS_EMPTY });
    return;
  }
  const seen = new Set<string>();
  groups.forEach((group, i) => {
    if (seen.has(group)) {
      addSpecIssue(ctx, ['groups', i], specMsg('spec.groupRepeated', { group }));
    }
    seen.add(group);
  });
}

// Slot id of the component (the same pattern as `slot.id` of the component format: camelCase allowed).
const SLOT_ID_RE = /^[a-z][a-zA-Z0-9_-]*$/;
const SLOT_ID_INVALID = specMsg('spec.slotIdInvalid');

/** `slots[]` of the type (`formatVersion` 17): the shape; the version and the cross-checks are in `checkSlotKeys`. */
const slotShape = z
  .object({
    id: z
      .string({
        error: (issue) => (issue.input === undefined ? 'required' : 'must be text'),
      })
      .regex(SLOT_ID_RE, SLOT_ID_INVALID.text),
    name: nonEmpty.optional(),
    description: z.string().optional(),
    accepts: z
      .array(slotAcceptShape)
      .refine(
        (a) => a.length > 0,
        'cannot be empty; remove the key or list at least one item',
      )
      .optional(),
    max: z
      .number({ error: 'must be a number' })
      .int('must be an integer')
      .min(1, 'must be >= 1')
      .optional(),
  })
  .strict();

/** The type's `slots` have unique ids. */
function checkSlotIds(
  slots: readonly { id: string }[] | undefined,
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  (slots ?? []).forEach((slot, i) => {
    if (seen.has(slot.id)) {
      addSpecIssue(ctx, ['slots', i, 'id'], specMsg('spec.idRepeated', { id: slot.id }));
    }
    seen.add(slot.id);
  });
}

const annotationTypeShape = z
  .object({
    id: nonEmpty,
    name: nonEmpty,
    description: z.string().optional(),
    labelField: z.string().nullable().optional(),
    requiresOwner: z.boolean().optional(),
    allowedChildren: z.array(allowedChildShape).optional(),
    groups: z.array(nonEmpty).optional(),
    childRoles: z.array(childRoleShape).optional(),
    childRolesLabel: nonEmpty.optional(),
    fields: z.array(fieldShape),
    // `formatVersion` 26 only (`checkFieldDisplay`).
    fieldGroups: z.array(fieldGroupShape).optional(),
    slots: z.array(slotShape).optional(),
    // `formatVersion` 18 only (`checkAccessibilityKeys`).
    accessibility: typeAccessibilityShape.optional(),
    code: z.record(z.string(), codeEntryShape).optional(),
    sources: z.array(typeSourceShape).optional(),
    component: packagePath('.json').optional(),
    doc: docShape.optional(),
    // `formatVersion` 38 only (`checkNoNotes` gates it below that).
    notes: packagePath('.md').optional(),
    examples: z.array(exampleShape).optional(),
    floating: z.boolean().optional(),
    decorative: z.boolean({ error: 'must be true or false' }).optional(),
    appliesTo: z
      .array(
        z.enum(SPEC_APPLIES_TO as [SpecAppliesTo, ...SpecAppliesTo[]], {
          error: (issue) =>
            typeof issue.input === 'string'
              ? specMsg('spec.appliesToInvalid', { value: issue.input }).text
              : 'must be "marking" or "arrow"',
        }),
      )
      .optional(),
    notices: noticesShape.optional(),
    structural: z.boolean({ error: 'must be true or false' }).optional(),
    // `formatVersion` 21 only: validated by `checkContainerClasses`, which knows the sets.
    appliesIn: z.unknown().optional(),
    // `formatVersion` 30 only: validated by `checkUsage` (the version, the shape and the cross checks).
    usage: z.unknown().optional(),
    // `formatVersion` 31 only: validated by `checkStyles` (the version, the shape and the values).
    styles: z.unknown().optional(),
    // `formatVersion` 36 only: validated by `checkArrows` (the version, the shape and the values).
    arrows: z.unknown().optional(),
  })
  .strict()
  .superRefine((type, ctx) => {
    if (type.structural === true && type.component !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['structural'],
        message: 'a structural type does not draw: it cannot have a component',
      });
    }
    checkNotices(type.notices, ctx, []);
    checkFields(type.fields, ctx, ['fields']);
    checkAppliesTo(type, ctx);
    checkDecorative(type, ctx);
    checkChildRoles(type, ctx);
    checkTypeGroups(type.groups, ctx);
    checkSlotIds(type.slots, ctx);
    checkCode(type, ctx);
    checkExamples(type, ctx);
    if (type.labelField != null) {
      const f = type.fields.find((x) => x.key === type.labelField);
      if (!f || f.type !== 'string') {
        addSpecIssue(
          ctx,
          ['labelField'],
          specMsg('spec.labelFieldNotString', { key: type.labelField }),
        );
      }
    }
  });

/** Before v25, `decorative` on the type is an error at the exact path. */
function checkNoDecorative(
  layers: readonly { annotationTypes: readonly { decorative?: unknown }[] }[],
  ctx: z.RefinementCtx,
): void {
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      if (type.decorative === undefined) return;
      addSpecIssue(
        ctx,
        ['layers', li, 'annotationTypes', ti, 'decorative'],
        onlyFormat(25),
      );
    });
  });
}

/** Before v15, `structural` on the type is an error at the exact path. */
function checkNoStructural(
  layers: readonly { annotationTypes: readonly { structural?: unknown }[] }[],
  ctx: z.RefinementCtx,
): void {
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      if (type.structural === undefined) return;
      addSpecIssue(
        ctx,
        ['layers', li, 'annotationTypes', ti, 'structural'],
        onlyFormat(15),
      );
    });
  });
}

/** Before v24, `codeOnly` on a top-level field is an error at the exact path (a column has its own error). */
function checkNoCodeOnly(
  layers: readonly {
    annotationTypes: readonly { fields: readonly { codeOnly?: unknown }[] }[];
  }[],
  ctx: z.RefinementCtx,
): void {
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      type.fields.forEach((field, fi) => {
        if (field.codeOnly === undefined) return;
        addSpecIssue(
          ctx,
          ['layers', li, 'annotationTypes', ti, 'fields', fi, 'codeOnly'],
          onlyFormat(24),
        );
      });
    });
  });
}

const V31_TYPES: ReadonlySet<string> = new Set(['color', 'icon']);

/** Before v31, the `color` and `icon` types (field or column) and `appearance` are errors at the exact path. */
function checkNoV31Keys(
  layers: readonly {
    annotationTypes: readonly {
      fields: readonly {
        type: string;
        appearance?: unknown;
        columns?: readonly unknown[] | undefined;
      }[];
    }[];
  }[],
  ctx: z.RefinementCtx,
): void {
  const only = (path: (string | number)[]) =>
    addSpecIssue(ctx, path, onlyFormat(STYLES_VERSION));
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      type.fields.forEach((field, fi) => {
        const at = ['layers', li, 'annotationTypes', ti, 'fields', fi];
        if (V31_TYPES.has(field.type)) only([...at, 'type']);
        if (field.appearance !== undefined) only([...at, 'appearance']);
        (field.columns ?? []).forEach((column, ci) => {
          if (isRecord(column) && V31_TYPES.has(String(column.type))) {
            only([...at, 'columns', ci, 'type']);
          }
        });
      });
    });
  });
}

/** The text of a value that is not an icon name. */
const ICON_NAME_PROBLEM = 'must be an icon name or <pack>:<name>';

/** The keys of the field resources that need `SPEC_FIELD_RESOURCES_FORMAT_VERSION`. */
const FIELD_RESOURCE_KEYS = [
  'placeholder',
  'swatches',
  'customColumns',
  'sections',
  'fixed',
  'set',
] as const;

/**
 * Before `SPEC_FIELD_RESOURCES_FORMAT_VERSION`, the `tagSet` type and `placeholder`, `swatches`, `customColumns`,
 * `sections`, `fixed` and `set` (on
 * a field, a table column or an inner field of an object, at any level) are `only allowed with formatVersion N` at
 * the exact path of the key.
 */
function checkNoFieldResources(
  layers: readonly {
    annotationTypes: readonly { fields: readonly RawField[] }[];
  }[],
  ctx: z.RefinementCtx,
): void {
  const walk = (field: unknown, at: (string | number)[]) => {
    if (!isRecord(field)) return;
    for (const key of FIELD_RESOURCE_KEYS) {
      if (field[key] !== undefined) {
        addSpecIssue(ctx, [...at, key], onlyFormat(SPEC_FIELD_RESOURCES_FORMAT_VERSION));
      }
    }
    if (field.type === 'tagSet') {
      addSpecIssue(ctx, [...at, 'type'], onlyFormat(SPEC_FIELD_RESOURCES_FORMAT_VERSION));
    }
    for (const key of ['columns', 'fields'] as const) {
      const members = field[key];
      if (Array.isArray(members)) members.forEach((m, i) => walk(m, [...at, key, i]));
    }
  };
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      type.fields.forEach((field, fi) => {
        walk(field, ['layers', li, 'annotationTypes', ti, 'fields', fi]);
      });
    });
  });
}

/**
 * Before `SPEC_ROWS_ICONS_FORMAT_VERSION`, `values` on an `icon` field or column (`sources[].values`) and
 * `code.<platform>.values` (base and `variants` cases) of an `icon` field keep the errors they had: `only allowed in
 * enum fields` and `must be an enum field of the type`, at the exact path (an invalid icon name in them adds its own
 * error at the deeper path, as at the current version).
 */
function checkNoIconValues(
  layers: readonly {
    annotationTypes: readonly {
      fields: readonly RawField[];
      code?: Record<string, z.infer<typeof codeEntryShape>>;
    }[];
  }[],
  ctx: z.RefinementCtx,
): void {
  const walk = (field: unknown, at: (string | number)[]) => {
    if (!isRecord(field)) return;
    if (field.type === 'icon' && Array.isArray(field.sources)) {
      field.sources.forEach((source, i) => {
        if (isRecord(source) && source.values !== undefined) {
          addSpecIssue(
            ctx,
            [...at, 'sources', i, 'values'],
            'only allowed in enum fields',
          );
        }
      });
    }
    for (const key of ['columns', 'fields'] as const) {
      const members = field[key];
      if (Array.isArray(members)) members.forEach((m, i) => walk(m, [...at, key, i]));
    }
  };
  const codeValues = (
    entry: Pick<z.infer<typeof codeCaseShape>, 'values'>,
    icons: ReadonlySet<string>,
    at: (string | number)[],
  ) => {
    for (const key of Object.keys(entry.values ?? {})) {
      if (icons.has(key)) {
        addSpecIssue(
          ctx,
          [...at, 'values', key],
          specMsg('spec.codeFieldNotEnum', { key }),
        );
      }
    }
  };
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      const at = ['layers', li, 'annotationTypes', ti];
      type.fields.forEach((field, fi) => walk(field, [...at, 'fields', fi]));
      const icons = new Set(
        type.fields.filter((f) => f.type === 'icon').map((f) => f.key),
      );
      for (const [platform, entry] of Object.entries(type.code ?? {})) {
        const base = [...at, 'code', platform];
        codeValues(entry, icons, base);
        for (const [value, kase] of Object.entries(entry.variants?.cases ?? {})) {
          codeValues(kase, icons, [...base, 'variants', 'cases', value]);
        }
      }
    });
  });
}

/** Before `SPEC_ROWS_ICONS_FORMAT_VERSION`, `rows` of a `code` section (the base or a `variants` case) is `only allowed with formatVersion 42`. */
function checkNoRows(
  layers: readonly {
    annotationTypes: readonly { code?: Record<string, z.infer<typeof codeEntryShape>> }[];
  }[],
  ctx: z.RefinementCtx,
): void {
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      for (const [platform, entry] of Object.entries(type.code ?? {})) {
        const at = ['layers', li, 'annotationTypes', ti, 'code', platform];
        if (entry.rows !== undefined)
          addSpecIssue(ctx, [...at, 'rows'], onlyFormat(SPEC_ROWS_ICONS_FORMAT_VERSION));
        for (const [value, kase] of Object.entries(entry.variants?.cases ?? {})) {
          if (kase.rows !== undefined) {
            addSpecIssue(
              ctx,
              [...at, 'variants', 'cases', value, 'rows'],
              onlyFormat(SPEC_ROWS_ICONS_FORMAT_VERSION),
            );
          }
        }
      }
    });
  });
}

/**
 * Before `SPEC_VALUE_MAPPING_FORMAT_VERSION`, a `null` translation in `code.<platform>.values` (the base or a `variants`
 * case) is `only allowed with formatVersion N`, at the translation.
 */
function checkNoNullTranslations(
  layers: readonly {
    annotationTypes: readonly { code?: Record<string, z.infer<typeof codeEntryShape>> }[];
  }[],
  ctx: z.RefinementCtx,
): void {
  const check = (
    entry: Pick<z.infer<typeof codeCaseShape>, 'values'>,
    at: (string | number)[],
  ) => {
    for (const [key, translation] of Object.entries(entry.values ?? {})) {
      for (const [value, text] of Object.entries(translation)) {
        if (text === null) {
          addSpecIssue(
            ctx,
            [...at, 'values', key, value],
            onlyFormat(SPEC_VALUE_MAPPING_FORMAT_VERSION),
          );
        }
      }
    }
  };
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      for (const [platform, entry] of Object.entries(type.code ?? {})) {
        const at = ['layers', li, 'annotationTypes', ti, 'code', platform];
        check(entry, at);
        for (const [value, kase] of Object.entries(entry.variants?.cases ?? {})) {
          check(kase, [...at, 'variants', 'cases', value]);
        }
      }
    });
  });
}

/**
 * Before v39, the `person` field type, `multiple` and `mentions` on a top-level field are `only allowed with
 * formatVersion 39` at the exact path (a column is `spec.topLevelOnly`, whatever the version).
 */
function checkNoV39Keys(
  layers: readonly {
    annotationTypes: readonly {
      fields: readonly { type: string; multiple?: unknown; mentions?: unknown }[];
    }[];
  }[],
  ctx: z.RefinementCtx,
): void {
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      type.fields.forEach((field, fi) => {
        const at = ['layers', li, 'annotationTypes', ti, 'fields', fi];
        if (field.type === 'person')
          addSpecIssue(ctx, [...at, 'type'], onlyFormat(MENTIONS_VERSION));
        for (const key of ['multiple', 'mentions'] as const) {
          if (field[key] !== undefined) {
            addSpecIssue(ctx, [...at, key], onlyFormat(MENTIONS_VERSION));
          }
        }
      });
    });
  });
}

/**
 * Before v34, a `table` column inside a `table` is `only allowed with formatVersion 34` at the column's `type`,
 * at any level (the depth cap is `checkColumns`). The `codeRef` column keeps `spec.columnTypeNotAllowed`.
 */
function checkNestedTables(
  layers: readonly {
    annotationTypes: readonly {
      fields: readonly { columns?: readonly unknown[] | undefined }[];
    }[];
  }[],
  ctx: z.RefinementCtx,
): void {
  const walk = (columns: readonly unknown[] | undefined, at: (string | number)[]) => {
    (columns ?? []).forEach((column, ci) => {
      if (!isRecord(column) || column.type !== 'table') return;
      const here = [...at, 'columns', ci];
      addSpecIssue(ctx, [...here, 'type'], onlyFormat(NESTED_TABLES_VERSION));
      if (Array.isArray(column.columns)) walk(column.columns, here);
    });
  };
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      type.fields.forEach((field, fi) => {
        walk(field.columns, ['layers', li, 'annotationTypes', ti, 'fields', fi]);
      });
    });
  });
}

/**
 * Before v35, an `object` (a top-level field, an inner field of an object or a `table` column) is
 * `only allowed with formatVersion 35` at its `type`, at any level (the depth cap is `checkMembers`).
 */
function checkNoObjects(
  layers: readonly {
    annotationTypes: readonly { fields: readonly RawField[] }[];
  }[],
  ctx: z.RefinementCtx,
): void {
  const walk = (field: unknown, at: (string | number)[]) => {
    if (!isRecord(field)) return;
    if (field.type === 'object') {
      addSpecIssue(ctx, [...at, 'type'], onlyFormat(OBJECT_FIELDS_VERSION));
    }
    for (const key of ['columns', 'fields'] as const) {
      const members = field[key];
      if (Array.isArray(members)) members.forEach((m, i) => walk(m, [...at, key, i]));
    }
  };
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      type.fields.forEach((field, fi) => {
        walk(field, ['layers', li, 'annotationTypes', ti, 'fields', fi]);
      });
    });
  });
}

/** Before v44, `icon` on a layer is `only allowed with formatVersion 44` at the exact path. */
function checkNoLayerIcon(
  layers: readonly { icon?: unknown }[],
  ctx: z.RefinementCtx,
): void {
  layers.forEach((layer, li) => {
    if (layer.icon === undefined) return;
    addSpecIssue(ctx, ['layers', li, 'icon'], onlyFormat(SPEC_LAYER_ICON_FORMAT_VERSION));
  });
}

/** Before v38, `notes` on a type is `only allowed with formatVersion 38` at the exact path. */
function checkNoNotes(
  layers: readonly { annotationTypes: readonly { notes?: unknown }[] }[],
  ctx: z.RefinementCtx,
): void {
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      if (type.notes === undefined) return;
      addSpecIssue(
        ctx,
        ['layers', li, 'annotationTypes', ti, 'notes'],
        onlyFormat(CATALOG_NOTES_VERSION),
      );
    });
  });
}

/** Before v10, `notices` (on the type, field and column) is an error at the exact path. */
function checkNoNotices(
  layers: readonly { annotationTypes: readonly RawNoticeHolder[] }[],
  ctx: z.RefinementCtx,
): void {
  const only10 = (path: (string | number)[]) =>
    addSpecIssue(ctx, [...path, 'notices'], onlyFormat(10));
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      const typePath = ['layers', li, 'annotationTypes', ti];
      if (type.notices !== undefined) only10(typePath);
      type.fields.forEach((field, fi) => {
        const fieldPath = [...typePath, 'fields', fi];
        if (field.notices !== undefined) only10(fieldPath);
        (field.columns ?? []).forEach((column, ci) => {
          if (isRecord(column) && column.notices !== undefined) {
            only10([...fieldPath, 'columns', ci]);
          }
        });
      });
    });
  });
}

interface RawNoticeHolder {
  notices?: unknown;
  fields: readonly { notices?: unknown; columns?: readonly unknown[] }[];
}

/** A layer `icon` is a name of the specialization's own set (no `<pack>:` prefix). */
const LAYER_ICON_NAME_RE = /^[a-z0-9][a-z0-9-_]*$/;
const LAYER_ICON_NAME_PROBLEM =
  'must be an icon name of the specialization (a-z, 0-9, - and _)';

const layerShape = z
  .object({
    id: nonEmpty,
    name: nonEmpty,
    color,
    icon: z
      .string()
      .regex(LAYER_ICON_NAME_RE, { error: LAYER_ICON_NAME_PROBLEM })
      .optional(),
    groups: z.array(layerGroupShape).optional(),
    annotationTypes: z.array(annotationTypeShape),
  })
  .strict();

/** The message with a code for zod's `refine`: the text and the `messageCode` in `params`. */
const refineMsg = (msg: SpecMsg) => ({
  message: msg.text,
  params: { messageCode: msg.code, ...msg.params },
});

const URL_TEMPLATE_NEEDS_PATH = specMsg('spec.urlTemplateNeedsPath', { path: '{path}' });

const repoShape = z
  .object({
    url: z
      .string({
        error: (issue) => (issue.input === undefined ? 'required' : 'must be text'),
      })
      .regex(/^https?:\/\/\S+$/i, 'must start with http:// or https://, without spaces'),
    urlTemplate: z
      .string({ error: () => 'must be text' })
      .refine(
        (t) => /^https?:\/\/\S+$/i.test(t),
        'must start with http:// or https://, without spaces',
      )
      .refine(
        (t) => !/^https?:\/\/\S+$/i.test(t) || isValidUrlTemplate(t),
        refineMsg(URL_TEMPLATE_NEEDS_PATH),
      )
      .optional(),
    ref: nonEmpty.optional(),
  })
  .strict();

const docRepoShape = z
  .object({
    id: requiredText.regex(PLATFORM_ID_RE, 'invalid repository id; use [a-z0-9-]+'),
    ...repoShape.shape,
  })
  .strict();

const platformShape = z
  .object({
    id: platformId,
    name: nonEmpty,
    language: nonEmpty.optional(),
    repo: repoShape.optional(),
    // Validated by `checkPlatformLayouts` (messages at the exact path, the version gate).
    layout: z.unknown().optional(),
  })
  .strict();

// Ready-made messages that zod receives, with constant values: `issueCoding` finds them by the
// exact text (`KNOWN_SPEC_MSGS`), with no regex pattern. Parameters as text, as the regex gave them.
const FORMAT_INVALID = specMsg('spec.formatInvalid', { format: SPEC_FORMAT });
const FORMAT_VERSION_INVALID = specMsg('spec.formatVersionInvalid', {
  versions: SPEC_FORMAT_VERSIONS.slice(0, -1).join(', '),
  last: String(SPEC_FORMAT_VERSIONS.at(-1)),
});
const CONTAINER_SIDE_MAX = specMsg('spec.containerSideMax', {
  max: String(MAX_CONTAINER_SIZE),
});
const WEIGHT_MIN = 100;
const WEIGHT_MAX = 1000;
const FONT_WEIGHT_INVALID = specMsg('spec.fontWeightInvalid', {
  min: String(WEIGHT_MIN),
  max: String(WEIGHT_MAX),
});
const KNOWN_SPEC_MSGS: readonly SpecMsg[] = [
  SLOT_ID_INVALID,
  FORMAT_INVALID,
  FORMAT_VERSION_INVALID,
  CONTAINER_SIDE_MAX,
  FONT_WEIGHT_INVALID,
];

const containerSide = z
  .number({ error: 'must be a number' })
  .int('must be an integer')
  .min(1, 'must be >= 1')
  .max(MAX_CONTAINER_SIZE, CONTAINER_SIDE_MAX.text);

/** `{ "$token": "<name>" }` as a container background (`formatVersion` 23, checked by `checkContainerBackgrounds`). */
const backgroundToken = z
  .object({
    $token: z.string().regex(TOKEN_NAME_PATTERN, specMsg('spec.backgroundInvalid').text),
  })
  .strict();

const containerBackground = z.union([color, backgroundToken], {
  error: specMsg('spec.backgroundInvalid').text,
});

const containerShape = z
  .object({
    id: z.string().regex(TAG_RE, 'invalid container id; use [a-z0-9-]+'),
    name: nonEmpty,
    width: containerSide,
    height: containerSide,
    background: containerBackground.optional(),
    // `formatVersion` 21 only: validated by `checkContainerClasses`, which knows the sets.
    classes: z.unknown().optional(),
  })
  .strict();

const FONT_EXTENSIONS = ['.ttf', '.otf', '.woff', '.woff2'] as const;
const WEIGHT_RANGE_RE = /^(\d+) (\d+)$/;
const WEIGHT_MESSAGE = FONT_WEIGHT_INVALID.text;

const fontWeight = z.union([z.number(), z.string()], { error: WEIGHT_MESSAGE }).refine(
  (w) => {
    if (typeof w === 'number') {
      return Number.isInteger(w) && w >= WEIGHT_MIN && w <= WEIGHT_MAX;
    }
    const m = WEIGHT_RANGE_RE.exec(w);
    if (!m) return false;
    const [lo, hi] = [Number(m[1]), Number(m[2])];
    return lo >= WEIGHT_MIN && hi <= WEIGHT_MAX && lo < hi;
  },
  { error: WEIGHT_MESSAGE },
);

const fontShape = z
  .object({
    family: nonEmpty,
    file: packagePath(FONT_EXTENSIONS),
    weight: fontWeight.optional(),
    style: z
      .enum(['normal', 'italic'], { error: 'invalid style; use "normal" or "italic"' })
      .optional(),
  })
  .strict();

const migrationVersion = z
  .number({ error: 'must be a number' })
  .int('must be an integer');

const COPY_WHEN_VALUE = 'must be text, a number or a non-empty list of them';
const whenScalar = z.union([z.string(), z.number()]);
const copyFieldWhenShape = z
  .record(
    z.string(),
    z.union([whenScalar, z.array(whenScalar).min(1, COPY_WHEN_VALUE)], {
      error: COPY_WHEN_VALUE,
    }),
  )
  .refine((when) => Object.keys(when).length > 0, { error: 'cannot be empty' });

const customColumnsItemShape = z.union([
  nonEmpty,
  z.object({ key: nonEmpty, type: z.literal('boolean'), true: nonEmpty }).strict(),
]);

const migrationStepShape = z.discriminatedUnion(
  'op',
  [
    z.object({ op: z.literal('rename-type'), from: nonEmpty, to: nonEmpty }).strict(),
    z
      .object({
        op: z.literal('remove-type'),
        type: nonEmpty,
        mode: z.enum(['convert', 'delete'], { error: 'use "convert" or "delete"' }),
      })
      .strict(),
    z
      .object({
        op: z.literal('rename-field'),
        type: nonEmpty,
        from: nonEmpty,
        to: nonEmpty,
      })
      .strict(),
    z.object({ op: z.literal('remove-field'), type: nonEmpty, field: nonEmpty }).strict(),
    z
      .object({
        op: z.literal('map-values'),
        type: nonEmpty,
        field: nonEmpty,
        values: z.record(z.string(), nonEmpty),
      })
      .strict(),
    z
      .object({
        op: z.literal('fill-field'),
        type: nonEmpty,
        field: nonEmpty,
        default: z.union([z.string(), z.number()], { error: 'must be text or a number' }),
      })
      .strict(),
    // Role steps of the link (`formatVersion` 12 only); `type` is the owner's type.
    z
      .object({
        op: z.literal('rename-role'),
        type: nonEmpty,
        from: nonEmpty,
        to: nonEmpty,
      })
      .strict(),
    z
      .object({
        op: z.literal('remove-role'),
        type: nonEmpty,
        role: nonEmpty,
        mode: z.enum(['clear', 'unlink'], { error: 'use "clear" or "unlink"' }),
      })
      .strict(),
    z
      .object({
        op: z.literal('set-role'),
        type: nonEmpty,
        role: nonEmpty,
        childType: nonEmpty.optional(),
      })
      .strict(),
    // `formatVersion` 19 only (the gate is in `checkCopyFieldStep`).
    z
      .object({
        op: z.literal('copy-field'),
        type: nonEmpty,
        from: nonEmpty,
        to: nonEmpty,
        when: copyFieldWhenShape.optional(),
      })
      .strict(),
    // `formatVersion` 24 only (the gate is in `specMigrationChecks.ts`).
    z.object({ op: z.literal('add-field'), type: nonEmpty, field: nonEmpty }).strict(),
    // `formatVersion` `SPEC_FIELD_RESOURCES_FORMAT_VERSION` only (the gate is in `specMigrationChecks.ts`).
    z
      .object({
        op: z.literal('custom-columns'),
        type: nonEmpty,
        field: nonEmpty,
        columns: z.array(customColumnsItemShape).min(1, 'cannot be an empty list'),
      })
      .strict(),
    z
      .object({
        op: z.literal('section-rows'),
        type: nonEmpty,
        field: nonEmpty,
        column: nonEmpty,
        prefix: nonEmpty,
      })
      .strict(),
    // `SPEC_CHILD_LAYOUT_FORMAT_VERSION` only (the gate is in `specMigrationChecks.ts`).
    z
      .object({
        op: z.literal('field-to-marking'),
        type: nonEmpty,
        field: nonEmpty,
        property: z.enum(FIELD_TO_MARKING_PROPERTIES, {
          error: 'use "weight", "align", "justify", "span" or "weightFill"',
        }),
        values: z.record(z.string(), nonEmpty).optional(),
      })
      .strict(),
    // `SPEC_CHILD_MARKINGS_FORMAT_VERSION` only (the gate is in `specMigrationChecks.ts`).
    z
      .object({
        op: z.literal('rows-to-children'),
        type: nonEmpty,
        field: nonEmpty,
        slot: nonEmpty,
        childType: nonEmpty,
        columns: z.record(z.string(), nonEmpty),
        parentFields: z.record(z.string(), nonEmpty).optional(),
        when: copyFieldWhenShape.optional(),
      })
      .strict(),
    z
      .object({
        op: z.literal('fields-to-children'),
        type: nonEmpty,
        slot: nonEmpty,
        childType: nonEmpty,
        groups: z.array(z.record(z.string(), nonEmpty)).min(1, 'cannot be an empty list'),
      })
      .strict(),
    z
      .object({
        op: z.literal('fields-to-anchor'),
        type: nonEmpty,
        childType: nonEmpty,
        fields: z.record(z.string(), nonEmpty),
        anchor: z
          .object({
            side: z.enum(ANCHOR_SIDES, { error: `use ${ANCHOR_SIDES.join(', ')}` }),
            align: z
              .enum(ANCHOR_ALIGNS, { error: `use ${ANCHOR_ALIGNS.join(', ')}` })
              .optional(),
          })
          .strict(),
        when: copyFieldWhenShape.optional(),
      })
      .strict(),
  ],
  {
    error:
      'invalid "op"; use "rename-type", "remove-type", "rename-field", "remove-field", "map-values", "fill-field", "rename-role", "remove-role", "set-role", "copy-field", "add-field", "custom-columns", "section-rows", "field-to-marking", "rows-to-children", "fields-to-children" or "fields-to-anchor"',
  },
);

const migrationShape = z
  .object({
    from: migrationVersion.min(1, 'must be >= 1'),
    to: migrationVersion,
    steps: z.array(migrationStepShape).min(1, 'cannot be an empty list'),
  })
  .strict();

type RawLayers = readonly {
  annotationTypes: readonly {
    sources?: readonly z.infer<typeof typeSourceShape>[] | undefined;
    fields: readonly RawField[];
  }[];
}[];

/** `sources` only exists in `formatVersion` 3: points at each use in an earlier version. */
function checkNoSources(
  layers: readonly {
    annotationTypes: readonly { sources?: unknown; fields: readonly RawField[] }[];
  }[],
  ctx: z.RefinementCtx,
): void {
  const add = (path: (string | number)[]) => addSpecIssue(ctx, path, onlyFormat(3));
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      const tp = ['layers', li, 'annotationTypes', ti];
      if (type.sources !== undefined) add([...tp, 'sources']);
      type.fields.forEach((field, fi) => {
        const fp = [...tp, 'fields', fi];
        if (field.sources !== undefined) add([...fp, 'sources']);
        (field.columns ?? []).forEach((column, ci) => {
          if (typeof column === 'object' && column !== null && 'sources' in column) {
            add([...fp, 'columns', ci, 'sources']);
          }
        });
      });
    });
  });
}

type PathKeys = (string | number)[];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Keys of `formatVersion` 4 on types (`component`, `doc`, `examples`) in an earlier version. */
function checkNoLibraryKeys(
  layers: readonly {
    annotationTypes: readonly {
      component?: unknown;
      doc?: unknown;
      examples?: unknown;
    }[];
  }[],
  ctx: z.RefinementCtx,
): void {
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      for (const k of ['component', 'doc', 'examples'] as const) {
        if (type[k] !== undefined) {
          addSpecIssue(ctx, ['layers', li, 'annotationTypes', ti, k], onlyFormat(4));
        }
      }
    });
  });
}

/**
 * `path` of a field origin (`a.b[0].c`): valid syntax and no `[*]`. `undefined` if it works.
 */
function fieldPathProblem(path: string): SpecMsg | undefined {
  const parsed = parsePath(path);
  if (!parsed.ok) return pathErrorMsg(path, parsed.error);
  if (parsed.segments.includes(null)) return specMsg('spec.fieldPathWildcard', { path });
  return undefined;
}

/**
 * Cross rules of the `sources` of a field or column (v3 onward) that depend on whether the
 * `system` is in `origins`: an executable system requires `path` (and `name` becomes only the
 * display name); the others require `name` and do not accept `path`. From v22 `sources` are plain
 * data: `path` stands for any `system` and a source needs `name` or `path`.
 */
function checkFieldSources(
  sources: readonly z.infer<typeof fieldSourceShape>[] | undefined,
  path: PathKeys,
  version: number,
  executable: ReadonlySet<string>,
  ctx: z.RefinementCtx,
): void {
  (sources ?? []).forEach((source, i) => {
    const at = [...path, 'sources', i];
    const add = (key: string, message: string | SpecMsg) =>
      addSpecIssue(ctx, [...at, key], message);
    const isExecutable = version >= 4 && executable.has(source.system);
    if (source.path !== undefined) {
      const problem = sourcePathProblem(source.path, version, isExecutable);
      if (problem !== undefined) add('path', problem);
    } else if (isExecutable) {
      add('path', specMsg('spec.sourcePathRequired'));
    }
    const nameProblem = sourceNameProblem(source, version, isExecutable);
    if (nameProblem !== undefined) add('name', nameProblem);
  });
}

/** Why a field source's `path` is refused (`undefined`: it is valid); from v22 any system takes it. */
function sourcePathProblem(
  path: string,
  version: number,
  isExecutable: boolean,
): string | SpecMsg | undefined {
  if (version < 4) return onlyFormat(4);
  if (version < PLAIN_SOURCES_VERSION && !isExecutable) {
    return specMsg('spec.sourceOnlyOrigins');
  }
  return fieldPathProblem(path);
}

/** Why a field source has no usable `name` (`undefined`: it is fine). From v22 `path` is enough. */
function sourceNameProblem(
  source: z.infer<typeof fieldSourceShape>,
  version: number,
  isExecutable: boolean,
): string | SpecMsg | undefined {
  if (source.name !== undefined || isExecutable) return undefined;
  if (version < PLAIN_SOURCES_VERSION) return specMsg('spec.sourceNameRequired');
  return source.path === undefined ? specMsg('spec.sourceNeedsNameOrPath') : undefined;
}

/**
 * Why `ignore` is refused in a type's `sources` entry (`undefined`: it is valid). It is valid in a
 * system declared in `origins` and, from `formatVersion` 16, next to `signature` (the design sheet).
 * Before 16 `signature` does not exist, so only `origins` counts.
 */
function ignoreProblem(
  source: z.infer<typeof typeSourceShape>,
  version: number,
  executable: ReadonlySet<string>,
): string | SpecMsg | undefined {
  if (version < 4) return onlyFormat(4);
  if (version >= PLAIN_SOURCES_VERSION || executable.has(source.system)) return undefined;
  if (version < 16) return specMsg('spec.sourceOnlyOrigins');
  if (source.signature !== undefined) return undefined;
  return specMsg('spec.sourceIgnoreOriginsOrSignature');
}

/**
 * `slot` and `ignore` of a type's `sources`: `slot` only in a system declared in `origins`;
 * `ignore` also next to `signature` (`ignoreProblem`).
 */
function checkTypeSources(
  sources: readonly z.infer<typeof typeSourceShape>[] | undefined,
  path: PathKeys,
  version: number,
  executable: ReadonlySet<string>,
  ctx: z.RefinementCtx,
): void {
  (sources ?? []).forEach((source, i) => {
    const at = [...path, 'sources', i];
    if (source.slot !== undefined) {
      if (version < 4) addSpecIssue(ctx, [...at, 'slot'], onlyFormat(4));
      else if (version < PLAIN_SOURCES_VERSION && !executable.has(source.system)) {
        addSpecIssue(ctx, [...at, 'slot'], specMsg('spec.sourceOnlyOrigins'));
      }
    }
    if (source.ignore !== undefined) {
      const problem = ignoreProblem(source, version, executable);
      if (problem !== undefined) addSpecIssue(ctx, [...at, 'ignore'], problem);
    }
    const seen = new Set<string>();
    (source.ignore ?? []).forEach((prop, pi) => {
      if (seen.has(prop)) {
        addSpecIssue(
          ctx,
          [...at, 'ignore', pi],
          specMsg('spec.ignoreRepeated', { prop }),
        );
      }
      seen.add(prop);
    });
  });
}

/** Applies `checkTypeSources` and `checkFieldSources` (fields and columns) to all types. */
function checkSources(
  layers: RawLayers,
  version: number,
  executable: ReadonlySet<string>,
  ctx: z.RefinementCtx,
): void {
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      const tp = ['layers', li, 'annotationTypes', ti];
      checkTypeSources(type.sources, tp, version, executable, ctx);
      type.fields.forEach((field, fi) => {
        const fp = [...tp, 'fields', fi];
        checkFieldSources(field.sources, fp, version, executable, ctx);
        checkMemberSources(field, fp, version, executable, ctx);
      });
    });
  });
}

/**
 * `checkFieldSources` over the columns of a table and the inner fields of an object and, recursively, over those
 * of the tables and objects among them (`formatVersion` 34 and 35).
 */
function checkMemberSources(
  parent: {
    columns?: readonly unknown[] | undefined;
    fields?: readonly unknown[] | undefined;
  },
  at: (string | number)[],
  version: number,
  executable: ReadonlySet<string>,
  ctx: z.RefinementCtx,
): void {
  for (const key of ['columns', 'fields'] as const) {
    (parent[key] ?? []).forEach((raw, ci) => {
      const member = parseColumn(raw);
      if (!member.success) return;
      const cp = [...at, key, ci];
      checkFieldSources(member.data.sources, cp, version, executable, ctx);
      checkMemberSources(member.data, cp, version, executable, ctx);
    });
  }
}

/**
 * A single mode per example: `values`, or (up to v21) `system` + `file`. From v22 the external mode
 * is refused by `checkExampleSystems`, so here only a missing `values` is reported.
 */
function checkExampleModes(
  layers: readonly {
    annotationTypes: readonly { examples?: readonly RawExample[] | undefined }[];
  }[],
  version: number,
  ctx: z.RefinementCtx,
): void {
  const plain = version >= PLAIN_SOURCES_VERSION;
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      (type.examples ?? []).forEach((example, ei) => {
        const at = ['layers', li, 'annotationTypes', ti, 'examples', ei];
        const add = (key: string | undefined, message: string) =>
          addSpecIssue(ctx, key === undefined ? at : [...at, key], message);
        const external = example.system !== undefined || example.file !== undefined;
        if (plain) {
          if (example.values === undefined && !external) add(undefined, 'needs "values"');
        } else if (example.values !== undefined && external) {
          add(undefined, 'use "values" or "system" with "file", not both modes together');
        } else if (example.values === undefined && !external) {
          add(undefined, 'needs "values" or "system" with "file"');
        } else if (example.values === undefined) {
          if (example.system === undefined) add('system', 'required with "file"');
          if (example.file === undefined) add('file', 'required with "system"');
        }
      });
    });
  });
}

/**
 * The `system` of an external-system example must be in `origins`; from v22 the example mode
 * itself is refused (`system` and `file` are `only allowed up to formatVersion 21`).
 */
function checkExampleSystems(
  layers: readonly {
    annotationTypes: readonly { examples?: readonly RawExample[] | undefined }[];
  }[],
  version: number,
  executable: ReadonlySet<string>,
  ctx: z.RefinementCtx,
): void {
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      (type.examples ?? []).forEach((example, ei) => {
        const at = ['layers', li, 'annotationTypes', ti, 'examples', ei];
        if (version >= PLAIN_SOURCES_VERSION) {
          for (const key of ['system', 'file'] as const) {
            if (example[key] !== undefined) {
              addSpecIssue(ctx, [...at, key], onlyUpTo(PLAIN_SOURCES_VERSION - 1));
            }
          }
          return;
        }
        if (example.system === undefined || executable.has(example.system)) return;
        addSpecIssue(
          ctx,
          [...at, 'system'],
          specMsg('spec.exampleSystemUndeclared', { system: example.system }),
        );
      });
    });
  });
}

/** Repeated `family` + `weight` + `style` pair in `fonts`. */
function checkFonts(
  fonts: readonly z.infer<typeof fontShape>[],
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  fonts.forEach((font, i) => {
    const style = font.style ?? 'normal';
    const id = JSON.stringify([font.family, font.weight ?? null, style]);
    if (seen.has(id)) {
      const params = { family: font.family, style };
      addSpecIssue(
        ctx,
        ['fonts', i],
        font.weight === undefined
          ? specMsg('spec.fontRepeatedNoWeight', params)
          : specMsg('spec.fontRepeated', { ...params, weight: font.weight }),
      );
    }
    seen.add(id);
  });
}

/** Member `key` of a `table` (a column) or an `object` (an inner field), read by the same shape as fields; `undefined` if none. */
function columnOf(container: RawField, key: string): RawField | undefined {
  for (const raw of container.type === 'object'
    ? (container.fields ?? [])
    : (container.columns ?? [])) {
    const parsed = parseColumn(raw);
    if (parsed.success && parsed.data.key === key) return parsed.data;
  }
  return undefined;
}

/** Each `parseOrigins` problem (path, message and code) becomes an issue at the exact path. */
type OriginsParse = ReturnType<typeof parseOrigins>;
let originParses = new WeakMap<object, OriginsParse>();

/** Clears the stored reads: they only hold within one validation (the JSON may change between them). */
function resetParseCaches(): void {
  columnParses = new WeakMap();
  originParses = new WeakMap();
}

/** `parseOrigins(raw)` with the default path, read once per list of origins. */
function originsOf(raw: unknown): OriginsParse {
  if (typeof raw !== 'object' || raw === null) return parseOrigins(raw);
  let hit = originParses.get(raw);
  if (hit === undefined) {
    hit = parseOrigins(raw);
    originParses.set(raw, hit);
  }
  return hit;
}

/** The first `formatVersion` with `tokens`, where an origin's `screen.background` can read one (origins end at 21). */
const ORIGIN_BACKGROUND_TOKEN_VERSION = 15;

/** What is wrong with `name` read as a color of `tokens` (`formatVersion` 23): missing, or another kind. */
export function colorTokenIssue(
  tokens: SpecTokens | undefined,
  name: string,
): SpecMsg | undefined {
  const kind = knownTokenKinds(tokens).get(name);
  if (kind === 'color') return undefined;
  if (kind === undefined) return specMsg('spec.tokenMissing', { name });
  if (kind === 'number') return specMsg('spec.tokenNumberNotColor', { name });
  if (kind === 'family') return specMsg('spec.tokenFamilyNotColor', { name });
  return specMsg('spec.tokenCompositeNotColor', { name });
}

/** `colorTokenIssue` over the raw `tokens`; malformed tokens are reported by `checkTokens`, so nothing here. */
function colorIssueOf(tokens: unknown, name: string): SpecMsg | undefined {
  try {
    return colorTokenIssue(tokens as SpecTokens | undefined, name);
  } catch {
    return undefined;
  }
}

/** A token as a background: the version, then that the token exists in `tokens` with a color value. */
function checkBackgroundToken(
  at: (string | number)[],
  name: string,
  version: number,
  env: { readonly formatVersion: number; readonly tokens?: unknown },
  ctx: z.RefinementCtx,
): void {
  if (env.formatVersion < version) return addSpecIssue(ctx, at, onlyFormat(version));
  const issue = colorIssueOf(env.tokens, name);
  if (issue !== undefined) addSpecIssue(ctx, at, issue);
}

/** `containers[].background` as a token (`formatVersion` 23): a color token of the same specialization. */
function checkContainerBackgrounds(
  spec: {
    readonly formatVersion: number;
    readonly tokens?: unknown;
    readonly containers?: readonly Pick<SpecContainer, 'background'>[];
  },
  ctx: z.RefinementCtx,
): void {
  (spec.containers ?? []).forEach((container, ci) => {
    const background = container.background;
    if (typeof background !== 'object') return;
    const at = ['containers', ci, 'background'];
    checkBackgroundToken(at, background.$token, NAMED_VALUES_VERSION, spec, ctx);
  });
}

/** Each token of an origin's `screen.background` (`formatVersion` 15 and later; origins end at 21). */
function checkOriginBackgrounds(
  raw: unknown,
  spec: { readonly formatVersion: number; readonly tokens?: unknown },
  ctx: z.RefinementCtx,
): void {
  if (!Array.isArray(raw)) return;
  raw.forEach((item, index) => {
    const screen = isRecord(item) ? item.screen : undefined;
    if (!isRecord(screen)) return;
    const base = `origins[${index}].screen.background`;
    for (const ref of backgroundTokenRefs(screen.background, base)) {
      const at = parseSpecPath(ref.path);
      checkBackgroundToken(at, ref.name, ORIGIN_BACKGROUND_TOKEN_VERSION, spec, ctx);
    }
  });
}

function addOriginIssues(
  raw: unknown,
  ctx: z.RefinementCtx,
  spec: { readonly formatVersion: number; readonly tokens?: unknown },
): void {
  const formatVersion = spec.formatVersion;
  checkOriginBackgrounds(raw, spec, ctx);
  // `kind` (`measured` origin) is from v15; before it, the key is an error at the exact path.
  if (formatVersion < 15 && Array.isArray(raw)) {
    raw.forEach((item, index) => {
      if (isRecord(item) && item.kind !== undefined) {
        addSpecIssue(ctx, ['origins', index, 'kind'], onlyFormat(15));
      }
    });
  }
  for (const problem of originsOf(raw).problems) {
    ctx.addIssue({
      code: 'custom',
      path: parseSpecPath(problem.path),
      message: problem.message,
      ...(problem.code === undefined
        ? {}
        : { params: { messageCode: problem.code, ...problem.params } }),
    });
  }
}

/** Systems declared in `origins` (read from the raw JSON, even if an origin has a problem). */
function declaredSystems(raw: unknown): Set<string> {
  const systems = new Set<string>();
  if (!Array.isArray(raw)) return systems;
  for (const item of raw) {
    if (isRecord(item) && typeof item.system === 'string' && item.system.trim() !== '') {
      systems.add(item.system);
    }
  }
  return systems;
}

/**
 * `layers[1].annotationTypes[0].fields[2]` → `['layers', 1, 'annotationTypes', 0, 'fields', 2]`:
 * the inverse of `formatSpecPath`, to build the path of a zod issue from a text path (those of
 * `parseOrigins`). Keys with `.`, `[` or `]` are not supported.
 */
export function parseSpecPath(text: string): (string | number)[] {
  const keys: (string | number)[] = [];
  for (const match of text.matchAll(/([^.[\]]+)|\[(\d+)\]/g)) {
    keys.push(match[2] !== undefined ? Number(match[2]) : (match[1] ?? ''));
  }
  return keys;
}

/** What the v11 checkers read from a type (the raw shape, read by zod). */
interface V11Type {
  readonly id: string;
  readonly requiresOwner?: boolean | undefined;
  readonly groups?: readonly string[] | undefined;
  readonly allowedChildren?: readonly SpecAllowedChild[] | undefined;
  readonly childRoles?: readonly unknown[] | undefined;
  readonly childRolesLabel?: string | undefined;
  readonly doc?: string | SpecDocRef | undefined;
  readonly fields?: readonly V14Field[] | undefined;
  readonly slots?: readonly { readonly accepts?: unknown }[] | undefined;
  readonly code?: Readonly<Record<string, unknown>> | undefined;
}

/** `ref` field or column with `accepts.annotations` (v14), in the raw shape. */
interface V14Field {
  readonly accepts?:
    { readonly annotations?: readonly unknown[] | undefined } | undefined;
  readonly columns?: readonly unknown[] | undefined;
  readonly fields?: readonly unknown[] | undefined;
}

interface V11Layer {
  readonly id: string;
  readonly groups?: readonly { readonly id: string }[] | undefined;
  readonly annotationTypes: readonly V11Type[];
}

type IssueAdder = (path: (string | number)[], message: string | SpecMsg) => void;

const issueAdder =
  (ctx: z.RefinementCtx): IssueAdder =>
  (path, message) =>
    addSpecIssue(ctx, path, message);

/** Path of each type: `['layers', li, 'annotationTypes', ti]`. */
function eachV11Type(
  layers: readonly V11Layer[],
  visit: (type: V11Type, layer: V11Layer, path: (string | number)[], li: number) => void,
): void {
  layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      visit(type, layer, ['layers', li, 'annotationTypes', ti], li);
    });
  });
}

/** Before v11, each new key (clause, groups, childRoles, docRepos, object doc) is an error. */
function checkNoV11Keys(
  spec: { formatVersion: number; docRepos?: unknown; layers: readonly V11Layer[] },
  ctx: z.RefinementCtx,
): void {
  const add = issueAdder(ctx);
  const only11 = (path: (string | number)[]) => add(path, onlyFormat(11));
  if (spec.docRepos !== undefined) only11(['docRepos']);
  spec.layers.forEach((layer, li) => {
    if (layer.groups !== undefined) only11(['layers', li, 'groups']);
  });
  eachV11Type(spec.layers, (type, _layer, path) => {
    for (const key of ['groups', 'childRoles', 'childRolesLabel'] as const) {
      if (type[key] !== undefined) only11([...path, key]);
    }
    // Before v4 the `doc` is already an error (any form); from v4 to v10 only the object.
    if (isRecord(type.doc) && spec.formatVersion >= 4) only11([...path, 'doc']);
    (type.allowedChildren ?? []).forEach((item, ci) => {
      if (isRecord(item)) only11([...path, 'allowedChildren', ci]);
    });
  });
}

/** Ids of each layer's groups (the first layer with the id counts) and its index. */
function layerGroupIndex(
  layers: readonly V11Layer[],
): Map<string, { index: number; groups: Set<string> }> {
  const byId = new Map<string, { index: number; groups: Set<string> }>();
  layers.forEach((layer, index) => {
    if (byId.has(layer.id)) return;
    byId.set(layer.id, { index, groups: new Set((layer.groups ?? []).map((g) => g.id)) });
  });
  return byId;
}

/** From this `formatVersion` on, `allowedChildren` accepts types of the owner's own layer. */
const SAME_LAYER_VERSION = 13;

/** An `allowedChildren` clause (v11): the layer exists, is another one and the groups are its own. */
function checkChildClause(
  clause: SpecChildClause,
  li: number,
  layers: ReadonlyMap<string, { index: number; groups: ReadonlySet<string> }>,
  path: (string | number)[],
  add: IssueAdder,
  sameLayerAllowed: boolean,
): void {
  const target = layers.get(clause.layer);
  if (target === undefined) {
    add([...path, 'layer'], specMsg('spec.layerNotFound', { layer: clause.layer }));
    return;
  }
  if (target.index === li && !sameLayerAllowed) {
    add([...path, 'layer'], specMsg('spec.layerIsOwn', { layer: clause.layer }));
    return;
  }
  // A `groups` that is not a list was already refused by the clause's shape.
  const groups: readonly unknown[] = Array.isArray(clause.groups) ? clause.groups : [];
  groups.forEach((group, gi) => {
    if (typeof group !== 'string' || target.groups.has(group)) return;
    add(
      [...path, 'groups', gi],
      specMsg('spec.groupNotInLayer', { group, layer: clause.layer }),
    );
  });
}

/** A type id of `allowedChildren`: exists and, before v13, is in another layer. */
function checkChildId(
  childId: string,
  li: number,
  typeLayer: ReadonlyMap<string, number>,
  path: (string | number)[],
  add: IssueAdder,
  sameLayerAllowed: boolean,
): void {
  const childLayer = typeLayer.get(childId);
  if (childLayer === undefined) {
    add(path, specMsg('spec.typeNotFound', { typeId: childId }));
  } else if (childLayer === li && !sameLayerAllowed) {
    add(path, specMsg('spec.typeSameLayer', { typeId: childId }));
  }
}

/** Each `allowedChildren` item (id or, in v11, clause) points at something that exists. */
function checkAllowedChildren(
  spec: { formatVersion: number; layers: readonly V11Layer[] },
  typeLayer: ReadonlyMap<string, number>,
  ctx: z.RefinementCtx,
): void {
  const add = issueAdder(ctx);
  const layers = layerGroupIndex(spec.layers);
  eachV11Type(spec.layers, (type, _layer, path, li) => {
    (type.allowedChildren ?? []).forEach((item, ci) => {
      const itemPath = [...path, 'allowedChildren', ci];
      if (typeof item === 'string')
        checkChildId(
          item,
          li,
          typeLayer,
          itemPath,
          add,
          spec.formatVersion >= SAME_LAYER_VERSION,
        );
      else if (
        spec.formatVersion >= 11 &&
        isRecord(item) &&
        typeof item.layer === 'string'
      ) {
        checkChildClause(
          item,
          li,
          layers,
          itemPath,
          add,
          spec.formatVersion >= SAME_LAYER_VERSION,
        );
      }
    });
  });
}

/** First `formatVersion` in which `accepts.annotations` exists. */
const ACCEPTS_ANNOTATIONS_VERSION = 14;

/** Each `accepts` of a `ref` field and column of the type, with its path. */
function eachAccepts(
  type: V11Type,
  typePath: (string | number)[],
  visit: (annotations: readonly unknown[], path: (string | number)[]) => void,
): void {
  (type.fields ?? []).forEach((field, fi) => {
    const fieldPath = [...typePath, 'fields', fi];
    const own = field.accepts?.annotations;
    if (own !== undefined) visit(own, [...fieldPath, 'accepts', 'annotations']);
    eachColumnAccepts(field, fieldPath, visit);
  });
}

/**
 * The `accepts` of the members of a field: the columns of a table and the inner fields of an object, and of those
 * of the tables and objects among them (`formatVersion` 34 and 35).
 */
function eachColumnAccepts(
  parent: {
    columns?: readonly unknown[] | undefined;
    fields?: readonly unknown[] | undefined;
  },
  at: (string | number)[],
  visit: (annotations: readonly unknown[], path: (string | number)[]) => void,
): void {
  for (const key of ['columns', 'fields'] as const) {
    (parent[key] ?? []).forEach((member, ci) => {
      const cp = [...at, key, ci];
      const inner =
        isRecord(member) && isRecord(member.accepts) ? member.accepts : undefined;
      const items = inner?.annotations;
      if (Array.isArray(items)) visit(items, [...cp, 'accepts', 'annotations']);
      if (isRecord(member)) eachColumnAccepts(member, cp, visit);
    });
  }
}

/**
 * `accepts.annotations` (v14): before it, an error; after it, each item points at something
 * that exists, with the same texts as `allowedChildren`.
 */
function checkAcceptsAnnotations(
  spec: { formatVersion: number; layers: readonly V11Layer[] },
  typeLayer: ReadonlyMap<string, number>,
  ctx: z.RefinementCtx,
): void {
  const add = issueAdder(ctx);
  const layers = layerGroupIndex(spec.layers);
  const current = spec.formatVersion >= ACCEPTS_ANNOTATIONS_VERSION;
  eachV11Type(spec.layers, (type, _layer, path, li) => {
    eachAccepts(type, path, (items, itemsPath) => {
      if (!current) {
        add(itemsPath, onlyFormat(ACCEPTS_ANNOTATIONS_VERSION));
        return;
      }
      items.forEach((item, ii) => {
        const itemPath = [...itemsPath, ii];
        if (typeof item === 'string') {
          checkChildId(item, li, typeLayer, itemPath, add, true);
        } else if (isRecord(item) && typeof item.layer === 'string') {
          const clause: SpecChildClause = { ...item, layer: item.layer };
          checkChildClause(clause, li, layers, itemPath, add, true);
        }
      });
    });
  });
}

/** First `formatVersion` of `slots` on the type and of `code.slots`. */
export const SLOTS_VERSION = 17;

/** Raw `code` entry (or case) as far as `slots` is concerned. */
interface RawSlotCode {
  readonly slots?: unknown;
  readonly variants?: { readonly cases?: Readonly<Record<string, unknown>> } | undefined;
}

/** Each `code` entry of the type and each case of its `variants`, with the path of its `slots` key. */
function eachCodeSlots(
  code: Readonly<Record<string, unknown>> | undefined,
  typePath: (string | number)[],
  visit: (slots: unknown, path: (string | number)[]) => void,
): void {
  for (const [platform, raw] of Object.entries(code ?? {})) {
    if (!isRecord(raw)) continue;
    const entry = raw as RawSlotCode;
    const at = [...typePath, 'code', platform];
    visit(entry.slots, [...at, 'slots']);
    for (const [value, kase] of Object.entries(entry.variants?.cases ?? {})) {
      if (isRecord(kase)) {
        const path = [...at, 'variants', 'cases', value, 'slots'];
        visit((kase as RawSlotCode).slots, path);
      }
    }
  }
}

/**
 * The named slots (v17): before it, `slots` on the type and `code.slots` are an error at the exact
 * path; from it, each `accepts` item of a slot points at something that exists, with the same texts
 * and the same resolver as `allowedChildren` (a type of the own layer is allowed). Whether the slot
 * exists in the component and the parameter in the signature belong to the package (`library.ts`).
 */
function checkSlotKeys(
  spec: { formatVersion: number; layers: readonly V11Layer[] },
  typeLayer: ReadonlyMap<string, number>,
  ctx: z.RefinementCtx,
): void {
  const add = issueAdder(ctx);
  const layers = layerGroupIndex(spec.layers);
  const current = spec.formatVersion >= SLOTS_VERSION;
  eachV11Type(spec.layers, (type, _layer, path, li) => {
    eachCodeSlots(type.code, path, (slots, slotsPath) => {
      if (slots !== undefined && !current) add(slotsPath, onlyFormat(SLOTS_VERSION));
    });
    if (type.slots === undefined) return;
    if (!current) return add([...path, 'slots'], onlyFormat(SLOTS_VERSION));
    type.slots.forEach((slot, si) => {
      (Array.isArray(slot.accepts) ? slot.accepts : []).forEach((item, ii) => {
        const itemPath = [...path, 'slots', si, 'accepts', ii];
        if (typeof item === 'string')
          checkChildId(item, li, typeLayer, itemPath, add, true);
        else if (isRecord(item) && typeof item.layer === 'string') {
          const clause: SpecChildClause = { ...item, layer: item.layer };
          checkChildClause(clause, li, layers, itemPath, add, true);
          checkSlotExcept(item, itemPath, spec, add);
        }
      });
    });
  });
}

/** First `formatVersion` of `except` in a slot's `accepts` clause. */
export const SLOT_EXCEPT_VERSION = 26;

/**
 * `except` of a slot's `accepts` clause (v26): before it, an error at the key; from it, each id is
 * unique and a type that the clause covers (its layer and, with `groups`, one of its groups). A
 * clause whose layer does not exist already has its own error.
 */
function checkSlotExcept(
  clause: Readonly<Record<string, unknown>>,
  clausePath: (string | number)[],
  spec: { formatVersion: number; layers: readonly V11Layer[] },
  add: IssueAdder,
): void {
  const { except } = clause;
  if (except === undefined) return;
  const path = [...clausePath, 'except'];
  if (spec.formatVersion < SLOT_EXCEPT_VERSION) {
    add(path, onlyFormat(SLOT_EXCEPT_VERSION));
    return;
  }
  if (!Array.isArray(except)) return;
  const covered = coveredByClause(clause, spec.layers);
  const seen = new Set<unknown>();
  except.forEach((id, ei) => {
    if (typeof id !== 'string') return;
    if (seen.has(id)) {
      add([...path, ei], specMsg('spec.idRepeated', { id }));
      return;
    }
    seen.add(id);
    if (covered !== undefined && !covered.has(id)) {
      add([...path, ei], specMsg('spec.exceptNotInClause', { typeId: id }));
    }
  });
}

/** Ids of the types a clause covers (`undefined` when its layer does not exist). */
function coveredByClause(
  clause: Readonly<Record<string, unknown>>,
  layers: readonly V11Layer[],
): Set<string> | undefined {
  const layer = layers.find((l) => l.id === clause.layer);
  if (layer === undefined) return undefined;
  const wanted = Array.isArray(clause.groups) ? new Set<unknown>(clause.groups) : null;
  const ids = new Set<string>();
  for (const type of layer.annotationTypes) {
    if (wanted === null || (type.groups ?? []).some((g) => wanted.has(g))) {
      ids.add(type.id);
    }
  }
  return ids;
}

/** v11: unique group ids in the layer and the type's `groups` only with groups of its own layer. */
function checkLayerGroups(layers: readonly V11Layer[], ctx: z.RefinementCtx): void {
  const add = issueAdder(ctx);
  layers.forEach((layer, li) => {
    const declared = new Set<string>();
    (layer.groups ?? []).forEach((group, gi) => {
      if (declared.has(group.id)) {
        add(
          ['layers', li, 'groups', gi, 'id'],
          specMsg('spec.idRepeated', { id: group.id }),
        );
      }
      declared.add(group.id);
    });
    layer.annotationTypes.forEach((type, ti) => {
      (type.groups ?? []).forEach((group, gi) => {
        if (declared.has(group)) return;
        add(
          ['layers', li, 'annotationTypes', ti, 'groups', gi],
          specMsg('spec.groupNotInLayer', { group, layer: layer.id }),
        );
      });
    });
  });
}

/** v11: `docRepos` with unique ids and every object `doc` citing one of them. */
function checkDocRepos(
  spec: {
    docRepos?: readonly { readonly id: string }[] | undefined;
    documents?: readonly { readonly doc: unknown }[] | undefined;
    layers: readonly V11Layer[];
  },
  ctx: z.RefinementCtx,
): void {
  const add = issueAdder(ctx);
  const declared = new Set<string>();
  (spec.docRepos ?? []).forEach((repo, ri) => {
    if (declared.has(repo.id)) {
      add(['docRepos', ri, 'id'], specMsg('spec.idRepeated', { id: repo.id }));
    }
    declared.add(repo.id);
  });
  eachV11Type(spec.layers, (type, _layer, path) => {
    const { doc } = type;
    if (!isRecord(doc) || typeof doc.repo !== 'string' || declared.has(doc.repo)) return;
    add([...path, 'doc', 'repo'], specMsg('spec.docRepoUndeclared', { repo: doc.repo }));
  });
  (spec.documents ?? []).forEach((document, di) => {
    const { doc } = document;
    if (!isRecord(doc) || typeof doc.repo !== 'string' || declared.has(doc.repo)) return;
    add(
      ['documents', di, 'doc', 'repo'],
      specMsg('spec.docRepoUndeclared', { repo: doc.repo }),
    );
  });
}

/** From this `formatVersion` on, `documents` (library documents) exist. */
const DOCUMENTS_VERSION = 21;

/** v21: `documents` only from this version, with unique ids (the shape and the repositories are checked elsewhere). */
function checkDocuments(
  spec: {
    formatVersion: number;
    documents?: readonly { readonly id: string }[] | undefined;
  },
  ctx: z.RefinementCtx,
): void {
  if (spec.documents === undefined) return;
  const add = issueAdder(ctx);
  if (spec.formatVersion < DOCUMENTS_VERSION) {
    add(['documents'], onlyFormat(DOCUMENTS_VERSION));
    return;
  }
  const seen = new Set<string>();
  spec.documents.forEach((document, di) => {
    if (seen.has(document.id)) {
      add(['documents', di, 'id'], specMsg('spec.idRepeated', { id: document.id }));
    }
    seen.add(document.id);
  });
}

/**
 * `requiresOwner`: the type must be in the resolved set of children of some **other** type
 * (being its own sole owner does not satisfy it: no annotation could be the owner).
 */
function checkRequiresOwner(
  spec: { layers: readonly V11Layer[] },
  ctx: z.RefinementCtx,
): void {
  const owners = childSets(spec).owners;
  const add = issueAdder(ctx);
  spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      if (!type.requiresOwner) return;
      const list = owners.get(type.id);
      const path = ['layers', li, 'annotationTypes', ti, 'requiresOwner'];
      if (list === undefined) {
        add(path, specMsg('spec.ownerNoneLists', { typeId: type.id }));
      } else if (list.every((id) => id === type.id)) {
        add(path, specMsg('spec.ownerOnlySelf', { typeId: type.id }));
      }
    });
  });
}

/** The `$notices` of a token wrapper: the `formatVersion` 10 notice rules, at `[...path, '$notices']`. */
function checkTokenNotices(
  value: unknown,
  path: (string | number)[],
  ctx: z.RefinementCtx,
) {
  const at = [...path, '$notices'];
  const parsed = noticesShape.safeParse(value, REPORT_INPUT);
  if (parsed.success) return checkNotices(parsed.data, ctx, path, '$notices');
  for (const issue of parsed.error.issues) {
    forwardIssue(ctx, issue, at, true, KNOWN_SPEC_MSGS);
  }
}

/** `icons` (`formatVersion` 15 only): the path of a package `.json`. */
function checkIcons(
  spec: { formatVersion: number; icons?: unknown },
  ctx: z.RefinementCtx,
): void {
  if (spec.icons === undefined) return;
  const add = issueAdder(ctx);
  if (spec.formatVersion < 15) return add(['icons'], onlyFormat(15));
  if (typeof spec.icons !== 'string') {
    return add(['icons'], 'must be the path of a .json file in the package');
  }
  const error = packagePathError(spec.icons, '.json');
  if (error !== undefined) add(['icons'], packagePathMsg(error));
}

export const specSchema = z
  .object({
    format: z.union([z.literal(SPEC_FORMAT), z.literal(LEGACY_SPEC_FORMAT)], {
      error: FORMAT_INVALID.text,
    }),
    formatVersion: z.union(
      SPEC_FORMAT_VERSIONS.map((v) => z.literal(v)) as unknown as [
        z.ZodLiteral<SpecFormatVersion>,
        z.ZodLiteral<SpecFormatVersion>,
        ...z.ZodLiteral<SpecFormatVersion>[],
      ],
      {
        error: FORMAT_VERSION_INVALID.text,
      },
    ),
    id: nonEmpty,
    name: nonEmpty,
    version: z.number().int('must be an integer').min(1, 'must be >= 1'),
    description: z.string().optional(),
    platforms: z.array(platformShape).optional(),
    docRepos: z.array(docRepoShape).optional(),
    containers: z.array(containerShape).optional(),
    layers: z.array(layerShape),
    fonts: z.array(fontShape).optional(),
    // Validated by `parseOrigins` (the source of truth for the origin declaration), in superRefine.
    origins: z.unknown().optional(),
    migrations: z.array(migrationShape).optional(),
    // Validated by `checkTokens` (its own paths and messages), in superRefine.
    tokens: z.unknown().optional(),
    // The path is checked by `checkIcons` (version first); the file, by the library validator.
    icons: z.unknown().optional(),
    // Validated by `checkSignatureKeys` (the version, the shapes and the cross checks), in superRefine.
    fieldModels: z.unknown().optional(),
    // `formatVersion` 18 only (`checkAccessibilityKeys`, which also does the type's).
    accessibility: accessibilityShape.optional(),
    // Validated by `checkFileFormats` (the version, the shapes and the cross checks), in superRefine.
    fileFormats: z.unknown().optional(),
    // Validated by `checkContainerClasses` (the version, the shapes and the cross checks).
    containerClasses: z.unknown().optional(),
    // `formatVersion` 21 only (`checkDocuments`, which also checks the ids and the repositories).
    documents: z.array(documentShape).min(1, 'cannot be empty').optional(),
    // Validated by `checkDesign` (the version, the shapes and the cross checks), in superRefine.
    design: z.unknown().optional(),
    // Validated by `checkPatterns` (the version, the shapes and the cross checks), in superRefine.
    patterns: z.unknown().optional(),
    // Validated by `checkCatalogPage` (the version, the shape and each list item), in superRefine.
    catalogPage: z.unknown().optional(),
    // Validated by `checkInlineFormats` (the version, the shapes and each tag), in superRefine.
    inlineFormats: z.unknown().optional(),
  })
  .strict()
  .superRefine((spec, ctx) => {
    resetParseCaches();
    if (spec.platforms !== undefined && spec.formatVersion < 2) {
      addSpecIssue(ctx, ['platforms'], onlyFormat(2));
    }
    const platformIds = new Set<string>();
    (spec.platforms ?? []).forEach((platform, pi) => {
      if (platformIds.has(platform.id)) {
        addSpecIssue(
          ctx,
          ['platforms', pi, 'id'],
          specMsg('spec.idRepeated', { id: platform.id }),
        );
      }
      platformIds.add(platform.id);
    });
    // v5: `repo` on platforms. Before it, an error at the exact path.
    if (spec.formatVersion < 5) {
      (spec.platforms ?? []).forEach((platform, pi) => {
        if (platform.repo === undefined) return;
        addSpecIssue(ctx, ['platforms', pi, 'repo'], onlyFormat(5));
      });
    }
    // v7: `floating` and `appliesTo` on the type and `ref` as a `table` column. Before it, an
    // error at the exact path.
    if (spec.formatVersion < 7) {
      spec.layers.forEach((layer, li) => {
        layer.annotationTypes.forEach((type, ti) => {
          const typePath = ['layers', li, 'annotationTypes', ti];
          const only7 = (sub: (string | number)[]) =>
            addSpecIssue(ctx, [...typePath, ...sub], onlyFormat(7));
          if (type.floating !== undefined) only7(['floating']);
          if (type.appliesTo !== undefined) only7(['appliesTo']);
          type.fields.forEach((field, fi) => {
            (field.columns ?? []).forEach((column, ci) => {
              if (isRecord(column) && column.type === 'ref') {
                only7(['fields', fi, 'columns', ci, 'type']);
              }
            });
          });
        });
      });
    }
    // v8: `suggestions` and `linkedRef` on `string` fields and columns. Before it, an error at the
    // exact path.
    if (spec.formatVersion < 8) {
      spec.layers.forEach((layer, li) => {
        layer.annotationTypes.forEach((type, ti) => {
          type.fields.forEach((field, fi) => {
            const fieldPath = ['layers', li, 'annotationTypes', ti, 'fields', fi];
            const only8 = (sub: (string | number)[]) =>
              addSpecIssue(ctx, [...fieldPath, ...sub], onlyFormat(8));
            // A number's list has its own, later version (`checkTokenSuggestions`).
            if (field.suggestions !== undefined && field.type !== 'number') {
              only8(['suggestions']);
            }
            if (field.linkedRef !== undefined) only8(['linkedRef']);
            (field.columns ?? []).forEach((column, ci) => {
              if (
                isRecord(column) &&
                column.suggestions !== undefined &&
                column.type !== 'number'
              ) {
                only8(['columns', ci, 'suggestions']);
              }
              if (isRecord(column) && column.linkedRef !== undefined) {
                only8(['columns', ci, 'linkedRef']);
              }
            });
          });
        });
      });
    }
    // v9: `variants` on the `code` entry. Before it, an error at the exact path.
    if (spec.formatVersion < 9) {
      spec.layers.forEach((layer, li) => {
        layer.annotationTypes.forEach((type, ti) => {
          for (const [platform, entry] of Object.entries(type.code ?? {})) {
            if (entry.variants === undefined) continue;
            addSpecIssue(
              ctx,
              ['layers', li, 'annotationTypes', ti, 'code', platform, 'variants'],
              onlyFormat(9),
            );
          }
        });
      });
    }
    // v10: `notices` on the type, field and column. Before it, an error at the exact path.
    if (spec.formatVersion < 10) checkNoNotices(spec.layers, ctx);
    // v15: `structural` on the type. Before it, an error at the exact path.
    if (spec.formatVersion < 15) checkNoStructural(spec.layers, ctx);
    // v24: `codeOnly` on a field. Before it, an error at the exact path.
    if (spec.formatVersion < 24) checkNoCodeOnly(spec.layers, ctx);
    // v25: `decorative` on the type. Before it, an error at the exact path.
    if (spec.formatVersion < 25) checkNoDecorative(spec.layers, ctx);
    // v31: the `color` and `icon` types and `appearance`. Before it, an error at the exact path.
    if (spec.formatVersion < STYLES_VERSION) checkNoV31Keys(spec.layers, ctx);
    if (spec.formatVersion < NESTED_TABLES_VERSION) checkNestedTables(spec.layers, ctx);
    if (spec.formatVersion < OBJECT_FIELDS_VERSION) checkNoObjects(spec.layers, ctx);
    // v39: the `person` type, `multiple` and `mentions`. Before it, an error at the exact path.
    if (spec.formatVersion < MENTIONS_VERSION) checkNoV39Keys(spec.layers, ctx);
    // v38: `notes` on the type. Before it, an error at the exact path.
    if (spec.formatVersion < CATALOG_NOTES_VERSION) checkNoNotes(spec.layers, ctx);
    // v41: `placeholder` and `swatches`. Before it, an error at the exact path.
    if (spec.formatVersion < SPEC_FIELD_RESOURCES_FORMAT_VERSION) {
      checkNoFieldResources(spec.layers, ctx);
    }
    // v42: `values` on an `icon` field and `code.<platform>.rows`. Before it, an error at the exact path.
    if (spec.formatVersion < SPEC_ROWS_ICONS_FORMAT_VERSION) {
      checkNoIconValues(spec.layers, ctx);
      checkNoRows(spec.layers, ctx);
    }
    // v43: a `null` translation in `code.<platform>.values`. Before it, an error at the exact path.
    if (spec.formatVersion < SPEC_VALUE_MAPPING_FORMAT_VERSION) {
      checkNoNullTranslations(spec.layers, ctx);
    }
    // v46: `platforms[].layout`: the gate and the shape, at the exact path.
    checkPlatformLayouts(
      spec.platforms,
      spec.formatVersion,
      SPEC_CHILD_LAYOUT_FORMAT_VERSION,
      SPEC_WEIGHT_FILL_FORMAT_VERSION,
      ctx,
    );
    // v44: `icon` on a layer. Before it, an error at the exact path.
    if (spec.formatVersion < SPEC_LAYER_ICON_FORMAT_VERSION) {
      checkNoLayerIcon(spec.layers, ctx);
    }
    // v11: clauses, `groups`, roles and external document. Before it, an error at the exact path.
    if (spec.formatVersion < 11) checkNoV11Keys(spec, ctx);
    // v6: `containers`. Before it, an error at the exact path.
    if (spec.containers !== undefined && spec.formatVersion < 6) {
      addSpecIssue(ctx, ['containers'], onlyFormat(6));
    }
    const containerIds = new Set<string>();
    (spec.containers ?? []).forEach((container, ci) => {
      if (containerIds.has(container.id)) {
        addSpecIssue(
          ctx,
          ['containers', ci, 'id'],
          specMsg('spec.idRepeated', { id: container.id }),
        );
      }
      containerIds.add(container.id);
    });
    const hasPlatforms = platformIds.size > 0;
    if (spec.formatVersion < 3) checkNoSources(spec.layers, ctx);

    // v4: library. Before it, each new key is an error at the exact path.
    const v4 = spec.formatVersion >= 4;
    const plain = spec.formatVersion >= PLAIN_SOURCES_VERSION;
    const executable = v4 && !plain ? declaredSystems(spec.origins) : new Set<string>();
    if (!v4) {
      for (const key of ['fonts', 'origins', 'migrations'] as const) {
        if (spec[key] !== undefined) {
          addSpecIssue(ctx, [key], onlyFormat(4));
        }
      }
      checkNoLibraryKeys(spec.layers, ctx);
    } else if (spec.origins !== undefined) {
      if (plain) addSpecIssue(ctx, ['origins'], onlyUpTo(PLAIN_SOURCES_VERSION - 1));
      else addOriginIssues(spec.origins, ctx, spec);
    }
    if (spec.formatVersion >= 3) {
      checkSources(spec.layers, spec.formatVersion, executable, ctx);
    }
    checkExampleModes(spec.layers, spec.formatVersion, ctx);
    if (v4) {
      checkExampleSystems(spec.layers, spec.formatVersion, executable, ctx);
      checkFonts(spec.fonts ?? [], ctx);
      checkMigrationSteps(spec, spec.migrations ?? [], ctx, {
        columnOf,
        valueProblem,
        isRemoved: (field) => field.type === REMOVED_FIELD_TYPE,
        resourcesVersion: SPEC_FIELD_RESOURCES_FORMAT_VERSION,
        valueMappingVersion: SPEC_VALUE_MAPPING_FORMAT_VERSION,
        childLayoutVersion: SPEC_CHILD_LAYOUT_FORMAT_VERSION,
        childMarkingsVersion: SPEC_CHILD_MARKINGS_FORMAT_VERSION,
        weightFillVersion: SPEC_WEIGHT_FILL_FORMAT_VERSION,
      });
    }
    const layerIds = new Set<string>();
    /** type id → index of the layer where it is defined. */
    const typeLayer = new Map<string, number>();

    spec.layers.forEach((layer, li) => {
      if (layerIds.has(layer.id)) {
        addSpecIssue(
          ctx,
          ['layers', li, 'id'],
          specMsg('spec.idRepeated', { id: layer.id }),
        );
      }
      layerIds.add(layer.id);
      layer.annotationTypes.forEach((type, ti) => {
        if (typeLayer.has(type.id)) {
          addSpecIssue(
            ctx,
            ['layers', li, 'annotationTypes', ti, 'id'],
            specMsg('spec.typeIdRepeated', { id: type.id }),
          );
        } else {
          typeLayer.set(type.id, li);
        }
      });
    });

    checkAllowedChildren(spec, typeLayer, ctx);
    checkAcceptsAnnotations(spec, typeLayer, ctx);
    checkSlotKeys(spec, typeLayer, ctx);
    checkAccessibilityKeys(spec, ctx);
    checkFieldDisplay(spec, ctx, SPEC_FIELD_RESOURCES_FORMAT_VERSION);
    checkFileFormats(spec, ctx);
    checkContainerClasses(spec, ctx);
    checkContainerBackgrounds(spec, ctx);
    checkDocuments(spec, ctx);
    checkDocumentTopics(spec, ctx);
    if (spec.formatVersion >= 11) {
      checkLayerGroups(spec.layers, ctx);
      checkDocRepos(spec, ctx);
    }

    spec.layers.forEach((layer, li) => {
      layer.annotationTypes.forEach((type, ti) => {
        const tp = ['layers', li, 'annotationTypes', ti];
        if (type.code !== undefined) {
          if (!hasPlatforms) {
            ctx.addIssue({
              code: 'custom',
              path: [...tp, 'code'],
              message: 'only allowed in specializations that declare platforms',
            });
          } else {
            for (const id of Object.keys(type.code)) {
              if (platformIds.has(id)) continue;
              addSpecIssue(
                ctx,
                [...tp, 'code', id],
                specMsg('spec.platformUndeclared', { id }),
              );
            }
          }
        }
      });
    });

    checkRequiresOwner(spec, ctx);
    checkTokens(spec, ctx, checkTokenNotices);
    checkTokenSuggestions(spec, ctx, SPEC_NUMBER_SUGGESTIONS_FORMAT_VERSION);
    checkCompletion(spec, ctx);
    checkDesign(spec, ctx);
    checkUsage(spec, ctx);
    checkPatterns(spec, ctx);
    checkCatalogPage(spec, ctx);
    checkInlineFormats(spec, ctx);
    checkStyles(spec, ctx, checkStyleValue);
    checkArrows(spec, ctx, colorIssueOf);
    checkIcons(spec, ctx);
    checkSignatureKeys(spec, ctx, {
      hexFrom: SPEC_VALUE_MAPPING_FORMAT_VERSION,
      noSheetsFrom: SPEC_NO_SIGNATURES_FORMAT_VERSION,
    });
    checkCaseNulls(spec, ctx, SPEC_NO_SIGNATURES_FORMAT_VERSION);
  });

/**
 * Problem of the specialization: the `message` in English (what the MCP and the tests read)
 * and, when there is one, the `code` and `params` of the model's message catalog
 * (`src/model/messages/spec.ts`), which the interface translates.
 */
export type SpecIssue = {
  path: string;
  message: string;
  code?: ModelMessageTemplateCode;
  params?: MessageParams;
};

/** `layers[1].annotationTypes[0].fields[2].type` from a zod path. */
export function formatSpecPath(path: readonly PropertyKey[]): string {
  let out = '';
  for (const part of path) {
    if (typeof part === 'number') out += `[${part}]`;
    else out += out ? `.${String(part)}` : String(part);
  }
  return out;
}

export type SpecParseResult =
  | { ok: true; spec: Spec; ignored: IgnoredSpecField[] }
  | { ok: false; issues: SpecIssue[]; errors: string[] };

type ParsedSpec = z.infer<typeof specSchema>;

/** Without the keys of `removed`; `undefined` if none is left. */
function withoutKeys<V extends string | null>(
  record: Record<string, V> | undefined,
  removed: ReadonlySet<string>,
): Record<string, V> | undefined {
  if (record === undefined) return undefined;
  const kept = Object.entries(record).filter(([k]) => !removed.has(k));
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

/** `variants` without the removed fields' `params` in each case (a `params`-only case empties). */
function withoutRemovedInCases(
  variants: SpecCodeVariants,
  removed: ReadonlySet<string>,
): SpecCodeVariants {
  return {
    ...variants,
    cases: Object.fromEntries(
      Object.entries(variants.cases).map(([value, kase]) => {
        const { params, ...others } = kase;
        const kept = withoutKeys(params, removed);
        return [value, kept === undefined ? others : { ...others, params: kept }];
      }),
    ),
  };
}

/**
 * Removes from the types the fields of the removed type (`REMOVED_FIELD_TYPE`) and the `code`
 * `params` that cite them; returns what was ignored, with the path in the original file.
 */
function dropRemovedFields(parsed: ParsedSpec): {
  spec: Spec;
  ignored: IgnoredSpecField[];
} {
  const ignored: IgnoredSpecField[] = [];
  const layers = parsed.layers.map((layer, li) => ({
    ...layer,
    annotationTypes: layer.annotationTypes.map((type, ti) => {
      const removed = new Set<string>();
      type.fields.forEach((field, fi) => {
        if (field.type !== REMOVED_FIELD_TYPE) return;
        removed.add(field.key);
        ignored.push({
          path: `layers[${li}].annotationTypes[${ti}].fields[${fi}]`,
          typeId: type.id,
          key: field.key,
        });
      });
      if (removed.size === 0) return type;
      const { code, ...rest } = type;
      return {
        ...rest,
        fields: type.fields.filter((f) => f.type !== REMOVED_FIELD_TYPE),
        ...(code === undefined
          ? {}
          : {
              code: Object.fromEntries(
                Object.entries(code).map(([platform, entry]) => {
                  const { params, variants, ...others } = entry;
                  const kept = withoutKeys(params, removed);
                  return [
                    platform,
                    {
                      ...others,
                      ...(kept === undefined ? {} : { params: kept }),
                      ...(variants === undefined
                        ? {}
                        : { variants: withoutRemovedInCases(variants, removed) }),
                    },
                  ];
                }),
              ),
            }),
      };
    }),
  }));
  // `origins` was validated by `parseOrigins` in the schema; the shape read is its own.
  const { origins: rawOrigins, ...rest } = parsed;
  const origins =
    rawOrigins === undefined
      ? {}
      : { origins: originsOf(rawOrigins).origins.map(toSpecOrigin) };
  return { spec: { ...rest, ...origins, layers } as Spec, ignored };
}

/**
 * Keys of the removed type's fields (`REMOVED_FIELD_TYPE`) by type id, read from the raw JSON
 * of a specialization (without validating): the project's v8 → v9 migration uses them to
 * discard those fields' values. Empty if the JSON does not have the expected shape.
 */
export function removedFieldKeys(data: unknown): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  if (!isRecord(data)) return result;
  for (const layer of list(data.layers)) {
    if (!isRecord(layer)) continue;
    for (const type of list(layer.annotationTypes)) {
      if (!isRecord(type) || typeof type.id !== 'string') continue;
      for (const field of list(type.fields)) {
        if (!isRecord(field) || field.type !== REMOVED_FIELD_TYPE) continue;
        if (typeof field.key !== 'string') continue;
        const keys = result.get(type.id) ?? new Set<string>();
        keys.add(field.key);
        result.set(type.id, keys);
      }
    }
  }
  return result;
}

/** The zod issue as a `SpecIssue`, with the catalog code and parameters (without the `input`). */
function toSpecIssue(issue: z.core.$ZodIssue): SpecIssue {
  const base = { path: formatSpecPath(issue.path), message: issue.message };
  const coding = issueCoding(issue, KNOWN_SPEC_MSGS);
  if (coding === undefined) return base;
  return coding.params === undefined
    ? { ...base, code: coding.code }
    : { ...base, code: coding.code, params: coding.params };
}

/** Validates an already-read JSON; errors in the format `path: message`. */
export function parseSpec(data: unknown): SpecParseResult {
  const result = specSchema.safeParse(data, REPORT_INPUT);
  if (result.success) {
    return {
      ok: true,
      ...dropRemovedFields(expandTokenCompletion(expandTokenSuggestions(result.data))),
    };
  }
  const issues = result.error.issues.map(toSpecIssue);
  return {
    ok: false,
    issues,
    errors: issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)),
  };
}

/** Reads the JSON text of a specialization file. */
export function parseSpecText(text: string): SpecParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      issues: [
        {
          path: '',
          message: `invalid JSON: ${message}`,
          code: 'library.invalidJson',
          params: { detail: message },
        },
      ],
      errors: [`invalid JSON: ${message}`],
    };
  }
  return parseSpec(data);
}
