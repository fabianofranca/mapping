import {
  RECT_TOO_SMALL_HINT,
  rectTooSmallDetail,
  type ModelError,
  type ModelErrorCode,
  type ModelErrorData,
} from '../src/model';
import { ToolError } from './errors';
import type { Refs } from './items';

/**
 * What each rule error of `src/model/` means, so the agent can fix the operation.
 * An exhaustive `Record`: a new code in the model forces the explanation to be written here.
 */
export const MODEL_ERROR_MESSAGES: Readonly<Record<ModelErrorCode, string>> = {
  'not-found': 'item not found',
  'invalid-name': 'empty or invalid name',
  'invalid-color': 'invalid color: use #RRGGBB',
  'invalid-index': 'position outside the list',
  'invalid-dimensions': 'invalid container dimensions (integers from 1 to 20000)',
  'invalid-placement': 'invalid container position or scale (scale > 0)',
  'image-overlap': 'the container would overlap another container on the canvas',
  'duplicate-file': 'a container with that image file already exists',
  'container-without-file':
    'the container has no image file (background color only): there is no file to replace or return',
  'container-has-file':
    'the container has an image file: only a container without a file (plain background) has an editable background color and size',
  'container-density': 'the container density must be a number from 0.5 to 8',
  'container-class':
    'a container class set and a class id must follow [a-z0-9-]+ (lowercase letters, digits and hyphens)',
  'aspect-change-not-confirmed':
    'the container\'s new image has a different aspect ratio: pass confirmAspectChange: true (the markings will be rescaled and marked "needs review")',
  'image-too-small': "the container's new image is too small for the markings",
  'rect-not-integer': 'the rectangle must have whole values (container pixels)',
  'rect-too-small': 'rectangle smaller than the minimum size of a marking',
  'rect-out-of-image': 'the rectangle leaves the container',
  'rect-outside-parent': 'the rectangle leaves the parent marking',
  'invalid-space':
    'invalid space: only the canvas marking can be floating, and it has no container',
  'decorative-floating':
    'a floating marking cannot be decorative, and a decorative one cannot be floating',
  'invalid-parent':
    'invalid parent: it must be another marking in the same space that is neither floating nor decorative, nor the marking itself or one of its descendants',
  'parent-by-geometry':
    'the parent of an observation marking comes from the geometry (the smallest observation marking that contains it): only a materialized marking (its type has a component) takes a parent by choice, with `inside` at creation or `update_marking` `parent` afterwards',
  'slot-missing':
    'the parent has no such slot: name one of its slots with `slot` (see `slots` in get_marking; required when it has several, refused on an observation parent)',
  'invalid-annotation-parent':
    'invalid owner: it must belong to the same marking, with no cycle, and be in another layer or, for a typed annotation, of a type that accepts this link, including in the same layer',
  'arrow-endpoint':
    'invalid arrow endpoint: it must be a marking (neither another arrow nor a container)',
  'arrow-self': 'the arrow must link two different markings',
  'invalid-arrow-route': 'invalid arrow route: points with finite x and y',
  'empty-key': 'pair with an empty key',
  'duplicate-key': 'repeated key in the annotation',
  'duplicate-id': 'repeated id',
  locked: 'locked item: it cannot be moved, resized, replaced or deleted',
  'spec-layer':
    'specialization layer: it cannot be renamed or deleted on its own (remove the specialization)',
  'typed-layer': 'a specialization layer only accepts typed annotations',
  'typed-annotation': 'typed annotation: use `values`, not `entries`',
  'not-typed': 'free-form annotation: use `entries`, not `values`',
  'unknown-type': 'annotation type does not exist in the applied specializations',
  'type-not-in-layer': 'the type does not belong to this layer',
  'type-not-applicable':
    "the type does not apply to this item (see the type's `appliesTo` in get_specialization: marking, arrow or both)",
  'owner-required': 'this type requires an owner annotation (`owner`)',
  'unknown-role': 'the owner does not offer this role',
  'role-without-owner': 'a role requires an owner annotation (`owner`)',
  'unknown-field':
    'field does not exist in the type (see the fields in get_specialization)',
  'invalid-value': 'value incompatible with the field type',
  'unknown-option': "value outside the field's options",
  'self-ref': 'the annotation cannot reference itself',
  'ref-not-accepted': 'the field does not accept that reference target',
  'spec-already-applied': 'the specialization is already applied',
  'spec-not-newer': 'the version is not greater than the applied one',
  'spec-missing-migrations':
    'the new version has breaking changes without a declared migration',
  'unknown-platform': 'platform not declared by the applied specializations',
  'unknown-doc-repo': 'documents repository not declared by the applied specializations',
  'invalid-local-path':
    'invalid localPath: a path relative to the project folder (e.g. ../..), not absolute',
  'invalid-source': 'invalid source: provide a non-empty system and id (url is optional)',
  'not-fittable':
    'only a materialized marking (one that draws a component) has a size that follows its materialization: an observation marking has nothing to fit',
  'anchor-missing': 'the anchor points to a marking that does not exist',
  'anchor-self': 'a marking cannot be anchored to itself',
  'anchor-cycle': 'the anchor would close an anchor cycle',
  'anchor-other-space':
    'the anchor must be in the same space: the same container, or both on the canvas',
  'not-anchored': 'the marking has no anchor',
  'perspective-name-empty': 'the perspective name is empty',
  'perspective-name-taken':
    'a perspective with that name already exists (case-insensitive)',
  'not-root':
    'the item is not a root: only a container without a parent, a canvas marking without a parent or a floating one can join a perspective',
  'page-name-empty': 'the page name is empty',
  'page-name-taken': 'a page with that name already exists (case-insensitive)',
  'page-last': 'the project must keep at least one page',
  'arrow-cross-page':
    'an arrow joins two markings of the same page: the ends are on different pages',
  'page-arrow-crossing':
    'an arrow joins the roots that move to another page and others that stay: the arrows are in `arrows` (and the anchors that would be cut too, in `anchors`)',
  'page-anchor-crossing':
    'an anchor joins a marking that moves to another page and one that stays: the anchors are in `anchors`',
  'page-required':
    'the project has more than one page: say in which one the new root goes',
  'page-mixed': 'the items are on different pages: a wrap takes items of a single page',
  'page-not-empty':
    'the page has content: say where it goes (`move_to`) or discard it (`discard: true`)',
  'variant-self': 'a container cannot be a variant of itself',
  'variant-already-linked': 'the containers are already variants of each other',
  'mirror-follows-original':
    "a mirror follows its original's image, background, size and settings: change the original",
  'mirror-variant': 'a mirror cannot join a variant group',
  'invalid-arguments': 'the arguments are not valid for this operation',
  'spec-missing':
    'the copy uses a specialization type that the project no longer applies',
  'type-missing':
    'the project version of the specialization lacks a type or layer the copy uses',
  'icon-pack-missing': 'the project lacks an icon pack the copy uses',
  'style-missing': 'the project lacks a type style the copy uses',
  'unknown-style': 'the project has no style with that id',
  'style-name-empty': 'the style name is empty',
  'style-name-taken': 'a style of that type already has that name (case-insensitive)',
  'style-type-mismatch': 'the style belongs to another annotation type',
  'style-ref-field': 'a style never sets a `ref` field',
  'style-tag-field': 'a style never sets a `tagSet` field (the tags belong to the note)',
  'unknown-icon-pack': 'the project has no icon pack with that id',
  'unknown-pack-icon': 'the icon pack has no icon with that name',
  'icon-pack-name-empty': 'the icon pack name is empty',
  'icon-pack-name-taken': 'another icon pack already has that name (case-insensitive)',
  'invalid-icon-pack':
    'the icon pack id or content is not valid (id [a-z0-9][a-z0-9-]*; a `mapping-icons` file with at least one icon)',
  'not-custom-columns': 'the field is not a table with customColumns',
  'unknown-column': 'the table has no column with that id',
  'column-name-empty': 'the column name is empty',
  'invalid-icon':
    'the layer icon is not valid: { spec, name } or { pack, name }, the name [a-z0-9][a-z0-9-_]*',
  'column-name-taken':
    'another column of the table already has that name (case-insensitive)',
  'fixed-column': 'a fixed column cannot be renamed, retyped or removed',
  'unknown-tag': 'no tag with that id in the field set',
  'tag-name-empty': 'the tag name is empty',
  'tag-name-taken': 'another tag of the set already has that name (case-insensitive)',
  'last-column': 'a table keeps at least one column',
  'not-sections-table':
    'the field is not a table that allows section rows (`sections: true`)',
  'section-title-empty': 'the section title is empty',
};

/** Hint about the next step for the model errors that have one. */
export const MODEL_ERROR_HINTS: Readonly<Partial<Record<ModelErrorCode, string>>> = {
  'mirror-follows-original':
    'change the original: the mirror follows it (only its name, source, lock, marking color, placement and markings are its own)',
  'type-not-applicable':
    'choose a type whose `appliesTo` includes this item (marking or arrow) or use a free-form annotation in a layer without a specialization',
  'rect-too-small': RECT_TOO_SMALL_HINT,
  'not-fittable':
    'only a materialized marking (a component marking) fits its materialization; an observation marking keeps the rectangle it was drawn with: change it with `update_marking`',
  'not-anchored':
    'the marking needs an anchor: write `anchor` with `update_marking` (or `create_marking`) before `snap_to_anchor`',
  'anchor-missing':
    '`anchor.to` must be a marking that exists (a reference, an id or the alias of a marking in the batch)',
  'anchor-other-space':
    'the anchor and the marking must be in the same space (the same container, or both on the canvas): move one of them first, with `update_marking` and `container`',
  'anchor-cycle':
    'the anchor already depends on this marking (directly or indirectly): anchor to another marking or remove the anchor on the other side with `anchor: null`',
  'page-required':
    'pass `page` (id or name; see `pages` in get_project), or a parameter that already says the page: `container`, `near`, `beside` or `inside`',
  'page-mixed':
    'wrap the items of one page at a time (see `page` in list_markings), or move them to the same page first with `move_to_page`',
  'page-not-empty':
    'pass `move_to` (the page that receives the content) or `discard: true` (delete the content with the page); `contents` says what is on the page',
  'page-arrow-crossing':
    'an arrow cannot join two pages: move the other end with the group (add its root to `roots`), or delete the arrow, then call `move_to_page` again; `anchors` lists the anchors that would be cut as well',
  'page-anchor-crossing':
    "add the other marking's root to `roots`, or remove the anchor with `update_marking` and `anchor: null`, then call again",
  'container-density':
    'from 0.5 to 8; 3 for a 1080 px capture of a 360 dp phone (image pixels per component unit); `null` goes back to 1',
  'container-class':
    'write the set id and the class id as the specialization declares them (`containerClasses` in get_specialization): lowercase letters, digits and hyphens, e.g. `{ "platform": "android" }`',
  'image-overlap':
    "change the container's `x`, `y` or `scale` (or its size) so it does not cover the other one, or move the other container first",
};

/** Text after the first `: ` of the message (`code: text`); the text may have `: ` inside it. */
/**
 * The text a model error shows as its `message`: the generic one of the code, or, for an error the
 * operation explained itself (`data.explained`: `invalid-parent` of `inside`, whose cause the generic text
 * does not name), the cause.
 */
export function modelErrorMessage(error: ModelError): string {
  const cause = error.data?.explained === true ? messageDetail(error) : undefined;
  const generic = MODEL_ERROR_MESSAGES[error.code];
  return cause === undefined ? generic : `${generic.split(': ')[0]!}: ${cause}`;
}

function messageDetail(error: ModelError): string | undefined {
  const at = error.message.indexOf(': ');
  return at < 0 ? undefined : error.message.slice(at + 2);
}

/** The detail that the `data` of some model errors gives (the rest use the message text). */
function specificDetail(error: ModelError, refs?: Refs): string | undefined {
  switch (error.code) {
    case 'rect-too-small':
      return rectTooSmallDetail(error.data) ?? undefined;
    case 'container-density': {
      const received = error.data?.density;
      return `received ${typeof received === 'number' ? received : '?'}; from 0.5 to 8`;
    }
    case 'image-overlap': {
      const id = error.data?.containerId;
      return typeof id === 'string'
        ? `overlaps the container ${refs ? refs.ref('i', id) : id}`
        : undefined;
    }
    default:
      return undefined;
  }
}

/** One arrow that stops a `move_to_page`: its reference and the references of its ends. */
export interface CrossingArrowView {
  readonly arrow: string;
  readonly from: string;
  readonly to: string;
}

/** The arrows of a `page-arrow-crossing` (ids in the model's `data`), as references when there are `refs`. */
function crossingArrows(
  data: ModelErrorData | undefined,
  refs?: Refs,
): CrossingArrowView[] | undefined {
  const arrows = data?.arrows;
  if (!Array.isArray(arrows)) return undefined;
  const ref = (id: string) => (refs ? refs.ref('m', id) : id);
  return arrows.flatMap((a: unknown) => {
    if (typeof a !== 'object' || a === null) return [];
    const { id, from, to } = a as Record<string, unknown>;
    if (typeof id !== 'string' || typeof from !== 'string' || typeof to !== 'string') {
      return [];
    }
    return [{ arrow: ref(id), from: ref(from), to: ref(to) }];
  });
}

/** One anchor that stops a `move_to_page`: the references of the anchored marking and of its target. */
export interface CrossingAnchorView {
  readonly marking: string;
  readonly to: string;
}

/** The anchors of a page refusal (ids in the model's `data`), as references when there are `refs`. */
function crossingAnchors(
  data: ModelErrorData | undefined,
  refs?: Refs,
): CrossingAnchorView[] | undefined {
  const anchors = data?.anchors;
  if (!Array.isArray(anchors)) return undefined;
  const ref = (id: string) => (refs ? refs.ref('m', id) : id);
  return anchors.flatMap((a: unknown) => {
    if (typeof a !== 'object' || a === null) return [];
    const { marking, to } = a as Record<string, unknown>;
    if (typeof marking !== 'string' || typeof to !== 'string') return [];
    return [{ marking: ref(marking), to: ref(to) }];
  });
}

/** What is on the page of a `page-not-empty` (counts of `pageContent`), as the error carries it. */
function pageContents(
  data: ModelErrorData | undefined,
): Record<string, number> | undefined {
  const contents = data?.contents;
  if (typeof contents !== 'object' || contents === null) return undefined;
  return Object.fromEntries(
    Object.entries(contents).filter(
      (entry): entry is [string, number] => typeof entry[1] === 'number',
    ),
  );
}

/** The `fields` an `unknown-field` error lists (the names the type accepts), when all are text. */
function fieldsFact(data: ModelError['data']): { fields?: string[] } {
  const fields = data?.fields;
  return Array.isArray(fields) && fields.every((f) => typeof f === 'string')
    ? { fields: fields as string[] }
    : {};
}

/** The `expected` form and the `suggestion` an `invalid-value` of an `icon` field carries (decision 17), when they are text. */
function iconFacts(data: ModelError['data']): { expected?: string; suggestion?: string } {
  const { expected, suggestion } = data ?? {};
  return {
    ...(typeof expected === 'string' ? { expected } : {}),
    ...(typeof suggestion === 'string' ? { suggestion } : {}),
  };
}

/** The structured facts that some model errors carry besides the text (`arrows`, `contents`). */
function structuredFacts(
  error: ModelError,
  refs?: Refs,
): {
  arrows?: CrossingArrowView[];
  anchors?: CrossingAnchorView[];
  contents?: Record<string, number>;
  fields?: string[];
  expected?: string;
  suggestion?: string;
} {
  if (error.code === 'unknown-field') return fieldsFact(error.data);
  if (error.code === 'invalid-value') return iconFacts(error.data);
  if (error.code === 'page-arrow-crossing' || error.code === 'page-anchor-crossing') {
    const arrows = crossingArrows(error.data, refs);
    const anchors = crossingAnchors(error.data, refs);
    return { ...(arrows ? { arrows } : {}), ...(anchors ? { anchors } : {}) };
  }
  if (error.code === 'page-not-empty') {
    const contents = pageContents(error.data);
    return contents ? { contents } : {};
  }
  return {};
}

/**
 * Detail and hint of a model error. The `data` becomes text here (the model only keeps facts); the id
 * of the other container becomes a reference when there are `refs`. Without `data`, the detail is the message text.
 * `page-arrow-crossing` and `page-anchor-crossing` add `arrows` and `anchors` (references) and
 * `page-not-empty` adds `contents` (counts); `unknown-field` adds `fields` (the keys that would be right).
 */
export function describeModelError(
  error: ModelError,
  refs?: Refs,
): {
  detail?: string;
  hint?: string;
  arrows?: CrossingArrowView[];
  anchors?: CrossingAnchorView[];
  contents?: Record<string, number>;
  fields?: string[];
  expected?: string;
  suggestion?: string;
} {
  const hint = MODEL_ERROR_HINTS[error.code];
  let detail = specificDetail(error, refs);
  detail ??= messageDetail(error);
  return {
    ...(detail ? { detail } : {}),
    ...(hint ? { hint } : {}),
    ...structuredFacts(error, refs),
  };
}

/** Model rule error in a read tool → `ToolError` with the explanation and the detail. */
export function modelToolError(error: ModelError, refs?: Refs): ToolError {
  return new ToolError(error.code, modelErrorMessage(error), {
    ...describeModelError(error, refs),
  });
}
