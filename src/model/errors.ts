/**
 * Business-rule error thrown by the pure operations.
 * The `code` is stable and serves as the key for the message translated in the UI.
 */
export type ModelErrorCode =
  | 'not-found'
  | 'invalid-name'
  | 'invalid-color'
  | 'invalid-index'
  | 'invalid-dimensions'
  | 'invalid-placement'
  | 'image-overlap'
  | 'duplicate-file'
  | 'container-without-file'
  | 'container-has-file'
  | 'container-density'
  | 'container-class'
  | 'aspect-change-not-confirmed'
  | 'image-too-small'
  | 'rect-not-integer'
  | 'rect-too-small'
  | 'rect-out-of-image'
  | 'rect-outside-parent'
  | 'invalid-parent'
  // Stored structure (#3087): the parent of an observation marking comes from the geometry; the slot of
  // a materialized marking's parent is missing or does not exist
  | 'parent-by-geometry'
  | 'slot-missing'
  // Marking space (Spatial markings stage): the floating one lives only on the canvas
  | 'invalid-space'
  // Decorative marking (v25): a floating marking cannot be decorative, nor the reverse
  | 'decorative-floating'
  | 'invalid-annotation-parent'
  // Arrows (v13, ME4): they link markings, never another arrow or container
  | 'arrow-endpoint'
  | 'arrow-self'
  | 'invalid-arrow-route'
  | 'empty-key'
  | 'duplicate-key'
  | 'duplicate-id'
  // Lock (stage 2.5)
  | 'locked'
  // Specializations (docs/SPEC-FORMAT.md)
  | 'spec-layer'
  | 'typed-layer'
  | 'typed-annotation'
  | 'not-typed'
  | 'unknown-type'
  | 'type-not-in-layer'
  // The type does not apply to the owner (appliesTo: marking or arrow, ME4)
  | 'type-not-applicable'
  | 'owner-required'
  // Role in the link (v14)
  | 'unknown-role'
  | 'role-without-owner'
  | 'unknown-field'
  | 'invalid-value'
  | 'unknown-option'
  | 'self-ref'
  | 'ref-not-accepted'
  | 'spec-already-applied'
  | 'spec-not-newer'
  | 'spec-missing-migrations'
  // Repositories per platform (stage 3b)
  | 'unknown-platform'
  | 'invalid-local-path'
  | 'unknown-doc-repo'
  // Change proposals (stage 4)
  | 'invalid-source'
  // Components (Library stage)
  | 'not-fittable'
  // Marking anchor (v20): `setMarkingAnchor` and `snapToAnchor`
  | 'anchor-missing'
  | 'anchor-self'
  | 'anchor-cycle'
  | 'anchor-other-space'
  | 'not-anchored'
  // Perspectives (v16): the name is empty or repeated; the id is not a root's
  | 'perspective-name-empty'
  | 'perspective-name-taken'
  | 'not-root'
  // Pages (v21): the name is empty or repeated, the last page stays, nothing crosses pages
  | 'page-name-empty'
  | 'page-name-taken'
  | 'page-last'
  | 'arrow-cross-page'
  | 'page-arrow-crossing'
  | 'page-anchor-crossing'
  // Pages through the MCP (PG5): a root without a page in a project with several, items of different
  // pages in one wrap, a page with content deleted without saying where the content goes
  | 'page-required'
  | 'page-mixed'
  | 'page-not-empty'
  // Variants of a screen (v26): a container linked to itself or to one of its own group
  | 'variant-self'
  | 'variant-already-linked'
  // Mirrors (v36): an operation a mirror refuses because it follows its original; a variant link with a mirror
  | 'mirror-follows-original'
  | 'mirror-variant'
  // Copy and paste (#3249): the copy cannot be pasted as asked (a kind not pasted yet), or uses a specialization
  // type the project no longer applies
  | 'invalid-arguments'
  | 'spec-missing'
  // Paste into another project (#3869): the target lacks a type or spec layer of its version, an icon pack, or a type style
  | 'type-missing'
  | 'icon-pack-missing'
  | 'style-missing'
  // Type styles (v30): an unknown style, a name that is empty or already used by a style of the type, a style of
  // another type, a value of a `ref` field
  | 'unknown-style'
  | 'style-name-empty'
  | 'style-name-taken'
  | 'style-type-mismatch'
  | 'style-ref-field'
  | 'style-tag-field'
  // Icon packs (v30): an unknown pack or icon, a pack name that is empty or already used, content that is not a valid
  // `mapping-icons` file (or an id that does not fit the pattern)
  | 'unknown-icon-pack'
  | 'unknown-pack-icon'
  | 'icon-pack-name-empty'
  | 'icon-pack-name-taken'
  | 'invalid-icon-pack'
  // Custom table columns (v32): the field is not a `customColumns` table, an unknown column, a name that is empty or
  // already used, a `fixed` column renamed, retyped or removed, the last column removed
  | 'not-custom-columns'
  | 'unknown-column'
  | 'column-name-empty'
  | 'column-name-taken'
  // Layer icon (v33, stage #5127)
  | 'invalid-icon'
  | 'fixed-column'
  | 'last-column'
  | 'not-sections-table'
  | 'section-title-empty'
  // Tags (v32): a tag id that is not a tag (or not of the field's set), a name that is empty or already in the set
  | 'unknown-tag'
  | 'tag-name-empty'
  | 'tag-name-taken';

/**
 * Structured facts that some errors carry (a plain, serializable object). The model keeps
 * facts (received size, minimum, id of another container); whoever presents the error (UI, MCP)
 * chooses the text and swaps ids for references.
 */
export type ModelErrorData = Readonly<Record<string, unknown>>;

/** `data` of `rect-too-small`: the received size, the minimum that applied and where it came from. */
export type RectTooSmallData = {
  readonly received: { readonly width: number; readonly height: number };
  readonly min: { readonly width: number; readonly height: number };
  /** `marking`: the minimum of any marking; `component`: the component's `minSize`. */
  readonly source: 'marking' | 'component';
};

/** `data` of `image-overlap`: the container it overlaps with (the other one, not the one being moved). */
export type ImageOverlapData = {
  readonly containerId: string;
};

/** One arrow that stops `moveRootsToPage` (`data.arrows` of `page-arrow-crossing`). */
export type PageArrowCrossing = {
  readonly id: string;
  readonly from: string;
  readonly to: string;
};

/** One anchor that stops `moveRootsToPage` (`data.anchors` of the page refusals): the anchored marking and its target. */
export type PageAnchorCrossing = {
  readonly marking: string;
  readonly to: string;
};

/**
 * `data` of `page-arrow-crossing` and `page-anchor-crossing`: the arrows and the anchors with one
 * end inside the group that moves and one outside (either list may be empty).
 */
export type PageCrossingData = {
  readonly arrows: readonly PageArrowCrossing[];
  readonly anchors: readonly PageAnchorCrossing[];
};

export class ModelError extends Error {
  constructor(
    readonly code: ModelErrorCode,
    message?: string,
    readonly data?: ModelErrorData,
  ) {
    super(message ? `${code}: ${message}` : code);
    this.name = 'ModelError';
  }
}

export function fail(
  code: ModelErrorCode,
  message?: string,
  data?: ModelErrorData,
): never {
  throw new ModelError(code, message, data);
}
