import { resolveMarkingAnchor } from '../anchorPlacement';
import type {
  AnchorAlign,
  AnchorSide,
  ComponentFile,
  FieldValues,
  Expr,
} from './componentFormat';
import { ANCHOR_FIELDS, evaluate, toNumber } from './expressions';
import { substituteTokens } from './tokens';

// Anchor in the component engine (stage #1096, R3): the defaults of the `anchor` at the root of
// the file and the `$anchor.*` pseudo-fields that the instance receives. Pure functions, no DOM.

/**
 * Anchor defaults coming from the component, as the file declares them: the `offset` is in UNITS
 * (× density when used) and everything is optional. The complete pixel counterpart is
 * `ResolvedMarkingAnchor`. Defined here, with the reader of the root `anchor`, and re-exported by
 * `anchorPlacement.ts`.
 */
export interface AnchorDefaultsUnits {
  readonly side?: AnchorSide;
  readonly align?: AnchorAlign;
  readonly offset?: { readonly main: number; readonly cross: number };
  /** The component's `anchor.flip` (version 7): the snap uses the opposite side when the declared one passes the container. */
  readonly flip?: boolean;
}

/** The complete anchor: side, alignment and offset in pixels of the space. */
export interface ResolvedMarkingAnchor {
  readonly side: AnchorSide;
  readonly align: AnchorAlign;
  readonly offset: { readonly main: number; readonly cross: number };
  /** Only present (true) when the component declares `anchor.flip`; the side used then depends on the container. */
  readonly flip?: boolean;
}

/**
 * The component root's `anchor` as `AnchorDefaultsUnits` (the `offset` in component UNITS, whoever
 * uses it multiplies by the density); `undefined` when it declares none. `values` are the instance's
 * (an `offset` by expression reads them; none = the fields are empty). The only reader of the
 * root `anchor` (the catalog lookups of `anchorDefaults.ts` and `componentAnchorDefaults` go
 * through it).
 */
export function fileAnchorDefaults(
  file: ComponentFile,
  values: FieldValues = {},
): AnchorDefaultsUnits | undefined {
  const { anchor } = file;
  if (anchor === undefined) return undefined;
  return {
    ...(anchor.flip === undefined ? {} : { flip: anchor.flip }),
    ...(anchor.side === undefined ? {} : { side: anchor.side }),
    ...(anchor.align === undefined ? {} : { align: anchor.align }),
    ...(anchor.offset === undefined
      ? {}
      : {
          offset: {
            main: offsetUnits(file, anchor.offset.main, values),
            cross: offsetUnits(file, anchor.offset.cross, values),
          },
        }),
  };
}

/**
 * An `offset` axis in units: a number, or a numeric expression evaluated with the instance's values (as the root
 * `weight` is). An absent key, an empty result or one that is not a finite number counts as 0.
 */
function offsetUnits(
  file: ComponentFile,
  axis: Expr<number> | undefined,
  values: FieldValues,
): number {
  if (axis === undefined) return 0;
  if (typeof axis === 'number') return Number.isFinite(axis) ? axis : 0;
  const resolved = substituteTokens(axis, file.resolvedTokens ?? {}) as Expr<unknown>;
  const n = toNumber(evaluate<unknown>(resolved, values, undefined));
  return n !== undefined && Number.isFinite(n) ? n : 0;
}

/**
 * How the component prefers to snap: the `anchor` at the root of the file, with `side`, `align` and
 * `offset` absent defaulting to `top`, `center` and `{ 0, 0 }` (`resolveMarkingAnchor`). The
 * `offset` (component units) is multiplied by the container's `density`, and the result is in
 * container pixels, like the `rect`. It is what `snapToAnchor` uses when the marking does not state
 * the side, the alignment or the offset.
 */
export function componentAnchorDefaults(
  file: ComponentFile,
  density: number,
  values: FieldValues = {},
): ResolvedMarkingAnchor {
  return resolveMarkingAnchor({}, fileAnchorDefaults(file, values), density);
}

/**
 * The anchor as the instance reads it, ALREADY in component units and relative to the instance's
 * box (see `anchorValues`, in `componentValues.ts`, which produces it from the rectangles).
 */
export interface InstanceAnchor {
  /** The declared logical side (`top`, `bottom`, `start`, `end`); the template picks by `$switch`. */
  readonly side: AnchorSide;
  /** The anchor's center (units), relative to the instance's box; may be negative or go past it. */
  readonly centerX: number;
  readonly centerY: number;
  /** The anchor's size (units). */
  readonly width: number;
  readonly height: number;
}

/**
 * The reserved values that the anchor hands to the engine (`$anchor.side`, `.x`, `.y`, `.width`,
 * `.height`). Without an anchor the five come in empty (`null`): the template falls back to the
 * `default` or to the place's default, and a field with the same name in the type's values does
 * not see them (shadowing, like `$index`).
 */
export function anchorFieldValues(anchor: InstanceAnchor | undefined): FieldValues {
  if (anchor === undefined)
    return Object.fromEntries(ANCHOR_FIELDS.map((k) => [k, null]));
  return {
    '$anchor.side': anchor.side,
    '$anchor.x': anchor.centerX,
    '$anchor.y': anchor.centerY,
    '$anchor.width': anchor.width,
    '$anchor.height': anchor.height,
  };
}
