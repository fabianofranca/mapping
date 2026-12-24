import { HEX_COLOR_RE } from './hexColor';
import { z } from 'zod';
import {
  annotationSchema,
  arrowSchema,
  entrySchema,
  containerSchema,
  drawingModeMapSchema,
  jsonValue,
  layerIconSchema,
  layerSchema,
  pageSchema,
  anchorSchema,
  markingSchema,
  normalizeIsoDate,
  placementSchema,
  docRepoSchema,
  platformRepoSchema,
  sourceSchema,
  containerBackgroundSchema,
} from './schema';
import { PLATFORM_ID_RE, formatSpecPath, specSchema, type SpecIssue } from './spec';
import { CONTAINER_CLASS_ID_RE } from './containerClasses';
import { creationParents } from './creationRule';
import { natureOf } from './nature';
import { projectIndex } from './projectIndex';
import {
  checkPerspectiveHeader,
  perspectiveFieldSchema,
  perspectiveWholeSchema,
  usesPerspectives,
} from './proposalPerspectives';
import { COLUMNS_FIELD_PREFIX, columnsFieldSchema, usesColumns } from './proposalColumns';
import {
  annotationStyleSchema,
  checkStylesHeader,
  styleFieldSchema,
  styleWholeSchema,
  usesStyles,
} from './proposalStyles';
import { usesLayerIcons } from './proposalLayerIcons';
import {
  checkTagsHeader,
  tagFieldSchema,
  tagWholeSchema,
  usesTags,
} from './proposalTags';
import {
  CHILD_ALIGN_VALUES,
  READING_DIRECTIONS,
  type JsonValue,
  type Project,
} from './types';

// Format of the change proposal (stage 4): `proposals/<id>/proposal.json`, `formatVersion` 4 on
// creation, 5 with `revisions`, 6 with the drawing mode and 7 with the container density (only
// when the proposal uses them: `proposalFormatVersionFor`; 1 to 3 are still read). See
// docs/PROPOSAL-FORMAT.md. The zod schema here is the source of truth; reading returns the errors
// with the exact path (`changes[3].to.rect.width: …`).

export const PROPOSAL_FORMAT = 'mapping-proposal';
export const PROPOSAL_FORMAT_VERSION = 4;
/**
 * Versions read, from 1 to 25 (25 adds mirror containers, see its constant): 18 adds the `style` and `iconPack` entities (create, remove, `name` and `values.<key>` /
 * `icons.<name>` changes of the type styles and icon packs, stage #4147) and the annotation's `style` field (and a
 * `style` in the value of a created or removed annotation), and is only written when the proposal carries one (it
 * includes what 17 and the earlier ones have); an earlier file with them is refused; 17 adds the `perspective` entity (create, remove, `name` and `items.<rootId>`
 * changes of the "For everyone" perspectives, stage #2802) and is only written when the proposal carries one
 * (it includes what 16 and the earlier ones have, the merge marker included); an earlier file with the entity
 * is refused; 16 adds the `merge` marker of the merge proposal (the optional root field `merge`,
 * `{ kept }`, stage #3220) and is only written by the git merge driver (`buildMergeProposal`); an earlier file
 * with `merge` is refused (it includes what 15 and the earlier ones have); 15 adds the stored structure of the materialized markings (the marking's `parent`
 * field, `{ parentId, slot? }`, and the `slot` in the value of a created or removed marking, schema v27; the
 * `parentId` of a created materialized marking is applied, no longer recomputed) and is only written when the
 * proposal uses it (it includes what 14 and the earlier ones have; a proposal at 14 or earlier applies the
 * creation rule); 14 adds the container's `variantGroup` (the container's `variantGroup` field and
 * the `variantGroup` in the value of a created or removed container, schema v26) and is only written when the
 * proposal uses it (it includes what 13 and the earlier ones have); 13 adds the marking's `decorative` flag (the marking's `decorative` field and
 * `decorative: true` in the value of a created or removed marking, schema v25) and is only written when the
 * proposal uses it (it includes what 12 and the earlier ones have); 12 adds the drawing mode as a map axis → entry (the `project` entity's and the
 * container's `drawingMode` hold the map, schema v24) and is only written when the proposal carries one (it
 * includes what 11 and the earlier ones have; a 6 to 11 proposal with a string reads as `{ "mode": s }`); 11 adds the container classes (the container's `classes` field and the
 * `classes` in the value of a created container, schema v23) and is only written when the proposal
 * uses them (it includes what 10 and the earlier ones have); 10 adds the pages (the `page` entity, the `pageId` in the value of a
 * created or removed container and canvas marking, and the composite `page` change, schema v21)
 * and is only written when the proposal uses them (it includes what 9 and the earlier ones
 * have); 9 adds the marking's anchor (the marking's `anchor` field and
 * `anchor` in the value of a created marking, schema v20) and is only written when the proposal
 * uses it (it includes what 8 and the earlier ones have); 8 adds the reading direction (the
 * `direction` field of the container and of the project, schema v20) and is only written when
 * the proposal uses it (it includes what 7 and 6 have); 7 adds the container density (the
 * `density` field, schema v19) and is only written when the proposal uses it (it includes what 6
 * has); 6 adds the drawing mode (the `project` entity and the container's `drawingMode` field)
 * and is only written when the proposal uses it; 5 adds `revisions` (the agent's revision); 4
 * adds `insertBefore` to marking creation (its position in the array; an old app refuses 4
 * instead of dropping the field when rewriting the decisions). 3 has no `inherit` on the
 * annotation or compared `parentId` on the marking (the change from an old proposal is
 * ignored, with a warning), and brings the `canvas` level, the composite `space` change and
 * `floating`, and the `create-arrow` and `delete-arrow` changes (`arrow` entity, ME4); 2 adds
 * `add_container` to the `operations`; 1 is still valid. Creation writes 4 (6, with the drawing
 * mode).
 */
export const PROPOSAL_FORMAT_VERSIONS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24,
  25,
] as const;

/**
 * Does the revised proposal store structure (a parent or slot change, or a created materialized marking the
 * creation rule would not reproduce)? A 14-or-earlier file revised with it becomes 15 and applies the stored parents;
 * a raised file (formatVersion 19) does the same by losing its `creationRule` marker (`withoutCreationRule`).
 */
export function proposalNeedsStructure(
  changes: readonly Change[],
  after?: Project,
): boolean {
  return (
    usesStructure(changes) || (after !== undefined && createsStructure(changes, after))
  );
}

/** The proposal without the `creationRule` marker: its created materialized markings keep the stored parent. */
export function withoutCreationRule(p: Proposal): Proposal {
  const { creationRule, ...rest } = p;
  void creationRule;
  return rest;
}

/**
 * Proposal version that carries the drawing mode (schema v18): the `project` entity (field
 * `drawingMode`), the container's `drawingMode` field and the `drawingMode` in the value of a
 * created container. An earlier version would refuse the entity and the field, but would
 * silently drop the created container's `drawingMode`; so a proposal that uses it is written as
 * 6 (creation and revision do not raise the version of a proposal that does not use it). 6
 * accepts `revisions` (optional).
 */
export const PROPOSAL_DRAWING_MODE_FORMAT_VERSION = 6;

/**
 * Proposal version that carries the drawing mode as a map axis → entry (schema v24). An earlier version would
 * read the map as an invalid value (or drop a created container's `drawingMode`), so a proposal that
 * carries one is written as 12 (one that does not keeps the version it had).
 */
export const PROPOSAL_DRAWING_MODE_MAP_FORMAT_VERSION = 12;

/**
 * A container background that is a token reference (`{ "$token": … }`, schema v24) is also written in
 * proposal 12: an earlier version would read the object as an invalid color.
 */
function isTokenBackground(value: JsonValue | undefined): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { readonly $token?: JsonValue }).$token === 'string'
  );
}

/** Does the proposal carry a container background token (a created container or the `background` field)? */
export function usesBackgroundToken(changes: readonly Change[]): boolean {
  return changes.some(
    (c) =>
      c.entity === 'image' &&
      (isTokenBackground(c.field === 'background' ? c.to : undefined) ||
        isTokenBackground(c.field === 'background' ? c.from : undefined) ||
        isTokenBackground(valueBackground(c.to)) ||
        isTokenBackground(valueBackground(c.from))),
  );
}

function valueBackground(value: JsonValue): JsonValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as { readonly background?: JsonValue }).background
    : undefined;
}

/** Does the proposal use the drawing mode (so that only `formatVersion` 6 represents it)? */
export function usesDrawingMode(changes: readonly Change[]): boolean {
  return changes.some(
    (c) =>
      c.entity === 'project' ||
      (c.entity === 'image' &&
        (c.field === 'drawingMode' || hasDrawingMode(c.to) || hasDrawingMode(c.from))),
  );
}

/**
 * Proposal version that carries the container density (schema v19): the `density` field and the
 * `density` in the value of a created container. An earlier version would refuse the field, but
 * would silently drop the created container's `density`; so a proposal that uses it is written
 * as 7 (creation and revision do not raise the version of a proposal that does not use it). 7
 * accepts `revisions` (optional) and everything 6 accepts.
 */
export const PROPOSAL_DENSITY_FORMAT_VERSION = 7;

/** Does the proposal use the container density (so that only `formatVersion` 7 represents it)? */
export function usesDensity(changes: readonly Change[]): boolean {
  return changes.some(
    (c) =>
      c.entity === 'image' &&
      (c.field === 'density' || hasDensity(c.to) || hasDensity(c.from)),
  );
}

function hasDensity(value: JsonValue): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { readonly density?: JsonValue }).density === 'number'
  );
}

/**
 * Proposal version that carries the reading direction (schema v20): the `direction` field of the
 * container and of the `project` entity and the `direction` in the value of a created container.
 * An earlier version would silently drop the `direction` of the created container and of the
 * project entity; so a proposal that uses it is written as 8 (creation and revision do not
 * raise the version of a proposal that does not use it). 8 accepts `revisions` (optional) and
 * everything 7 accepts.
 */
export const PROPOSAL_DIRECTION_FORMAT_VERSION = 8;

/** Does the proposal use the reading direction (so that only `formatVersion` 8 represents it)? */
export function proposalUsesDirection(changes: readonly Change[]): boolean {
  return changes.some(
    (c) =>
      (c.entity === 'image' && c.field === 'direction') ||
      ((c.entity === 'image' || c.entity === 'project') &&
        (hasDirection(c.to) || hasDirection(c.from))),
  );
}

function hasDirection(value: JsonValue): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { readonly direction?: JsonValue }).direction === 'string'
  );
}

/**
 * Proposal version that carries the marking's anchor (schema v20): the `anchor` field of a
 * marking (the anchor value or `null`) and the `anchor` in the value of a created marking. An
 * earlier version would silently drop the created marking's anchor (and refuse the new field);
 * so a proposal that uses it is written as 9. `snap_to_anchor` does not need it: it is just the
 * Position (`rect`) change.
 */
export const PROPOSAL_ANCHOR_FORMAT_VERSION = 9;

/** Does the proposal use the marking's anchor (so that only `formatVersion` 9 represents it)? */
export function proposalUsesAnchor(changes: readonly Change[]): boolean {
  return changes.some(
    (c) =>
      c.entity === 'marking' &&
      (c.field === 'anchor' || hasAnchor(c.to) || hasAnchor(c.from)),
  );
}

function hasAnchor(value: JsonValue): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (value as { readonly anchor?: JsonValue }).anchor != null
  );
}

/**
 * Proposal version that carries the pages (schema v21): the `page` entity (creation, removal and the
 * `name` and `position` fields), the composite `page` change of a container or canvas marking
 * (`{ pageId, position }`) and the `pageId` in the value of a created or removed container and
 * canvas marking. An earlier version would silently drop the `pageId` of a created value (the
 * reader ignores unknown keys), so a proposal that uses pages is written as 10. A created root
 * with no `pageId` goes to the first page when applied (what a proposal without pages always
 * meant), so creating on the first page does not need 10.
 */
export const PROPOSAL_PAGES_FORMAT_VERSION = 10;

/** Does the proposal use pages (so that only `formatVersion` 10 represents it)? */
export function usesPages(changes: readonly Change[]): boolean {
  return changes.some(changeUsesPages);
}

function changeUsesPages(c: Change): boolean {
  if (c.entity === 'page') return true;
  if (c.entity !== 'image' && c.entity !== 'marking') return false;
  if (c.field !== null) return c.field === 'page';
  return hasPageId(c.to) || hasPageId(c.from);
}

function hasPageId(value: JsonValue): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { readonly pageId?: JsonValue }).pageId === 'string'
  );
}

/**
 * Proposal version that carries the container's variant group (schema v26): the `variantGroup` field (the
 * group id, or `null` to leave the group) and the `variantGroup` in the value of a created or removed
 * container. An earlier version would silently drop the group of a created container (the reader ignores
 * unknown keys), so a proposal that uses it is written as 14. A whole container without the key has no
 * group, and the writer only writes the key when there is one, so a proposal that never touches the
 * variants keeps the version it had.
 */
export const PROPOSAL_VARIANT_GROUP_FORMAT_VERSION = 14;

/** Does the proposal use the variant group (so that only `formatVersion` 14 represents it)? */
export function usesVariantGroup(changes: readonly Change[]): boolean {
  return changes.some(
    (c) =>
      c.entity === 'image' &&
      (c.field === 'variantGroup' || hasVariantGroup(c.to) || hasVariantGroup(c.from)),
  );
}

function hasVariantGroup(value: JsonValue): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { readonly variantGroup?: JsonValue }).variantGroup === 'string' &&
    (value as { readonly variantGroup?: string }).variantGroup !== ''
  );
}

/**
 * Proposal version that carries the stored structure of the materialized markings (schema v27, stage #3087):
 * the marking's `parent` field (`{ parentId, slot? }`, `parentId` null when it is loose) and the `slot` in the
 * value of a created or removed marking. In this version the `parentId` and `slot` of a created materialized
 * marking are applied as they come; an earlier version would recompute the parent from the geometry (the
 * creation rule), so a proposal whose created materialized marking has a parent or a slot, or that changes the
 * parent of one, is written as 15. A proposal that never touches the structure keeps the version it had.
 */
export const PROPOSAL_STRUCTURE_FORMAT_VERSION = 15;

/**
 * Proposal version that carries the merge marker (stage #3220): the optional root field `merge`, which only
 * the git merge driver writes (`buildMergeProposal`, `src/model/mergeProposal.ts`). An earlier reader would
 * drop the unknown key and rewrite the file without it, so a proposal with `merge` is written as 16 and an
 * earlier version with the field is refused ("the merge marker only exists in formatVersion 16 or later"),
 * never read with the marker dropped. 16 includes what 15 has; the app keeps `merge` when it rewrites
 * decisions and notes, as it keeps `revisions`.
 */
export const PROPOSAL_MERGE_FORMAT_VERSION = 16;

/**
 * Proposal version that carries the `perspective` entity (stage #2802): the creation, removal and rename of the
 * "For everyone" perspectives and the `items.<rootId>` changes (send, move and remove of a root in one). An
 * earlier reader would refuse the unknown entity as an entity error; the version makes the refusal explicit
 * ("perspectives only exist in formatVersion 17 or later"). 17 includes what 16 and the earlier ones have.
 */
export const PROPOSAL_PERSPECTIVES_FORMAT_VERSION = 17;

/**
 * Proposal version that carries the type styles and icon packs (stage #4147, schema v30): the `style` entity
 * (created and removed whole, updated by `name` and `values.<key>`), the `iconPack` entity (created and removed
 * whole as `{ id, name, file, icons }`, updated by `name` and `icons.<name>`; the file of a created pack waits in
 * `proposals/<id>/icons/<pack>.json`) and the annotation's `style` field, also as the `style` of a created or
 * removed annotation. An earlier reader would refuse the entities and the field, but would silently drop the `style`
 * of a created annotation; the version makes the refusal explicit ("styles only exist in formatVersion 18 or
 * later"). 18 includes what 17 and the earlier ones have.
 */
export const PROPOSAL_STYLES_FORMAT_VERSION = 18;

/**
 * Proposal version that records who reviewed (stage #4168): the optional `by` (`{ name, email }`) on a decision,
 * an apply and a note, and the optional root `creationRule` marker. An earlier reader that rewrites the decisions
 * would drop every `by` without a trace, so only the app's review writes 19 (`withReviewerFormat`, on its first
 * write that carries a `by`) and an earlier version with a `by` or the marker is refused ("who decided only exists
 * in formatVersion 19 or later"). 19 includes what 18 and the earlier ones have. Creation, the merge driver and
 * the restore never write it.
 */
export const PROPOSAL_REVIEWERS_FORMAT_VERSION = 19;

/**
 * Proposal version that carries the custom table columns and, with stage #5100's C2, the `tag` entity (provisional
 * until the closing): the annotation's and the style's `columns.<field key>` field (the whole list of that table
 * field, `null` = the holder's own list is dropped) and the `columns` of a created or removed annotation or style.
 * An earlier reader would drop a created annotation's `columns` without a trace, so only 20 represents them ("columns
 * only exist in formatVersion 20 or later"). 20 includes what 19 and the earlier ones have; creation and revision
 * write it only when a change carries columns (or tags), and a 20 never goes down. Gate of every later phase of the
 * stage that touches the proposal format.
 */
export const PROPOSAL_COLUMNS_TAGS_FORMAT_VERSION = 20;

/**
 * Proposal version that carries the edited value of a merge conflict (stage #5229, RV7; 21 was free on `main` at the
 * closing): the optional `value` on an `accepted` decision of a merge proposal's editable field (a
 * marking's or annotation's `name`, `values.<key>` or `entries.<id>` update). Applying the change uses `value` in
 * place of its `to`. An earlier reader that rewrites the decisions would drop the `value` without a trace, so only
 * the app's merge review writes 21 (`withMergeEditFormat`, on its first write that carries a `value`) and an
 * earlier version with a `value` is refused ("the edited value only exists in formatVersion 21 or later"). 21
 * includes what 20 and the earlier ones have, and never goes down. Gate of every reader: this constant.
 */
export const PROPOSAL_MERGE_EDIT_FORMAT_VERSION = 21;

/**
 * Proposal version that carries the layer icon (stage #5127, LM1; 21 was taken by the merge edit, so the number is 22
 * and provisional until the closing): the `icon` field of a `layer` change (`null` removes it) and the `icon` in the
 * value of a created or removed layer. An earlier reader would drop a created layer's `icon` without a trace, so only
 * 22 represents it ("layer icons only exist in formatVersion 22 or later"); creation and revision write it only when
 * a change carries one. 22 includes what 21 and the earlier ones have, and never goes down. Gate of every reader:
 * this constant.
 */
export const PROPOSAL_LAYER_ICONS_FORMAT_VERSION = 22;

/**
 * Proposal version that carries the marking's own layout keys (stage #5491, A1; provisional, 23 on today's `main`, the
 * closing renumbers): the `align`, `justify`, `weight` and `span` fields of a marking change (`null` clears a key) and the
 * keys in the value of a created or removed marking. An earlier reader would drop a created marking's keys without a
 * trace, so only 23 represents them ("a child's own layout only exists in formatVersion 23 or later"); creation and
 * revision write it only when a change or a created marking carries a key. 23 includes what the earlier ones have and
 * never goes down. Gate of every reader: this constant.
 */
export const PROPOSAL_CHILD_LAYOUT_FORMAT_VERSION = 23;

/**
 * Proposal version that carries the marking's `weightFill` (stage #5622, WF1; provisional, 24 after `epic/child-layout`'s
 * 23, the closing renumbers): the `weightFill` field of a marking change (`null` clears it) and the key in the value of a
 * created or removed marking. An earlier reader would drop a created marking's key without a trace, so only 24
 * represents it ("a weight fill only exists in formatVersion 24 or later"); creation and revision write it only when a
 * change or a created marking carries the key. 24 includes what the earlier ones have and never goes down. Gate of every
 * reader: this constant.
 */
export const PROPOSAL_WEIGHT_FILL_FORMAT_VERSION = 24;

/**
 * Proposal version that carries the mirror containers (schema v36, stage #5513; provisional, 25 after the weight
 * fill's 24, the closing renumbers): the `mirrorOf` in the value of a created or removed container. An earlier
 * reader would drop the key of a created mirror without a trace (leaving a container with no file and no
 * background), so only 25 represents it ("a mirror container only exists in formatVersion 25 or later");
 * creation and revision write it only when a created or removed container carries the key. 25 includes what the
 * earlier ones have and never goes down. Gate of every reader: this constant.
 */
export const PROPOSAL_MIRRORS_FORMAT_VERSION = 25;

function hasMirrorOf(value: JsonValue): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const { mirrorOf } = value as Readonly<Record<string, JsonValue>>;
  return typeof mirrorOf === 'string' && mirrorOf !== '';
}

/** Does the proposal carry a mirror container (so that only `formatVersion` 25 represents it)? */
export function usesMirrors(changes: readonly Change[]): boolean {
  return changes.some(
    (c) => c.entity === 'image' && (hasMirrorOf(c.to) || hasMirrorOf(c.from)),
  );
}

/** Mirrors exist from formatVersion 25: an earlier file with `mirrorOf` is refused. */
function checkMirrorsVersion(
  p: { readonly formatVersion: number; readonly changes: readonly Change[] },
  add: AddIssue,
): void {
  if (p.formatVersion >= PROPOSAL_MIRRORS_FORMAT_VERSION) return;
  p.changes.forEach((c, i) => {
    if (usesMirrors([c])) {
      add(
        ['changes', i, 'entity'],
        `a mirror container only exists in formatVersion ${PROPOSAL_MIRRORS_FORMAT_VERSION} or later`,
      );
    }
  });
}

const CHILD_LAYOUT_FIELDS: readonly string[] = ['align', 'justify', 'weight', 'span'];

function hasWeightFill(value: JsonValue): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = value as Readonly<Record<string, JsonValue>>;
  return record.weightFill !== undefined && record.weightFill !== null;
}

/** Does the proposal carry a marking's `weightFill` (so that only `formatVersion` 24 represents it)? */
export function usesWeightFill(changes: readonly Change[]): boolean {
  return changes.some(
    (c) =>
      c.entity === 'marking' &&
      (c.field === 'weightFill' || hasWeightFill(c.to) || hasWeightFill(c.from)),
  );
}

/** `weightFill` exists from formatVersion 24: an earlier file with its field or key is refused. */
function checkWeightFillVersion(
  p: { readonly formatVersion: number; readonly changes: readonly Change[] },
  add: AddIssue,
): void {
  if (p.formatVersion >= PROPOSAL_WEIGHT_FILL_FORMAT_VERSION) return;
  p.changes.forEach((c, i) => {
    if (usesWeightFill([c])) {
      add(
        ['changes', i, 'entity'],
        `a weight fill only exists in formatVersion ${PROPOSAL_WEIGHT_FILL_FORMAT_VERSION} or later`,
      );
    }
  });
}

function hasChildLayout(value: JsonValue): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = value as Readonly<Record<string, JsonValue>>;
  return CHILD_LAYOUT_FIELDS.some(
    (key) => record[key] !== undefined && record[key] !== null,
  );
}

/** Does the proposal carry a marking's own layout keys (so that only `formatVersion` 23 represents them)? */
export function usesChildLayout(changes: readonly Change[]): boolean {
  return changes.some(
    (c) =>
      c.entity === 'marking' &&
      // A field counts by its name alone (an `anchor` value has its own `align`); only a whole marking is read.
      (c.field !== null
        ? CHILD_LAYOUT_FIELDS.includes(c.field)
        : hasChildLayout(c.to) || hasChildLayout(c.from)),
  );
}

/** The child's own layout exists from formatVersion 23: an earlier file with its fields or keys is refused. */
function checkChildLayoutVersion(
  p: { readonly formatVersion: number; readonly changes: readonly Change[] },
  add: AddIssue,
): void {
  if (p.formatVersion >= PROPOSAL_CHILD_LAYOUT_FORMAT_VERSION) return;
  p.changes.forEach((c, i) => {
    if (usesChildLayout([c])) {
      add(
        ['changes', i, 'entity'],
        `a child's own layout only exists in formatVersion ${PROPOSAL_CHILD_LAYOUT_FORMAT_VERSION} or later`,
      );
    }
  });
}

/** Can the merge review edit this change's value (D29)? A name, `values.<key>` or `entries.<id>` update of a marking or annotation. */
export function isMergeEditable(c: Change): boolean {
  if (c.kind !== 'update' || (c.entity !== 'marking' && c.entity !== 'annotation')) {
    return false;
  }
  const field = c.field;
  return (
    field === 'name' ||
    (field !== null &&
      (field.startsWith(VALUES_FIELD_PREFIX) || field.startsWith(ENTRIES_FIELD_PREFIX)))
  );
}

/** The entities a merge can keep as ours: the change entities, plus what the proposal does not compare. */
export const MERGE_KEPT_ENTITIES = [
  'specialization',
  'platformRepo',
  'docRepo',
  'project',
  'layer',
  'page',
  'image',
  'marking',
  'arrow',
  'annotation',
  'perspective',
  'style',
  'iconPack',
  'tag',
  'arrival',
  'projectInfo',
] as const satisfies readonly (
  ChangeEntity | 'perspective' | 'arrival' | 'projectInfo'
)[];

/** What a merge kept as ours, with no review, as the `merge` marker lists it (`MergeKept`, `projectMerge.ts`). */
export interface ProposalMergeKept {
  readonly entity: (typeof MERGE_KEPT_ENTITIES)[number];
  readonly id: string;
  readonly field: string | null;
}

/** The `merge` marker of a merge proposal (formatVersion 16). */
export interface ProposalMerge {
  readonly kept: readonly ProposalMergeKept[];
}

/**
 * Does the proposal use the stored structure through what its changes say alone: a `parent` change of a
 * marking, or a `slot` in the value of a created or removed marking? (`proposalFormatVersionFor` also reads a
 * created materialized marking with a parent, which only the proposed project knows.)
 */
export function usesStructure(changes: readonly Change[]): boolean {
  return changes.some(
    (c) =>
      c.entity === 'marking' &&
      (c.field === 'parent' || hasSlot(c.to) || hasSlot(c.from)),
  );
}

function hasSlot(value: JsonValue): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as { readonly slot?: JsonValue }).slot === 'string'
  );
}

/**
 * The created markings of `changes` that are materialized in `after` and whose stored structure the creation
 * rule would not reproduce: they have a slot or a parent, or they are loose where the geometry gives one.
 */
function createsStructure(changes: readonly Change[], after: Project): boolean {
  const ids = changes
    .filter((c) => c.entity === 'marking' && c.kind === 'create')
    .map((c) => c.entityId)
    .filter((id) => natureOf(after, id) === 'materialized');
  if (ids.length === 0) return false;
  const rule = creationParents(after, ids);
  const byId = projectIndex(after).markings;
  return ids.some((id) => {
    const m = byId.get(id);
    return m !== undefined && (m.parentId !== null || (rule.get(id) ?? null) !== null);
  });
}

/**
 * Proposal version that carries the marking's decorative flag (schema v25): the `decorative` field of a
 * marking and `decorative: true` in the value of a created or removed marking. An earlier version would
 * silently drop the flag of a created marking (the reader ignores unknown keys), so a proposal that uses
 * it is written as 13. A whole marking without the key reads as `false`, and the writer only writes the
 * key when it is `true`, so a proposal that never touches the flag keeps the version it had.
 */
export const PROPOSAL_DECORATIVE_FORMAT_VERSION = 13;

/** Does the proposal use the decorative flag (so that only `formatVersion` 13 represents it)? */
export function usesDecorative(changes: readonly Change[]): boolean {
  return changes.some(
    (c) =>
      c.entity === 'marking' &&
      (c.field === 'decorative' || hasDecorative(c.to) || hasDecorative(c.from)),
  );
}

function hasDecorative(value: JsonValue): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (value as { readonly decorative?: JsonValue }).decorative === true
  );
}

/**
 * Proposal version that carries the container classes (schema v23): the container's `classes` field
 * (the whole map set id → class id, or `null`) and the `classes` in the value of a created container.
 * An earlier version would silently drop the created container's `classes` (and refuse the new
 * field); so a proposal that uses it is written as 11, following the pattern of the drawing mode (6).
 */
export const PROPOSAL_CONTAINER_CLASSES_FORMAT_VERSION = 11;

/** Does the proposal use the container classes (so that only `formatVersion` 11 represents it)? */
export function usesContainerClasses(changes: readonly Change[]): boolean {
  return changes.some(
    (c) =>
      c.entity === 'image' &&
      (c.field === 'classes' || hasContainerClasses(c.to) || hasContainerClasses(c.from)),
  );
}

function hasContainerClasses(value: JsonValue): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (value as { readonly classes?: JsonValue }).classes != null
  );
}

/** A 20 file, or changes that carry custom columns or tags: formatVersion 20. */
function keepsOrUsesColumnsTags(changes: readonly Change[], current: number): boolean {
  return (
    current === PROPOSAL_COLUMNS_TAGS_FORMAT_VERSION ||
    usesColumns(changes) ||
    usesTags(changes)
  );
}

/** 21 (merge edit, only kept), 20 (columns and tags) and 19 (reviewers, only kept), in that order. */
function keptOrColumnsVersion(
  changes: readonly Change[],
  current: number,
): (typeof PROPOSAL_FORMAT_VERSIONS)[number] | undefined {
  if (current === PROPOSAL_MERGE_EDIT_FORMAT_VERSION)
    return PROPOSAL_MERGE_EDIT_FORMAT_VERSION;
  if (keepsOrUsesColumnsTags(changes, current))
    return PROPOSAL_COLUMNS_TAGS_FORMAT_VERSION;
  return current === PROPOSAL_REVIEWERS_FORMAT_VERSION
    ? PROPOSAL_REVIEWERS_FORMAT_VERSION
    : undefined;
}

/** 22 (the layer icon), then 21 (merge edit, only kept), 19 (reviewers, only kept) or 20 (columns and tags). */
function iconsOrKeptVersion(
  changes: readonly Change[],
  current: number,
): (typeof PROPOSAL_FORMAT_VERSIONS)[number] | undefined {
  if (current === PROPOSAL_LAYER_ICONS_FORMAT_VERSION || usesLayerIcons(changes)) {
    return PROPOSAL_LAYER_ICONS_FORMAT_VERSION;
  }
  return keptOrColumnsVersion(changes, current);
}

/** 25 (mirror containers), 24 (`weightFill`), then 23 (the child's own layout). */
function layoutVersionFor(
  changes: readonly Change[],
  current: number,
): (typeof PROPOSAL_FORMAT_VERSIONS)[number] | undefined {
  if (current === PROPOSAL_MIRRORS_FORMAT_VERSION || usesMirrors(changes)) {
    return PROPOSAL_MIRRORS_FORMAT_VERSION;
  }
  if (current === PROPOSAL_WEIGHT_FILL_FORMAT_VERSION || usesWeightFill(changes)) {
    return PROPOSAL_WEIGHT_FILL_FORMAT_VERSION;
  }
  if (current === PROPOSAL_CHILD_LAYOUT_FORMAT_VERSION || usesChildLayout(changes)) {
    return PROPOSAL_CHILD_LAYOUT_FORMAT_VERSION;
  }
  return undefined;
}

/** 25 (mirrors), 24 (`weightFill`), 23 (the child's own layout), then 21 (merge edit, only kept), 19 (reviewers, only kept), 18 (styles), 17 (perspectives) or 16 (the merge marker, never written by a creation or revision): the versions above the loop. */
function newestVersionFor(
  changes: readonly Change[],
  current: number,
): (typeof PROPOSAL_FORMAT_VERSIONS)[number] | undefined {
  const layout = layoutVersionFor(changes, current);
  if (layout !== undefined) return layout;
  const kept = iconsOrKeptVersion(changes, current);
  if (kept !== undefined) return kept;
  if (current === PROPOSAL_STYLES_FORMAT_VERSION || usesStyles(changes)) {
    return PROPOSAL_STYLES_FORMAT_VERSION;
  }
  if (current === PROPOSAL_PERSPECTIVES_FORMAT_VERSION || usesPerspectives(changes)) {
    return PROPOSAL_PERSPECTIVES_FORMAT_VERSION;
  }
  return current === PROPOSAL_MERGE_FORMAT_VERSION
    ? PROPOSAL_MERGE_FORMAT_VERSION
    : undefined;
}

/**
 * The `formatVersion` that creation or revision writes: 18 with styles, icon packs or an annotation's style, 17 with perspectives, 15 with a stored structure, 14 with a variant group, 13 with a decorative marking, 12 with a drawing mode map, 11 with container classes, 10 with pages, 9 with an anchor, 8 with a direction, 7
 * with a density, 6 with a drawing mode, otherwise `fallback` (4 on creation, 5 on revision).
 * `current` is the version of the proposal being rewritten: a 6 to 18 never goes down. `after` is the
 * proposed project: with it, a created materialized marking that has a parent also asks for 15.
 */
export function proposalFormatVersionFor(
  changes: readonly Change[],
  fallback: number,
  current = 0,
  after?: Project,
): (typeof PROPOSAL_FORMAT_VERSIONS)[number] {
  const newest = newestVersionFor(changes, current);
  if (newest !== undefined) return newest;
  if (current === PROPOSAL_STRUCTURE_FORMAT_VERSION || usesStructure(changes)) {
    return PROPOSAL_STRUCTURE_FORMAT_VERSION;
  }
  if (after !== undefined && createsStructure(changes, after)) {
    return PROPOSAL_STRUCTURE_FORMAT_VERSION;
  }
  for (const [version, uses] of VERSIONS_BY_FEATURE) {
    if (current === version || uses(changes)) return version;
  }
  return fallback as (typeof PROPOSAL_FORMAT_VERSIONS)[number];
}

/** The versions a feature requires, from the newest (it includes what the earlier ones have). */
const VERSIONS_BY_FEATURE: readonly (readonly [
  (typeof PROPOSAL_FORMAT_VERSIONS)[number],
  (changes: readonly Change[]) => boolean,
])[] = [
  [PROPOSAL_VARIANT_GROUP_FORMAT_VERSION, usesVariantGroup],
  [PROPOSAL_DECORATIVE_FORMAT_VERSION, usesDecorative],
  [
    PROPOSAL_DRAWING_MODE_MAP_FORMAT_VERSION,
    (changes) => usesDrawingModeMap(changes) || usesBackgroundToken(changes),
  ],
  [PROPOSAL_CONTAINER_CLASSES_FORMAT_VERSION, usesContainerClasses],
  [PROPOSAL_PAGES_FORMAT_VERSION, usesPages],
  [PROPOSAL_ANCHOR_FORMAT_VERSION, proposalUsesAnchor],
  [PROPOSAL_DIRECTION_FORMAT_VERSION, proposalUsesDirection],
  [PROPOSAL_DENSITY_FORMAT_VERSION, usesDensity],
  [PROPOSAL_DRAWING_MODE_FORMAT_VERSION, usesDrawingMode],
];

function hasDrawingMode(value: JsonValue): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (value as { readonly drawingMode?: JsonValue }).drawingMode != null
  );
}

/** Does the proposal carry a drawing mode (a map on either side of the project, the container field or a container value)? */
export function usesDrawingModeMap(changes: readonly Change[]): boolean {
  return changes.some((c) => {
    if (c.entity === 'project') return hasDrawingMode(c.to) || hasDrawingMode(c.from);
    if (c.entity !== 'image') return false;
    if (c.field === 'drawingMode') return c.to != null || c.from != null;
    return hasDrawingMode(c.to) || hasDrawingMode(c.from);
  });
}

/**
 * Version written by the agent's revision (`reviseProposal`): 5, with `revisions` at the root (6,
 * when the proposal uses the drawing mode, keeps 6). Creation keeps writing
 * `PROPOSAL_FORMAT_VERSION` (4); whoever rewrites decisions and notes keeps the file's version.
 * See docs/PROPOSAL-FORMAT.md, "Agent revision".
 */
export const PROPOSAL_REVISED_FORMAT_VERSION = 5;
/** Folder of the proposals, relative to the project root. */
export const PROPOSALS_DIR = 'proposals';
/** Name of the proposal file inside `proposals/<id>/`. */
export const PROPOSAL_FILE = 'proposal.json';

/**
 * `open`: under review. `applied`: everything decided and the accepted ones applied.
 * `superseded`: replaced by another (the accepted ones can still be applied; the pending ones
 * cannot). `withdrawn`: withdrawn by the agent. `rejected`: the review finished with nothing
 * applied (the person concluded it).
 */
export type ProposalStatus = 'open' | 'applied' | 'superseded' | 'withdrawn' | 'rejected';
export const PROPOSAL_STATUSES: readonly ProposalStatus[] = [
  'open',
  'applied',
  'superseded',
  'withdrawn',
  'rejected',
];

export type ChangeKind = 'create' | 'update' | 'remove';

/** Entities a change can alter. The first three form the "Project" group. */
export type ChangeEntity =
  | 'specialization'
  | 'platformRepo'
  | 'docRepo'
  | 'project'
  | 'layer'
  | 'page'
  | 'image'
  | 'marking'
  | 'arrow'
  | 'annotation'
  | 'perspective'
  | 'style'
  | 'iconPack'
  | 'tag';

export const CHANGE_ENTITIES: readonly ChangeEntity[] = [
  'specialization',
  'platformRepo',
  'docRepo',
  'project',
  'layer',
  'page',
  'image',
  'marking',
  'arrow',
  'annotation',
  'perspective',
  'style',
  'iconPack',
  'tag',
];

/**
 * Fields altered on an image (`file` is the swap: `{ file, width, height }`). `background` and
 * `size` (`{ width, height }`) only exist on a container without a file (v10). `page` is the page
 * change (`{ pageId, position }`, the position being the `placement` on the destination page,
 * formatVersion 10): one change, so the reviewer does not accept half of it; `placement` is only
 * a separate field when the page does not change.
 */
export const IMAGE_FIELDS = [
  'name',
  'file',
  'background',
  'size',
  'placement',
  'markingColor',
  'locked',
  'source',
  'drawingMode',
  'density',
  'direction',
  'classes',
  'variantGroup',
  'page',
] as const;
/**
 * Fields altered on a marking. `space` is the change of space (`{ containerId, rect }`, a null
 * `containerId` is the canvas): it becomes a single change so the reviewer does not accept half
 * of it; `rect` is only a separate field when the space does not change. `floating` is
 * compared; `parent` (formatVersion 15, `{ parentId, slot? }`) is the stored parent of a materialized marking, and
 * the `parentId` of an observation marking is derived (the settle recomputes it) and is not compared. `containerId`
 * alone is the format from before v13, still accepted when reading. `position`: index among the
 * siblings (same space and same parent), only when the relative order changes. `page` is the
 * page change of a canvas marking (`{ pageId, position }`, the position being the `rect` on the
 * destination page, formatVersion 10); it replaces `rect` when it is there.
 */
export const MARKING_FIELDS = [
  'name',
  'space',
  'rect',
  'containerId',
  'floating',
  'locked',
  'source',
  'position',
  'anchor',
  'page',
  'decorative',
  'parent',
  'align',
  'justify',
  'weight',
  'weightFill',
  'span',
] as const;
/**
 * The arrow (v13, ME4) only has creation and removal (`create-arrow`, `delete-arrow`): no field
 * is compared. The route (`points`) belongs only to the person and never comes from a proposal;
 * the style, name, lock and endpoints of an arrow that already exists are not proposed either (a
 * change like that is ignored when reading, with a warning). An annotation on an arrow uses the
 * usual annotation changes.
 */
export const ARROW_FIELDS = [] as const;
/**
 * Fixed fields of an annotation. Besides them: `values.<key>` (a field of the typed one) and
 * `entries.<id>` (a pair of the free one). `type` is the type swap, which carries `type`,
 * `values` and `entries` together (e.g. the conversion to free when removing a specialization).
 */
export const ANNOTATION_FIELDS = [
  'name',
  'parentAnnotationId',
  'parentRole',
  'markingId',
  'layerId',
  'type',
  'style',
] as const;
/** `position` is the index in the layer list (only when the relative order changes). */
export const LAYER_FIELDS = ['name', 'color', 'icon', 'spec', 'position'] as const;
/** `position` is the index in the page list (only when the relative order changes). */
export const PAGE_FIELDS = ['name', 'position'] as const;

export const VALUES_FIELD_PREFIX = 'values.';
export const ENTRIES_FIELD_PREFIX = 'entries.';

/**
 * An isolated change. `from` is the value at the time of the proposal and `to` the proposed
 * one: on creation, `from` is `null` and `to` the whole entity; on removal, the opposite; on
 * update, the values of the `field` (specialization and repository have no field: `field` is
 * `null` and the values are the whole entity). `imageId` and `markingId` say in which image and
 * item (marking) the change appears in the review: both `null` is the Project group; a null
 * `imageId` with `markingId` is a canvas marking (and its annotations). The arrow
 * (`entity: "arrow"`) is an item like the marking: `markingId` is its id and `imageId` the
 * container of the origin marking (or `null`, the canvas); its annotations carry the same pair.
 */
export interface Change {
  readonly id: string;
  readonly kind: ChangeKind;
  readonly entity: ChangeEntity;
  /** Id of the entity; for the repository, the platform id. */
  readonly entityId: string;
  readonly imageId: string | null;
  readonly markingId: string | null;
  readonly field: string | null;
  readonly from: JsonValue;
  readonly to: JsonValue;
  /**
   * Only on marking creation (formatVersion 4): the id of a base marking before which the
   * created one enters the applier's array, chosen (`proposalAnchors`) so that ties come out as
   * in the proposed project. Absent or `null`: the created one goes to the end. An anchor that
   * is not in the base when applying (removed, or nonexistent) also sends it to the end.
   */
  readonly insertBefore?: string | null;
}

export type DecisionState = 'accepted' | 'rejected';

/** Who decided, applied or wrote (formatVersion 19): the same `{ name, email }` as a conversation's `resolved.by`. */
export interface ProposalPerson {
  readonly name: string;
  readonly email: string;
}

export interface Decision {
  readonly state: DecisionState;
  readonly at: string;
  /** Who wrote this state (formatVersion 19); absent = unknown. */
  readonly by?: ProposalPerson;
  /** The edited value of a merge conflict (formatVersion 21): applied in place of the change's `to`. */
  readonly value?: JsonValue;
}

/** Decision of each change (by id). Absent change = no decision. */
export type ProposalDecisions = { readonly [changeId: string]: Decision };

/** Changes already carried out in the project (by id), with the date. */
export type ProposalApplied = {
  readonly [changeId: string]: { readonly at: string; readonly by?: ProposalPerson };
};

/** Review levels. `canvas` is the group of canvas markings, a sibling of the containers. */
export type ReviewLevel = 'proposal' | 'project' | 'canvas' | 'image' | 'item' | 'change';

/**
 * Target of a decision or note. `id` is `null` in `proposal`, `project` and `canvas`; in the
 * others, the id of the image, of the marking (item) or of the change.
 */
export interface ReviewTarget {
  readonly level: ReviewLevel;
  readonly id: string | null;
}

export interface ProposalNote {
  readonly id: string;
  readonly target: ReviewTarget;
  readonly text: string;
  readonly at: string;
  /** Who wrote the current text (formatVersion 19); absent = unknown. */
  readonly by?: ProposalPerson;
}

/** Decision from before a revision: rejected or no decision (accepted stays frozen). */
export type RevisedPriorState = 'rejected' | null;

/**
 * A change withdrawn in a revision: as it was, the decision from before and the notes that moved
 * up.
 */
export interface RevisionDropped {
  readonly change: Change;
  readonly state: RevisedPriorState;
  /** Ids of the change's notes that moved to the proposal level. */
  readonly notes: readonly string[];
}

/** An agent revision (formatVersion 5), in `revisions`, from oldest to newest. */
export interface ProposalRevision {
  readonly at: string;
  /** `revision` of the `mapping.json` on which the revision was computed. */
  readonly baseRevision: number;
  /** The batch's operations, for reference only (base64 replaced by the marker). */
  readonly operations: readonly JsonValue[];
  /** Changes swapped: the `to` and the decision from before this revision. */
  readonly changed: {
    readonly [changeId: string]: {
      readonly to: JsonValue;
      readonly state: RevisedPriorState;
    };
  };
  /** Ids of the new changes. */
  readonly added: readonly string[];
  readonly dropped: readonly RevisionDropped[];
}

export interface Proposal {
  readonly format: typeof PROPOSAL_FORMAT;
  readonly formatVersion: (typeof PROPOSAL_FORMAT_VERSIONS)[number];
  readonly id: string;
  readonly title: string;
  readonly description: string | null;
  /** Where the data came from (free text, e.g. "Design file: Store v3 › Checkout"). */
  readonly origin: string | null;
  readonly author: string | null;
  readonly createdAt: string;
  /** `revision` of the `mapping.json` on which the changes were computed. */
  readonly baseRevision: number;
  /** Id of the proposal that this one supersedes. */
  readonly supersedes: string | null;
  readonly status: ProposalStatus;
  /** Write counter of the proposal file (same check as `mapping.json`). */
  readonly revision: number;
  /** The operations sent by the agent, for reference only. */
  readonly operations: readonly JsonValue[];
  readonly changes: readonly Change[];
  readonly decisions: ProposalDecisions;
  readonly notes: readonly ProposalNote[];
  readonly applied: ProposalApplied;
  /** History of the agent's revisions: required in formatVersion 5, absent before. */
  readonly revisions?: readonly ProposalRevision[];
  /** Marker of a merge proposal (formatVersion 16): what the merge kept as ours. Only the merge driver writes it. */
  readonly merge?: ProposalMerge;
  /**
   * Marker of a file raised from 14 or earlier (formatVersion 19): its created materialized markings take the
   * parent the geometry gives, as at 14 (`patchOptionsOf`). Only `withReviewerFormat` writes it.
   */
  readonly creationRule?: true;
}

/** `proposals/<id>`. */
export function proposalDir(proposalId: string): string {
  return `${PROPOSALS_DIR}/${proposalId}`;
}

/** `proposals/<id>/proposal.json`. */
export function proposalFilePath(proposalId: string): string {
  return `${proposalDir(proposalId)}/${PROPOSAL_FILE}`;
}

/**
 * Where the new or swapped image waits for acceptance: `proposals/<id>/` plus the final path
 * (`images/screen.webp` → `proposals/<id>/images/screen.webp`).
 */
export function proposalImagePath(proposalId: string, file: string): string {
  return `${proposalDir(proposalId)}/${file}`;
}

/**
 * Where the file of a created icon pack waits for acceptance: `proposals/<id>/` plus the final path
 * (`icons/brand.json` → `proposals/<id>/icons/brand.json`).
 */
export function proposalIconPackPath(proposalId: string, file: string): string {
  return `${proposalDir(proposalId)}/${file}`;
}

/**
 * Where the library package files wait for acceptance: `proposals/<id>/` plus the final
 * folder (`specs/material3` → `proposals/<id>/specs/material3`).
 */
export function proposalPackageDir(proposalId: string, dir: string): string {
  return `${proposalDir(proposalId)}/${dir}`;
}

// ---------------------------------------------------------------------------
// Validation (zod)

/** Proposal id: it becomes a folder name, so only `[A-Za-z0-9._-]`, not starting with a dot. */
export const PROPOSAL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const id = z.string().min(1, 'cannot be empty');
const proposalId = z
  .string()
  .regex(PROPOSAL_ID_RE, 'invalid id; use [A-Za-z0-9._-], not starting with a dot');
const isoDate = z.iso
  .datetime({ offset: true, error: 'invalid date; use ISO 8601 (UTC)' })
  .transform(normalizeIsoDate);
const hexColor = z.string().regex(HEX_COLOR_RE, 'invalid color; use #RRGGBB');
const optionalText = z.string().nullable();

const imageFileValue = z.object({
  file: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

const imageSizeValue = z.object({
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

const typeRef = z.object({ specId: id, typeId: id });

/** Value of the `type` field of an annotation: the type with the values and pairs that go along. */
const annotationTypeValue = z
  .object({
    type: typeRef.nullable(),
    values: z.record(z.string(), jsonValue).nullable(),
    entries: z.array(entrySchema),
  })
  .superRefine((v, ctx) => {
    if ((v.type === null) !== (v.values === null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['values'],
        message: 'type and values must be both null or both filled in',
      });
    }
    if (v.type !== null && v.entries.length > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['entries'],
        message: 'a typed annotation has no entries',
      });
    }
  });

const entryValue = z.object({ key: z.string(), value: z.string() }).nullable();

const specializationValue = z
  .object({
    id,
    version: z.number().int().min(1),
    file: z.string().min(1),
    spec: specSchema.nullable(),
  })
  .superRefine((v, ctx) => {
    if (v.spec && v.spec.id !== v.id) {
      ctx.addIssue({
        code: 'custom',
        path: ['spec', 'id'],
        message: `must be "${v.id}"`,
      });
    }
  });

/**
 * The arrow in a proposal: without `points` (the route belongs only to the person; a `points` that
 * comes is ignored).
 */
const arrowValue = arrowSchema.omit({ points: true });

/**
 * The annotation in a proposal. The `parentRole` is from v14, but the proposal stays at
 * `formatVersion` 4: whoever writes without it (an agent from before v14) counts as no role
 * (`null`).
 */
const annotationValueSchema = z.preprocess(
  (value) =>
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !('parentRole' in value)
      ? { ...value, parentRole: null }
      : value,
  annotationSchema,
);

// The drawing mode in a value (schema v24): axis → entry, each `[a-z0-9][a-z0-9-]*`. A string of a 6 to 11
// proposal is turned into `{ "mode": s }` before this schema runs (`withDrawingModeMaps`).
const drawingModeValue = drawingModeMapSchema;

const readingDirection = z.enum(READING_DIRECTIONS);
const containerClassName = z.string().regex(CONTAINER_CLASS_ID_RE);

/**
 * The `project` entity (formatVersion 6): what of the project is proposed, the drawing mode and,
 * in formatVersion 8, the reading direction (absent = no pinned direction).
 */
const projectValueSchema = z.object({
  drawingMode: drawingModeValue.nullable(),
  direction: readingDirection.nullable().optional(),
});

const entitySchemas: Record<ChangeEntity, z.ZodType> = {
  specialization: specializationValue,
  platformRepo: platformRepoSchema,
  docRepo: docRepoSchema,
  project: projectValueSchema,
  layer: layerSchema,
  page: pageSchema,
  image: containerSchema,
  marking: markingSchema,
  arrow: arrowValue,
  annotation: annotationValueSchema,
  // Creation and removal differ (`wholeEntitySchema`); this is the creation's.
  perspective: perspectiveWholeSchema('create'),
  style: styleWholeSchema('style'),
  iconPack: styleWholeSchema('iconPack'),
  tag: tagWholeSchema,
};

/** The schema of the whole value of a creation or removal. */
function wholeEntitySchema(entity: ChangeEntity, kind: ChangeKind): z.ZodType {
  return entity === 'perspective' ? perspectiveWholeSchema(kind) : entitySchemas[entity];
}

const imageFieldSchemas: Record<(typeof IMAGE_FIELDS)[number], z.ZodType> = {
  name: z.string().nullable(),
  file: imageFileValue,
  background: containerBackgroundSchema,
  size: imageSizeValue,
  placement: placementSchema,
  markingColor: hexColor.nullable(),
  locked: z.boolean(),
  source: sourceSchema.nullable(),
  drawingMode: drawingModeValue.nullable(),
  density: z.number().min(0.5).max(8).nullable(),
  direction: readingDirection.nullable(),
  classes: z.record(containerClassName, containerClassName).nullable(),
  variantGroup: z.string().min(1).nullable(),
  page: z.object({ pageId: id, position: placementSchema }),
};

/**
 * Rectangle of a marking change: integers, without the `≥ 0` limit (a canvas marking accepts
 * negative coordinates); the limit of each space belongs to the invariants.
 */
const looseRect = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

const markingFieldSchemas: Record<(typeof MARKING_FIELDS)[number], z.ZodType> = {
  name: z.string().nullable(),
  rect: looseRect,
  space: z.object({ containerId: id.nullable(), rect: looseRect }),
  containerId: id,
  floating: z.boolean(),
  locked: z.boolean(),
  source: sourceSchema.nullable(),
  position: z.number().int().min(0),
  anchor: anchorSchema.nullable(),
  page: z.object({ pageId: id, position: looseRect }),
  decorative: z.boolean(),
  // The child's own layout (formatVersion 23): `null` clears the key.
  align: z.enum(CHILD_ALIGN_VALUES).nullable(),
  justify: z.enum(CHILD_ALIGN_VALUES).nullable(),
  weight: z.number().finite().positive().nullable(),
  // `weightFill` (formatVersion 24): `null` clears the key.
  weightFill: z.boolean().nullable(),
  span: z.number().int().min(1).nullable(),
  // The stored structure (formatVersion 15): the parent (`null` = loose) and, in a slot, which one.
  parent: z.object({ parentId: id.nullable(), slot: id.optional() }).strict(),
};

const pageFieldSchemas: Record<(typeof PAGE_FIELDS)[number], z.ZodType> = {
  name: z.string().trim().min(1),
  position: z.number().int().min(0),
};

const annotationFieldSchemas: Record<(typeof ANNOTATION_FIELDS)[number], z.ZodType> = {
  name: z.string().nullable(),
  parentAnnotationId: id.nullable(),
  parentRole: z.string().min(1).nullable(),
  markingId: id,
  layerId: id,
  type: annotationTypeValue,
  style: annotationStyleSchema,
};

const layerFieldSchemas: Record<(typeof LAYER_FIELDS)[number], z.ZodType> = {
  name: z.string().trim().min(1),
  color: hexColor,
  icon: layerIconSchema.nullable(),
  spec: z.object({ specId: id, layerId: id }).nullable(),
  position: z.number().int().min(0),
};

function has<K extends string>(record: Record<K, unknown>, key: string): key is K {
  return Object.hasOwn(record, key);
}

/** Schema of the value of `field` on the `entity`; `null` if the field does not exist. */
function fieldSchema(entity: ChangeEntity, field: string): z.ZodType | null {
  switch (entity) {
    case 'image':
      return has(imageFieldSchemas, field) ? imageFieldSchemas[field] : null;
    case 'marking':
      return has(markingFieldSchemas, field) ? markingFieldSchemas[field] : null;
    case 'layer':
      return has(layerFieldSchemas, field) ? layerFieldSchemas[field] : null;
    case 'page':
      return has(pageFieldSchemas, field) ? pageFieldSchemas[field] : null;
    case 'annotation':
      if (field.startsWith(VALUES_FIELD_PREFIX)) {
        return field.length > VALUES_FIELD_PREFIX.length ? jsonValue : null;
      }
      if (field.startsWith(ENTRIES_FIELD_PREFIX)) {
        return field.length > ENTRIES_FIELD_PREFIX.length ? entryValue : null;
      }
      if (field.startsWith(COLUMNS_FIELD_PREFIX)) {
        return field.length > COLUMNS_FIELD_PREFIX.length ? columnsFieldSchema : null;
      }
      return has(annotationFieldSchemas, field) ? annotationFieldSchemas[field] : null;
    case 'perspective':
      return perspectiveFieldSchema(field);
    case 'style':
    case 'iconPack':
      return styleFieldSchema(entity, field);
    case 'tag':
      return tagFieldSchema(field);
    default:
      return null;
  }
}

/** Validates `value` with `schema` and copies the errors to `path`. */
function checkValue(
  schema: z.ZodType,
  value: unknown,
  ctx: z.RefinementCtx,
  path: (string | number)[],
): void {
  const result = schema.safeParse(value);
  if (result.success) return;
  for (const issue of result.error.issues) {
    ctx.addIssue({
      code: 'custom',
      path: [...path, ...issue.path.map((p) => (typeof p === 'symbol' ? String(p) : p))],
      message: issue.message,
    });
  }
}

function idOf(value: unknown): unknown {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>).id
    : undefined;
}

const changeSchema = z
  .object({
    id,
    kind: z.enum(['create', 'update', 'remove'], {
      error: 'must be "create", "update" or "remove"',
    }),
    entity: z.enum(CHANGE_ENTITIES as [ChangeEntity, ...ChangeEntity[]], {
      error: `must be ${CHANGE_ENTITIES.map((e) => `"${e}"`).join(', ')}`,
    }),
    entityId: id,
    imageId: id.nullable(),
    markingId: id.nullable(),
    field: z.string().nullable(),
    from: jsonValue,
    to: jsonValue,
    insertBefore: id.nullable().optional(),
  })
  .superRefine((c, ctx) => {
    const add = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    if (c.entity === 'platformRepo' && !PLATFORM_ID_RE.test(c.entityId)) {
      add(['entityId'], 'invalid platform id; use [a-z0-9-]+');
    }
    if (c.entity === 'project' && (c.entityId !== 'project' || c.kind !== 'update')) {
      add(
        ['entityId'],
        'the project entity can only be updated, with entityId "project"',
      );
    }
    if (c.entity === 'docRepo' && !PLATFORM_ID_RE.test(c.entityId)) {
      add(['entityId'], 'invalid repository id; use [a-z0-9-]+');
    }
    const projectLevel =
      c.entity === 'specialization' ||
      c.entity === 'platformRepo' ||
      c.entity === 'docRepo' ||
      c.entity === 'project' ||
      c.entity === 'layer' ||
      c.entity === 'page';
    if (projectLevel && (c.imageId !== null || c.markingId !== null)) {
      add(['imageId'], 'project changes have neither imageId nor markingId');
    }
    if (c.entity === 'perspective') checkPerspectiveHeader(c, add);
    checkStylesHeader(c, add);
    checkTagsHeader(c, add);
    // A marking (and annotation) without a container belongs to a canvas marking; only the image
    // requires the id.
    if (c.entity === 'image' && c.imageId === null) add(['imageId'], 'required');
    if (
      (c.entity === 'marking' || c.entity === 'arrow' || c.entity === 'annotation') &&
      c.markingId === null
    ) {
      add(['markingId'], 'required');
    }
    if (
      (c.entity === 'marking' || c.entity === 'arrow') &&
      c.markingId !== null &&
      c.markingId !== c.entityId
    ) {
      add(['markingId'], `must be "${c.entityId}"`);
    }
    if (c.entity === 'image' && c.imageId !== null && c.imageId !== c.entityId) {
      add(['imageId'], `must be "${c.entityId}"`);
    }

    const wholeEntity =
      c.entity === 'specialization' ||
      c.entity === 'platformRepo' ||
      c.entity === 'docRepo' ||
      c.entity === 'project';
    if (c.kind === 'update' && !wholeEntity) {
      if (c.field === null) {
        add(['field'], 'required in an update');
        return;
      }
      const schema = fieldSchema(c.entity, c.field);
      if (!schema) {
        add(['field'], `"${c.field}" is not a field of ${c.entity}`);
        return;
      }
      // A layer or marking created in this proposal and repositioned: `from` is `null`.
      const fromSchema = c.field === 'position' ? schema.nullable() : schema;
      checkValue(fromSchema, c.from, ctx, ['from']);
      checkValue(schema, c.to, ctx, ['to']);
      return;
    }
    if (c.field !== null) {
      add(['field'], 'must be null in creation, removal, specialization and repository');
    }
    const schema = wholeEntitySchema(c.entity, c.kind);
    if (c.kind !== 'create') checkValue(schema, c.from, ctx, ['from']);
    else if (c.from !== null) add(['from'], 'must be null in creation');
    if (c.kind !== 'remove') checkValue(schema, c.to, ctx, ['to']);
    else if (c.to !== null) add(['to'], 'must be null in removal');

    if (c.entity === 'platformRepo' || c.entity === 'docRepo' || c.entity === 'project')
      return;
    // Creation and removal carry the whole entity: its id is the `entityId`.
    for (const side of ['from', 'to'] as const) {
      const value = c[side];
      if (value === null) continue;
      const valueId = idOf(value);
      if (valueId !== undefined && valueId !== c.entityId) {
        add([side, 'id'], `must be "${c.entityId}"`);
      }
    }
  });

const targetSchema = z
  .object({
    level: z.enum(['proposal', 'project', 'canvas', 'image', 'item', 'change'], {
      error: 'must be "proposal", "project", "canvas", "image", "item" or "change"',
    }),
    id: id.nullable(),
  })
  .superRefine((t, ctx) => {
    const global =
      t.level === 'proposal' || t.level === 'project' || t.level === 'canvas';
    if (global && t.id !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['id'],
        message: `must be null in ${t.level}`,
      });
    }
    if (!global && t.id === null) {
      ctx.addIssue({ code: 'custom', path: ['id'], message: 'required' });
    }
  });

const revisionSchema = z.object({
  at: isoDate,
  baseRevision: z.number().int().min(0),
  operations: z.array(jsonValue),
  changed: z.record(
    z.string(),
    z.object({
      to: jsonValue,
      state: z.literal('rejected', { error: 'must be "rejected" or null' }).nullable(),
    }),
  ),
  added: z.array(id),
  dropped: z.array(
    z.object({
      change: changeSchema,
      state: z.literal('rejected', { error: 'must be "rejected" or null' }).nullable(),
      notes: z.array(id),
    }),
  ),
});

interface RevisionsToCheck {
  readonly formatVersion: number;
  readonly revisions?: readonly {
    readonly added: readonly string[];
    readonly dropped: readonly { readonly change: { readonly id: string } }[];
  }[];
}

type AddIssue = (path: (string | number)[], message: string) => void;

/**
 * Pages exist from formatVersion 10: an earlier file with the `page` entity, the `page` field or a
 * `pageId` in a created or removed value is refused (a reader of an earlier version would not
 * know them, and the `pageId` of a created value would be lost without a trace).
 */
function checkPagesVersion(
  p: { readonly formatVersion: number; readonly changes: readonly Change[] },
  add: AddIssue,
): void {
  if (p.formatVersion >= PROPOSAL_PAGES_FORMAT_VERSION) return;
  p.changes.forEach((c, i) => {
    if (changeUsesPages(c)) {
      add(['changes', i, 'entity'], 'pages only exist in formatVersion 10 or later');
    }
  });
}

/**
 * A background token exists from formatVersion 12: an earlier file with one (in the `background` field or in
 * a created or removed container) is refused, as a reader of an earlier version would read it as an invalid color.
 */
function checkBackgroundTokenVersion(
  p: { readonly formatVersion: number; readonly changes: readonly Change[] },
  add: AddIssue,
): void {
  if (p.formatVersion >= PROPOSAL_DRAWING_MODE_MAP_FORMAT_VERSION) return;
  p.changes.forEach((c, i) => {
    if (usesBackgroundToken([c])) {
      add(
        ['changes', i, 'to'],
        'a background token only exists in formatVersion 12 or later',
      );
    }
  });
}

/**
 * The decorative flag exists from formatVersion 13: an earlier file with the `decorative` field or a
 * `decorative: true` in a created or removed marking is refused (a reader of an earlier version would drop
 * the flag of a created marking without a trace).
 */
function checkDecorativeVersion(
  p: { readonly formatVersion: number; readonly changes: readonly Change[] },
  add: AddIssue,
): void {
  if (p.formatVersion >= PROPOSAL_DECORATIVE_FORMAT_VERSION) return;
  p.changes.forEach((c, i) => {
    if (usesDecorative([c])) {
      add(
        ['changes', i, 'entity'],
        'the decorative flag only exists in formatVersion 13 or later',
      );
    }
  });
}

/**
 * The variant group exists from formatVersion 14: an earlier file with the `variantGroup` field or a
 * `variantGroup` in a created or removed container is refused (a reader of an earlier version would drop the
 * group of a created container without a trace).
 */
function checkVariantGroupVersion(
  p: { readonly formatVersion: number; readonly changes: readonly Change[] },
  add: AddIssue,
): void {
  if (p.formatVersion >= PROPOSAL_VARIANT_GROUP_FORMAT_VERSION) return;
  p.changes.forEach((c, i) => {
    if (usesVariantGroup([c])) {
      add(
        ['changes', i, 'entity'],
        'the variant group only exists in formatVersion 14 or later',
      );
    }
  });
}

/**
 * The stored structure exists from formatVersion 15: an earlier file with the `parent` field or a `slot` in a
 * created or removed marking is refused (a reader of an earlier version would drop the slot of a created
 * marking without a trace and recompute its parent).
 */
function checkStructureVersion(
  p: { readonly formatVersion: number; readonly changes: readonly Change[] },
  add: AddIssue,
): void {
  if (p.formatVersion >= PROPOSAL_STRUCTURE_FORMAT_VERSION) return;
  p.changes.forEach((c, i) => {
    if (usesStructure([c])) {
      add(
        ['changes', i, 'entity'],
        'the stored structure only exists in formatVersion 15 or later',
      );
    }
  });
}

/**
 * Rules of the revision history (formatVersion 5): `revisions` is required in 5 and does not
 * exist before; a withdrawn change is no longer in `changes`; a new change enters the history
 * only once. Ids cited in `changed`, `added` and `notes` that no longer exist are history.
 */
function checkRevisions(
  p: RevisionsToCheck,
  changeIds: ReadonlySet<string>,
  add: AddIssue,
): void {
  if (p.revisions === undefined) {
    if (p.formatVersion === 5) add(['revisions'], 'required in formatVersion 5');
    return;
  }
  if (p.formatVersion < 5) {
    add(['revisions'], 'only in formatVersion 5 or later');
    return;
  }
  const added = new Set<string>();
  p.revisions.forEach((revision, i) => {
    revision.added.forEach((changeId, k) => {
      if (added.has(changeId))
        add(['revisions', i, 'added', k], `duplicate id "${changeId}"`);
      added.add(changeId);
    });
    revision.dropped.forEach((d, j) => {
      if (changeIds.has(d.change.id)) {
        add(
          ['revisions', i, 'dropped', j, 'change', 'id'],
          `id "${d.change.id}" is still in changes`,
        );
      }
    });
  });
}

/**
 * The merge marker exists from formatVersion 16: an earlier file with `merge` is refused (a reader of an
 * earlier version would rewrite the file without the marker).
 */
function checkMergeVersion(
  p: { readonly formatVersion: number; readonly merge?: unknown },
  add: AddIssue,
): void {
  if (p.merge === undefined || p.formatVersion >= PROPOSAL_MERGE_FORMAT_VERSION) return;
  add(
    ['merge'],
    `the merge marker only exists in formatVersion ${PROPOSAL_MERGE_FORMAT_VERSION} or later`,
  );
}

/**
 * The edited value (formatVersion 21): only on an accepted decision of a merge proposal's editable field, never
 * on a file below 21 (an earlier reader would rewrite the decisions without it).
 */
function checkMergeEditValues(
  p: {
    readonly formatVersion: number;
    readonly decisions: ProposalDecisions;
    readonly changes: readonly Change[];
    readonly merge?: unknown;
  },
  add: AddIssue,
): void {
  const byId = new Map(p.changes.map((c) => [c.id, c]));
  for (const [id, d] of Object.entries(p.decisions)) {
    if (d.value === undefined) continue;
    const path = ['decisions', id, 'value'];
    const change = byId.get(id);
    if (p.formatVersion < PROPOSAL_MERGE_EDIT_FORMAT_VERSION) {
      add(
        path,
        `the edited value only exists in formatVersion ${PROPOSAL_MERGE_EDIT_FORMAT_VERSION} or later`,
      );
    } else if (p.merge === undefined) {
      add(path, 'the edited value only exists in a merge proposal');
    } else if (d.state !== 'accepted') {
      add(path, 'the edited value only exists on an accepted decision');
    } else if (change !== undefined && !isMergeEditable(change)) {
      add(path, 'the edited value only applies to a name, values or entries update');
    }
  }
}

/**
 * The `perspective` entity exists from formatVersion 17: an earlier file with it is refused (an earlier reader
 * would refuse the entity too, but as an entity error instead of a version one).
 */
function checkPerspectivesVersion(
  p: { readonly formatVersion: number; readonly changes: readonly Change[] },
  add: AddIssue,
): void {
  if (p.formatVersion >= PROPOSAL_PERSPECTIVES_FORMAT_VERSION) return;
  p.changes.forEach((c, i) => {
    if (c.entity === 'perspective') {
      add(
        ['changes', i, 'entity'],
        `perspectives only exist in formatVersion ${PROPOSAL_PERSPECTIVES_FORMAT_VERSION} or later`,
      );
    }
  });
}

/**
 * Styles exist from formatVersion 18: an earlier file with the `style` or `iconPack` entity, an annotation's
 * `style` field or a `style` in a created or removed annotation is refused (a reader of an earlier version would
 * refuse the entities, and drop the `style` of a created annotation without a trace).
 */
function checkStylesVersion(
  p: { readonly formatVersion: number; readonly changes: readonly Change[] },
  add: AddIssue,
): void {
  if (p.formatVersion >= PROPOSAL_STYLES_FORMAT_VERSION) return;
  p.changes.forEach((c, i) => {
    if (usesStyles([c])) {
      add(
        ['changes', i, 'entity'],
        `styles only exist in formatVersion ${PROPOSAL_STYLES_FORMAT_VERSION} or later`,
      );
    }
  });
}

/**
 * Custom columns exist from formatVersion 20: an earlier file with a `columns.<key>` field or a `columns` in the
 * whole value of an annotation or a style is refused (a reader of an earlier version would drop the `columns` of a
 * created annotation without a trace).
 */
function checkColumnsVersion(
  p: { readonly formatVersion: number; readonly changes: readonly Change[] },
  add: AddIssue,
): void {
  if (p.formatVersion >= PROPOSAL_COLUMNS_TAGS_FORMAT_VERSION) return;
  p.changes.forEach((c, i) => {
    if (usesColumns([c])) {
      add(
        ['changes', i, 'entity'],
        `columns only exist in formatVersion ${PROPOSAL_COLUMNS_TAGS_FORMAT_VERSION} or later`,
      );
    }
  });
}

/** Layer icons exist from formatVersion 22: an earlier file with a layer `icon` change or value is refused. */
function checkLayerIconsVersion(
  p: { readonly formatVersion: number; readonly changes: readonly Change[] },
  add: AddIssue,
): void {
  if (p.formatVersion >= PROPOSAL_LAYER_ICONS_FORMAT_VERSION) return;
  p.changes.forEach((c, i) => {
    if (usesLayerIcons([c])) {
      add(
        ['changes', i, 'entity'],
        `layer icons only exist in formatVersion ${PROPOSAL_LAYER_ICONS_FORMAT_VERSION} or later`,
      );
    }
  });
}

/** Tags exist from formatVersion 20: an earlier file with the `tag` entity is refused. */
function checkTagsVersion(
  p: { readonly formatVersion: number; readonly changes: readonly Change[] },
  add: AddIssue,
): void {
  if (p.formatVersion >= PROPOSAL_COLUMNS_TAGS_FORMAT_VERSION) return;
  p.changes.forEach((c, i) => {
    if (usesTags([c])) {
      add(
        ['changes', i, 'entity'],
        `tags only exist in formatVersion ${PROPOSAL_COLUMNS_TAGS_FORMAT_VERSION} or later`,
      );
    }
  });
}

/** `{ name, email }` of a `by`: the same rule as a conversation's `resolved.by` (`threadResolverSchema`). */
const proposalPersonSchema = z.object({
  name: z.string().trim().min(1, 'cannot be empty'),
  email: z.string().trim().min(1, 'cannot be empty'),
});

/**
 * Who reviewed exists from formatVersion 19: an earlier file with a `by` (on a decision, an apply or a note) or
 * with `creationRule` is refused (a reader of an earlier version would rewrite the file without them).
 */
function checkReviewersVersion(
  p: {
    readonly formatVersion: number;
    readonly decisions: ProposalDecisions;
    readonly applied: ProposalApplied;
    readonly notes: readonly ProposalNote[];
    readonly changes: readonly Change[];
    readonly creationRule?: true;
  },
  add: AddIssue,
): void {
  if (p.creationRule !== undefined && usesStructure(p.changes)) {
    add(
      ['creationRule'],
      'the creation rule marker cannot be on a proposal that stores structure',
    );
  }
  if (p.formatVersion >= PROPOSAL_REVIEWERS_FORMAT_VERSION) return;
  const later = `only exists in formatVersion ${PROPOSAL_REVIEWERS_FORMAT_VERSION} or later`;
  for (const [id, d] of Object.entries(p.decisions)) {
    if (d.by !== undefined) add(['decisions', id, 'by'], `who decided ${later}`);
  }
  for (const [id, a] of Object.entries(p.applied)) {
    if (a.by !== undefined) add(['applied', id, 'by'], `who decided ${later}`);
  }
  p.notes.forEach((n, i) => {
    if (n.by !== undefined) add(['notes', i, 'by'], `who wrote ${later}`);
  });
  if (p.creationRule !== undefined) {
    add(['creationRule'], `the creation rule marker ${later}`);
  }
}

export const proposalSchema = z
  .object({
    format: z.literal(PROPOSAL_FORMAT, { error: `must be "${PROPOSAL_FORMAT}"` }),
    formatVersion: z.union(
      [
        z.literal(1),
        z.literal(2),
        z.literal(3),
        z.literal(4),
        z.literal(5),
        z.literal(6),
        z.literal(7),
        z.literal(8),
        z.literal(9),
        z.literal(10),
        z.literal(11),
        z.literal(12),
        z.literal(13),
        z.literal(14),
        z.literal(15),
        z.literal(16),
        z.literal(17),
        z.literal(18),
        z.literal(19),
        z.literal(20),
        z.literal(21),
        z.literal(22),
        z.literal(23),
        z.literal(24),
        z.literal(25),
      ],
      {
        error:
          'must be 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24 or 25',
      },
    ),
    id: proposalId,
    title: z.string().trim().min(1, 'cannot be empty'),
    description: optionalText,
    origin: optionalText,
    author: optionalText,
    createdAt: isoDate,
    baseRevision: z.number().int().min(0),
    supersedes: proposalId.nullable(),
    status: z.enum(['open', 'applied', 'superseded', 'withdrawn', 'rejected'], {
      error: 'must be "open", "applied", "superseded", "withdrawn" or "rejected"',
    }),
    revision: z.number().int().min(0),
    operations: z.array(jsonValue),
    changes: z.array(changeSchema),
    decisions: z.record(
      z.string(),
      z.object({
        state: z.enum(['accepted', 'rejected'], {
          error: 'must be "accepted" or "rejected"',
        }),
        at: isoDate,
        by: proposalPersonSchema.optional(),
        value: jsonValue.optional(),
      }),
    ),
    notes: z.array(
      z.object({
        id,
        target: targetSchema,
        text: z.string(),
        at: isoDate,
        by: proposalPersonSchema.optional(),
      }),
    ),
    applied: z.record(
      z.string(),
      z.object({ at: isoDate, by: proposalPersonSchema.optional() }),
    ),
    revisions: z.array(revisionSchema).optional(),
    merge: z
      .object({
        kept: z.array(
          z.object({
            entity: z.enum(MERGE_KEPT_ENTITIES, {
              error: 'must be a change entity, "perspective", "arrival" or "projectInfo"',
            }),
            id,
            field: z.string().nullable(),
          }),
        ),
      })
      .optional(),
    creationRule: z.literal(true).optional(),
  })
  .superRefine((p, ctx) => {
    const add = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    const changeIds = new Set<string>();
    p.changes.forEach((c, i) => {
      if (changeIds.has(c.id)) add(['changes', i, 'id'], `duplicate id "${c.id}"`);
      changeIds.add(c.id);
      if (
        c.insertBefore !== undefined &&
        (c.kind !== 'create' || c.entity !== 'marking')
      ) {
        add(['changes', i, 'insertBefore'], 'only in marking creation');
      }
    });
    if (p.supersedes !== null && p.supersedes === p.id) {
      add(['supersedes'], 'a proposal cannot supersede itself');
    }
    for (const changeId of Object.keys(p.decisions)) {
      if (!changeIds.has(changeId)) add(['decisions', changeId], 'nonexistent change');
    }
    for (const changeId of Object.keys(p.applied)) {
      if (!changeIds.has(changeId)) add(['applied', changeId], 'nonexistent change');
      else if (p.decisions[changeId]?.state !== 'accepted') {
        add(['applied', changeId], 'only an accepted change can be applied');
      }
    }
    checkRevisions(p, changeIds, add);
    checkPagesVersion(p, add);
    checkBackgroundTokenVersion(p, add);
    checkDecorativeVersion(p, add);
    checkVariantGroupVersion(p, add);
    checkStructureVersion(p, add);
    checkMergeVersion(p, add);
    checkPerspectivesVersion(p, add);
    checkStylesVersion(p, add);
    checkReviewersVersion(p, add);
    checkMergeEditValues(p, add);
    checkColumnsVersion(p, add);
    checkTagsVersion(p, add);
    checkLayerIconsVersion(p, add);
    checkChildLayoutVersion(p, add);
    checkWeightFillVersion(p, add);
    checkMirrorsVersion(p, add);
    const noteIds = new Set<string>();
    p.notes.forEach((n, i) => {
      if (noteIds.has(n.id)) add(['notes', i, 'id'], `duplicate id "${n.id}"`);
      noteIds.add(n.id);
      if (n.target.level === 'change' && n.target.id !== null) {
        if (!changeIds.has(n.target.id)) {
          add(['notes', i, 'target', 'id'], 'nonexistent change');
        }
      }
    });
  });

export type ProposalParseResult =
  | {
      readonly ok: true;
      readonly proposal: Proposal;
      /** Warnings from reading (e.g. a field that left the format and was ignored). */
      readonly warnings: readonly string[];
    }
  | { readonly ok: false; readonly issues: SpecIssue[]; readonly errors: string[] };

/**
 * Proposal written before schema 11: the `platformRepo` value had `urlTemplate` besides
 * `localPath`. The `urlTemplate` is ignored (the files' address belongs to the specialization):
 * each side keeps only `localPath`. A change that only altered the `urlTemplate` becomes an
 * update with `from` equal to `to`, with no effect on the project.
 */
function withoutLegacyUrlTemplate(proposal: Proposal): Proposal {
  const strip = (value: JsonValue): JsonValue =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
      ? { localPath: (value as { readonly localPath?: JsonValue }).localPath ?? null }
      : value;
  if (!proposal.changes.some((c) => c.entity === 'platformRepo')) return proposal;
  return {
    ...proposal,
    changes: proposal.changes.map((c) =>
      c.entity === 'platformRepo' ? { ...c, from: strip(c.from), to: strip(c.to) } : c,
    ),
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Proposal written before schema 12: the marking pointed to the image by `imageId`, and now it
 * points to the container by `containerId`. On reading, marking creation and removal (whole
 * value) and the `imageId` field change move to the new name. The change header (`imageId`,
 * which says in which container it appears in the review) does not change.
 */
function withContainerIdOnMarkings(data: unknown): unknown {
  if (!isPlainRecord(data) || !Array.isArray(data.changes)) return data;
  const rename = (value: unknown): unknown => {
    if (!isPlainRecord(value) || !Object.hasOwn(value, 'imageId')) return value;
    if (Object.hasOwn(value, 'containerId')) return value;
    const { imageId, ...rest } = value;
    return { ...rest, containerId: imageId };
  };
  return {
    ...data,
    changes: data.changes.map((c: unknown) => {
      if (!isPlainRecord(c) || c.entity !== 'marking') return c;
      return {
        ...c,
        field: c.field === 'imageId' ? 'containerId' : c.field,
        from: c.field === null ? rename(c.from) : c.from,
        to: c.field === null ? rename(c.to) : c.to,
      };
    }),
  };
}

/**
 * Drops from `data` the changes whose id is in `dropped` and their decisions and applications; a
 * note attached to a dropped change moves to the proposal.
 */
function pruneChanges(
  data: Record<string, unknown>,
  changes: readonly unknown[],
  dropped: ReadonlySet<string>,
): unknown {
  const without = (record: unknown): unknown =>
    isPlainRecord(record)
      ? Object.fromEntries(Object.entries(record).filter(([key]) => !dropped.has(key)))
      : record;
  const notes = Array.isArray(data.notes)
    ? (data.notes as unknown[]).map((n) => {
        if (!isPlainRecord(n) || !isPlainRecord(n.target)) return n;
        const { level, id: targetId } = n.target;
        return level === 'change' && typeof targetId === 'string' && dropped.has(targetId)
          ? { ...n, target: { level: 'proposal', id: null } }
          : n;
      })
    : data.notes;
  return {
    ...data,
    changes,
    decisions: without(data.decisions),
    applied: without(data.applied),
    notes,
  };
}

/**
 * Proposal written before schema 13: the annotation had `inherit` (inheritance to the
 * descendant markings left the format). On reading, the `inherit` field change is dropped (with
 * its decision and application; a note attached to it moves to the proposal) and the field
 * disappears from the whole annotations of creation and removal. `ignored` counts what was
 * ignored, for the warning.
 */
function withoutInherit(data: unknown): { data: unknown; ignored: number } {
  if (!isPlainRecord(data) || !Array.isArray(data.changes)) return { data, ignored: 0 };
  let ignored = 0;
  const dropped = new Set<string>();
  const strip = (value: unknown): unknown => {
    if (!isPlainRecord(value) || !Object.hasOwn(value, 'inherit')) return value;
    const { inherit, ...rest } = value;
    void inherit;
    ignored += 1;
    return rest;
  };
  const changes: unknown[] = [];
  for (const c of data.changes as unknown[]) {
    if (!isPlainRecord(c) || c.entity !== 'annotation') {
      changes.push(c);
    } else if (c.field === 'inherit') {
      ignored += 1;
      if (typeof c.id === 'string') dropped.add(c.id);
    } else if (c.field === null) {
      changes.push({ ...c, from: strip(c.from), to: strip(c.to) });
    } else {
      changes.push(c);
    }
  }
  if (ignored === 0) return { data, ignored };
  return { data: pruneChanges(data, changes, dropped), ignored };
}

/**
 * Proposal written before containment by geometry (schema 13): the marking had `parentId` as a
 * compared field, and now the parent is always derived (the settle recomputes it on apply). On
 * reading, the `parentId` field change is dropped, like the `inherit` one. It also completes what
 * schema 13 requires on whole entities: `floating: false` on the marking and `parentId: null`
 * on the container. `ignored` counts the `parentId` changes.
 */
function withDerivedParent(data: unknown): { data: unknown; ignored: number } {
  if (!isPlainRecord(data) || !Array.isArray(data.changes)) return { data, ignored: 0 };
  let ignored = 0;
  const dropped = new Set<string>();
  const complete = (entity: unknown, value: unknown): unknown => {
    if (!isPlainRecord(value)) return value;
    if (entity === 'marking' && !Object.hasOwn(value, 'floating')) {
      return { ...value, floating: false };
    }
    if (entity === 'image' && !Object.hasOwn(value, 'parentId')) {
      return { ...value, parentId: null };
    }
    return value;
  };
  const changes: unknown[] = [];
  for (const c of data.changes as unknown[]) {
    if (!isPlainRecord(c)) {
      changes.push(c);
    } else if (c.entity === 'marking' && c.field === 'parentId') {
      ignored += 1;
      if (typeof c.id === 'string') dropped.add(c.id);
    } else if (c.field === null && (c.entity === 'marking' || c.entity === 'image')) {
      changes.push({
        ...c,
        from: complete(c.entity, c.from),
        to: complete(c.entity, c.to),
      });
    } else {
      changes.push(c);
    }
  }
  return {
    data: ignored === 0 ? { ...data, changes } : pruneChanges(data, changes, dropped),
    ignored,
  };
}

/**
 * Field change of an arrow that already exists (style, name, endpoints, lock): the proposal only
 * creates and removes arrows (ME4, decision 14), so these changes are ignored on reading, with
 * their decision and application (a note attached to one moves to the proposal). `ignored`
 * counts what was ignored, for the warning.
 */
function withoutArrowUpdates(data: unknown): { data: unknown; ignored: number } {
  if (!isPlainRecord(data) || !Array.isArray(data.changes)) return { data, ignored: 0 };
  const dropped = new Set<string>();
  const changes: unknown[] = [];
  for (const c of data.changes as unknown[]) {
    if (isPlainRecord(c) && c.entity === 'arrow' && c.kind === 'update') {
      if (typeof c.id === 'string') dropped.add(c.id);
    } else {
      changes.push(c);
    }
  }
  if (dropped.size === 0) return { data, ignored: 0 };
  return { data: pruneChanges(data, changes, dropped), ignored: dropped.size };
}

/**
 * Before formatVersion 4 the change has no `insertBefore`: if the field appears in a 1 to 3
 * proposal, it is ignored (those versions are read and applied as they always were).
 */
function withoutInsertBefore(data: unknown): unknown {
  if (!isPlainRecord(data) || !Array.isArray(data.changes)) return data;
  if (typeof data.formatVersion !== 'number' || data.formatVersion >= 4) return data;
  return {
    ...data,
    changes: data.changes.map((c: unknown) => {
      if (!isPlainRecord(c) || !Object.hasOwn(c, 'insertBefore')) return c;
      const { insertBefore, ...rest } = c;
      void insertBefore;
      return rest;
    }),
  };
}

/** A 6 to 11 drawing mode string (`dark`) as the map the schema stores (`{ "mode": "dark" }`); anything else as it is. */
function legacyModeValue(value: unknown): unknown {
  return typeof value === 'string' ? { mode: value } : value;
}

/** A change of a 6 to 11 proposal with its drawing mode strings read as `{ "mode": s }` (schema v24). */
function withModeMaps(c: unknown): unknown {
  if (!isPlainRecord(c)) return c;
  if (c.entity === 'image' && c.field === 'drawingMode') {
    return { ...c, from: legacyModeValue(c.from), to: legacyModeValue(c.to) };
  }
  if (c.field !== null || (c.entity !== 'project' && c.entity !== 'image')) return c;
  const inside = (value: unknown): unknown =>
    isPlainRecord(value) && typeof value.drawingMode === 'string'
      ? { ...value, drawingMode: legacyModeValue(value.drawingMode) }
      : value;
  return { ...c, from: inside(c.from), to: inside(c.to) };
}

/**
 * A proposal of formatVersion 6 to 11 wrote the drawing mode as a string; it reads as `{ "mode": s }` (the
 * axis of a specialization with `modes`), in the changes and in the changes the revisions dropped.
 */
function withDrawingModeMaps(data: unknown): unknown {
  if (!isPlainRecord(data) || !Array.isArray(data.changes)) return data;
  const version = data.formatVersion;
  if (typeof version !== 'number' || version < 6 || version > 11) return data;
  const revisions = Array.isArray(data.revisions)
    ? data.revisions.map((r: unknown) =>
        isPlainRecord(r) && Array.isArray(r.dropped)
          ? {
              ...r,
              dropped: r.dropped.map((d: unknown) =>
                isPlainRecord(d) ? { ...d, change: withModeMaps(d.change) } : d,
              ),
            }
          : r,
      )
    : data.revisions;
  return {
    ...data,
    changes: data.changes.map(withModeMaps),
    ...(revisions === undefined ? {} : { revisions }),
  };
}

/** Validates an already parsed JSON; errors in the format `path: message`. */
export function parseProposal(data: unknown): ProposalParseResult {
  const noInherit = withoutInherit(
    withContainerIdOnMarkings(withoutInsertBefore(withDrawingModeMaps(data))),
  );
  const noParent = withDerivedParent(noInherit.data);
  const noArrowUpdate = withoutArrowUpdates(noParent.data);
  const result = proposalSchema.safeParse(noArrowUpdate.data);
  if (result.success) {
    const warnings: string[] = [];
    if (noInherit.ignored > 0) {
      warnings.push(
        `"inherit" left the format (schema 13): ${noInherit.ignored} occurrence(s) in the proposal ignored; the annotation applies only to its own marking`,
      );
    }
    if (noParent.ignored > 0) {
      warnings.push(
        `"parentId" of the marking is derived from the geometry (schema 13): ${noParent.ignored} parent change(s) in the proposal ignored; the parent is recomputed on apply`,
      );
    }
    if (noArrowUpdate.ignored > 0) {
      warnings.push(
        `An arrow only has creation and removal in the proposal (ME4): ${noArrowUpdate.ignored} arrow field change(s) ignored; the style, name, endpoints and route belong to the person`,
      );
    }
    return {
      ok: true,
      proposal: withoutLegacyUrlTemplate(result.data as Proposal),
      warnings,
    };
  }
  const issues = result.error.issues.map((i) => ({
    path: formatSpecPath(i.path),
    message: i.message,
  }));
  return {
    ok: false,
    issues,
    errors: issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)),
  };
}

/** Reads the text of a `proposal.json`. */
export function parseProposalText(text: string): ProposalParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    const message = `invalid JSON: ${e instanceof Error ? e.message : String(e)}`;
    return { ok: false, issues: [{ path: '', message }], errors: [message] };
  }
  return parseProposal(data);
}

function serializeChange(c: Change) {
  return {
    id: c.id,
    kind: c.kind,
    entity: c.entity,
    entityId: c.entityId,
    imageId: c.imageId,
    markingId: c.markingId,
    field: c.field,
    from: c.from,
    to: c.to,
    ...(c.insertBefore === undefined ? {} : { insertBefore: c.insertBefore }),
  };
}

/** The `by` key of a decision, an apply or a note, in a fixed order; nothing when it is absent. */
function serializeBy(by: ProposalPerson | undefined) {
  return by === undefined ? {} : { by: { name: by.name, email: by.email } };
}

function serializeRevision(r: ProposalRevision) {
  return {
    at: r.at,
    baseRevision: r.baseRevision,
    operations: r.operations,
    changed: Object.fromEntries(
      Object.entries(r.changed).map(([k, v]) => [k, { to: v.to, state: v.state }]),
    ),
    added: r.added,
    dropped: r.dropped.map((d) => ({
      change: serializeChange(d.change),
      state: d.state,
      notes: d.notes,
    })),
  };
}

/**
 * Text of the `proposal.json`: top-level and change keys always in the same order, 2-space
 * indentation and a line break at the end.
 */
export function serializeProposal(p: Proposal): string {
  const canonical = {
    format: p.format,
    formatVersion: p.formatVersion,
    id: p.id,
    title: p.title,
    description: p.description,
    origin: p.origin,
    author: p.author,
    createdAt: p.createdAt,
    baseRevision: p.baseRevision,
    supersedes: p.supersedes,
    status: p.status,
    revision: p.revision,
    operations: p.operations,
    changes: p.changes.map(serializeChange),
    decisions: Object.fromEntries(
      Object.entries(p.decisions).map(([k, d]) => [
        k,
        {
          state: d.state,
          at: d.at,
          ...serializeBy(d.by),
          ...(d.value === undefined ? {} : { value: d.value }),
        },
      ]),
    ),
    notes: p.notes.map((n) => ({
      id: n.id,
      target: { level: n.target.level, id: n.target.id },
      text: n.text,
      at: n.at,
      ...serializeBy(n.by),
    })),
    applied: Object.fromEntries(
      Object.entries(p.applied).map(([k, a]) => [k, { at: a.at, ...serializeBy(a.by) }]),
    ),
    ...(p.revisions === undefined
      ? {}
      : { revisions: p.revisions.map(serializeRevision) }),
    ...(p.merge === undefined
      ? {}
      : {
          merge: {
            kept: p.merge.kept.map((k) => ({
              entity: k.entity,
              id: k.id,
              field: k.field,
            })),
          },
        }),
    ...(p.creationRule === undefined ? {} : { creationRule: true }),
  };
  return `${JSON.stringify(canonical, null, 2)}\n`;
}

/**
 * The file as the app's review writes it when a write carries a `by` (stage #4168, decision 4): `formatVersion`
 * 19, with `creationRule: true` when it was below 15 (so it applies exactly as before: its created materialized
 * markings keep taking the geometry's parent). A 19 file comes back unchanged, so the version never goes down.
 */
export function withReviewerFormat(p: Proposal): Proposal {
  if (p.formatVersion >= PROPOSAL_REVIEWERS_FORMAT_VERSION) return p;
  const marker = p.formatVersion < PROPOSAL_STRUCTURE_FORMAT_VERSION;
  return {
    ...p,
    formatVersion: PROPOSAL_REVIEWERS_FORMAT_VERSION,
    ...(marker ? { creationRule: true as const } : {}),
  };
}

/**
 * The file as the merge review writes it when a decision carries an edited `value` (stage #5229, D12): `formatVersion`
 * 21. A 21 file comes back unchanged, so the version never goes down.
 */
export function withMergeEditFormat(p: Proposal): Proposal {
  if (p.formatVersion >= PROPOSAL_MERGE_EDIT_FORMAT_VERSION) return p;
  return { ...p, formatVersion: PROPOSAL_MERGE_EDIT_FORMAT_VERSION };
}
