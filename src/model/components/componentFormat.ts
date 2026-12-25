/**
 * Component engine (Library stage): format of the component file (`mapping-component`).
 *
 * A component is the generic drawing of an annotation type of the specialization. Each component
 * lives in its **own file**; the specialization's type only references it
 * (`"component": "components/button.json"`, path relative to the specialization file).
 * The drawing is a `template`: a tree of neutral primitives (frame, rectangle, ellipse, text,
 * path, slot, `repeat` in `formatVersion` 2 and `image` in 3) whose attributes can be **bound to
 * the fields** of the type by expressions (`{"$field": "label"}`, `{"$if": …}`, `{"$switch": …}`).
 * Changing a field's value in the annotation redraws the component.
 *
 * Position: the instance takes the marking's rectangle. Inside the template, each node has a
 * `layout` that says how the children are distributed (`none` with anchors, `row` or `column`), so
 * the drawing adapts to the size of the rectangle.
 */
import type { IconSet } from './icons';
import type { TokenTables } from './tokens';
import type { AnchorAlign, AnchorSide } from '../anchorSides';

export const COMPONENT_FORMAT = 'mapping-component';
/** Version in which components without `repeat` are written (the repository's generators write it). */
export const COMPONENT_FORMAT_VERSION = 1;
/** Version 2 adds the `repeat` node (the drawn table); 1 is still accepted and valid without it. */
export const COMPONENT_FORMAT_VERSION_REPEAT = 2;
/**
 * Version 3 adds the `image` node (remote image by `https://` URL); 1 and 2 are still
 * accepted unchanged (and `repeat` is valid in 2 and 3).
 */
export const COMPONENT_FORMAT_VERSION_IMAGE = 3;
/**
 * Version 4 (the "faithful components" stage) gathers the file's new keys: `stroke.cap`,
 * `stroke.join` and `stroke.sides` already here. Every v4 key in an earlier version is the error
 * `only allowed with formatVersion 4`, at the key's path. Variables (`let` on the frame and
 * `{ "$var": … }` in expressions and conditions) are also keys of 4, swapped on reading.
 */
export const COMPONENT_FORMAT_VERSION_FIDELITY = 4;
/**
 * Version 5 (`component (provisional)`, the "child layout" stage #5491) gathers the keys of the new child
 * layout: the sizing value `"fill-max"` (Compose's `fillMaxWidth`/`fillMaxHeight`) in a template node's
 * `width`/`height` and in the root `sizing`, and the `$sibling.*` pseudo-fields (the child's place among its siblings,
 * A4). Each one in an earlier version is the error `only allowed with formatVersion 5`; `fill-max` by expression falls
 * back with `invalid value in width: fill-max`.
 */
export const COMPONENT_FORMAT_VERSION_LAYOUT = 5;
/**
 * Version 6 (`component (provisional)`, the "weight fill" stage #5622, WF2) adds `weightFill` next to `weight` on a
 * template node and at the component root (Compose's `Modifier.weight(w, fill = false)`). Each one in an earlier
 * version is the error `only allowed with formatVersion 6`.
 */
export const COMPONENT_FORMAT_VERSION_WEIGHT_FILL = 6;
/**
 * Version 7 (`component (provisional)`, the Material 3 Compose parity stage #5493, A2) adds the `$slot.<name>` pseudo-fields:
 * a slot's `provide` offers every value (number, text, color) to its child markings, and the child reads
 * `{ "$field": "$slot.<name>" }` in any position. The nearest ancestor marking that offers the name wins; empty with none.
 * `$slot.*` in an earlier version is the error `only allowed with formatVersion 7`.
 */
export const COMPONENT_FORMAT_VERSION_SLOT_VALUES = 7;
/**
 * Version 8 (`component (provisional)`, the "Material 3 scrollable tabs" stage #5674, SC1) lets a slot's `layout.scroll`
 * be a boolean expression over the instance's fields. An expression there is `only allowed with formatVersion 8` before
 * it; a literal boolean stays valid from 4.
 */
export const COMPONENT_FORMAT_VERSION_SCROLL_CONDITION = 8;
/** Accepted versions. */
export const COMPONENT_FORMAT_VERSIONS = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export type ComponentFormatVersion = (typeof COMPONENT_FORMAT_VERSIONS)[number];

// ---------------------------------------------------------------------------------------
// Expressions: a literal value or a binding to fields of the annotation
// ---------------------------------------------------------------------------------------

/**
 * A row of a `table` field, as `repeat` reads it: the value of each column (text, number or
 * empty; the `ref` cell arrives as the target's label). A `table` column's cell is the list of its
 * rows (`formatVersion` 34 of the specialization: the inner `repeat` and a `component` node read it).
 */
export interface FieldRow {
  readonly [column: string]: FieldValue;
}

/**
 * The value of an `object` field (`formatVersion` 35 of the specialization): its inner fields by key, each one text,
 * number, empty, a list of rows (an inner `table`) or another object. `{ "$field": "variant.category" }` walks it.
 */
export interface FieldObject {
  readonly [key: string]: FieldValue;
}

/**
 * Field value as the annotation saves it: text, number or empty (enum and date are text). A
 * `table` field arrives as the list of rows, which only the `repeat` node reads.
 */
export type FieldValue =
  string | number | null | undefined | readonly FieldRow[] | FieldObject;

/** Values of the instance's fields, by the field's `key`. */
export type FieldValues = Readonly<Record<string, FieldValue>>;

/** Reading direction (v4): left to right (default) or right to left. */
export type Direction = 'ltr' | 'rtl';
export const DIRECTIONS: readonly Direction[] = ['ltr', 'rtl'];

/** The kinds `$valueKind` tells apart. */
export type ValueKind = 'quoted' | 'number' | 'boolean' | 'variable' | 'text' | 'link';

export type Condition =
  /** "True" field: non-empty and different from `"não"`, `"false"`, `"0"`, `"off"`. */
  | { readonly $field: string }
  | { readonly $eq: readonly [field: string, value: string | number] }
  | { readonly $has: string }
  | { readonly $not: Condition }
  /** The node's effective reading direction (v4): `ltr` or `rtl`; valid wherever a condition is. */
  | { readonly $direction: Direction }
  | { readonly $and: readonly Condition[] }
  | { readonly $or: readonly Condition[] }
  /** Text (v4, RN2 of #4150): true when the first text starts with the second (case-sensitive, no trimming; an empty one gives false). */
  | { readonly $startsWith: readonly [Expr<string | number>, Expr<string | number>] }
  /** Text (v4, RN2 of #4150): the trimmed text is of the literal kind; an empty text is none. */
  | { readonly $valueKind: readonly [Expr<string | number>, ValueKind] }
  /** Numeric comparisons (v4): an operand without a value gives false. */
  | { readonly $gt: readonly [Expr<number>, Expr<number>] }
  | { readonly $gte: readonly [Expr<number>, Expr<number>] }
  | { readonly $lt: readonly [Expr<number>, Expr<number>] }
  | { readonly $lte: readonly [Expr<number>, Expr<number>] };

/**
 * Boolean expression: a literal, an `Expr<boolean>` or a direct condition
 * (`{"$has": "label"}`, `{"$not": …}`). A field cited by `$field` is read by truthiness
 * (`"sim"`/`"não"`, see `truthy` in expressions.ts), never as text.
 */
export type BoolExpr = Expr<boolean> | Condition;

/** Expression that produces a value of type `T` (or the literal). */
export type Expr<T> =
  | T
  | { readonly $field: string; readonly default?: Expr<T> }
  | { readonly $if: Condition; readonly then: Expr<T>; readonly else?: Expr<T> }
  | {
      readonly $switch: string;
      readonly cases: Readonly<Record<string, Expr<T>>>;
      readonly default?: Expr<T>;
    }
  /**
   * Inherited color (v4): the value that an ancestor's slot offers (`SlotTemplate.provide`) with
   * this name, the one from the nearest ancestor that offers it. Without an ancestor that offers
   * it, `default` applies (an expression); without `default`, the place's default.
   */
  | { readonly $provided: string; readonly default?: Expr<T> }
  /**
   * A token named by a field value (v4): the inner text expression gives a token name, looked up in the
   * applied libraries (the own one first, then the others in order, then `font-sans`/`font-mono`) among
   * those of the position's kind (a color or a font family). Without such a token, a text that is itself a
   * color or a family stack is used as is; otherwise `default` applies (an expression), and without it the
   * place's default. Only where a color or font-family `$token` is valid.
   */
  | { readonly $tokenNamed: Expr<string>; readonly default?: Expr<T> }
  /**
   * Text only (v4, decision 7 of #5100): the `placeholder` of the type's field `$placeholder`, only when the drawing is for
   * the editor's canvas (`drawingValues` with `placeholders: true`); every other drawing, and a field with none, gives `""`.
   */
  | { readonly $placeholder: string }
  /**
   * Color only (v4, decision 8 of #5100): a text color with a contrast of 4.5:1 or more over the color the inner expression
   * gives, keeping its hue (`inkOn`); an input that is not a `#RRGGBB` gives the ink for `#FFFFFF`.
   */
  | { readonly $inkOn: Expr<string> }
  /** Text only: concatenates the parts (numbers become text). */
  | { readonly $concat: readonly Expr<string | number>[] }
  /**
   * Text only (v4): the rows of a `table` field joined into one text. `template` is evaluated per row with the row scope
   * (the row's columns, which shadow a type field of the same name, and `$index`), read as a `$concat` part; the parts
   * are joined by `separator` (literal text, default none) in the table's order. An empty table or an empty result is
   * no value, so the position's default applies. Valid wherever `$concat` is, except in an `image` `src`; not inside
   * another `$join` nor in a `polyline`'s `x`/`y`. Inside a `repeat`'s `template` it reads the current row's sub-table.
   */
  | {
      readonly $join: {
        readonly field: string;
        readonly template: Expr<string | number>;
        readonly separator?: string;
      };
    }
  /**
   * Number only (v4, decision 25 of #5128): the sum of `template` over the rows of a `table` field. `template` is
   * evaluated per row with the row scope of `$join` (the row's columns, then the enclosing rows', then the type's
   * fields; `$index`) and a value that is not a finite number adds 0; an empty table gives 0. `range`: `all` (default)
   * sums every row; `before` and `through` are the running sum of the enclosing `repeat` over the same `field`: the
   * rows below the current `$index`, or up to it (outside such a `repeat` it is an error). Not inside another `$sum`'s
   * nor a `$join`'s `template`. The `field` is cited, so the drawing redraws when a row changes.
   */
  | {
      readonly $sum: {
        readonly field: string;
        readonly template: Expr<number | string>;
        readonly range?: 'all' | 'before' | 'through';
        /** Written by the `repeat` expansion (never in a file): the scoped `$index` of the row a running sum reads. */
        readonly at?: string;
      };
    }
  /**
   * Number only (v4): arithmetic, trigonometric (`$sin`/`$cos` in degrees) and logarithmic (`$ln`, `$log`) operations. An
   * operand without a value (empty, non-numeric text, division by zero) makes the operation
   * produce no value.
   */
  | { readonly $add: readonly Expr<number>[] }
  | { readonly $sub: readonly [Expr<number>, Expr<number>] }
  | { readonly $mul: readonly Expr<number>[] }
  | { readonly $div: readonly [Expr<number>, Expr<number>] }
  | { readonly $mod: readonly [Expr<number>, Expr<number>] }
  | { readonly $round: Expr<number> }
  | { readonly $floor: Expr<number> }
  | { readonly $ceil: Expr<number> }
  | { readonly $abs: Expr<number> }
  | { readonly $min: readonly Expr<number>[] }
  | { readonly $max: readonly Expr<number>[] }
  | { readonly $clamp: readonly [Expr<number>, Expr<number>, Expr<number>] }
  | { readonly $sin: Expr<number> }
  | { readonly $cos: Expr<number> }
  | { readonly $ln: Expr<number> }
  | { readonly $log: readonly [Expr<number>, Expr<number>] }
  /**
   * Text operations (v4, TX1 of #3288). A character is a grapheme cluster ("e" + U+0301, a family emoji and a flag
   * are one each; code points where `Intl.Segmenter` does not exist). The text operand is read as a `$concat` part:
   * a number becomes its text, an empty field or a table value is empty text. An index is its integer part, a
   * negative one counts from the end (`-1` is the last character); an index with no value makes the operation
   * produce no value. The five text-valued operations give no value for an empty result (the spot's default
   * applies); `$length` always gives a number (empty text is 0). An older app or MCP refuses these keys as unknown.
   */
  /** `$length`: the number of characters of the text (a number: valid where `$rows` is). */
  | { readonly $length: Expr<string | number> }
  /** `$charAt`: the character at the index (no value out of range). */
  | { readonly $charAt: readonly [Expr<string | number>, Expr<number>] }
  /** `$slice`: the substring from `start` to `end` (JS `slice` over the characters; without `end`, to the end). */
  | {
      readonly $slice:
        | readonly [Expr<string | number>, Expr<number>]
        | readonly [Expr<string | number>, Expr<number>, Expr<number>];
    }
  /** `$upper`, `$lower`: the whole text in the plain Unicode case mapping, no locale (`"ß"` becomes `"SS"`). */
  | { readonly $upper: Expr<string | number> }
  | { readonly $lower: Expr<string | number> }
  /** `$trim`: the text without the Unicode whitespace at both ends (only spaces gives no value). */
  | { readonly $trim: Expr<string | number> }
  /** Number of rows of the `table` field (v4; with no rows, 0). */
  | { readonly $rows: string }
  /** Width or height of the instance in image px (v4; in the drawing proof and in `hug`, `size`). */
  | { readonly $size: 'width' | 'height' }
  /**
   * Number of measured lines of the `text` node of the given name (v4; at most `maxLines`, empty
   * text = 0).
   * The engine lays out in two passes when the template uses `$lines` (decision 8 of #898).
   */
  | { readonly $lines: string }
  /**
   * Named value of the specialization, in the drawing's mode (v4; see `tokens.ts`). In a color
   * position,
   * `alpha` (0 to 1, literal or number `$token`) multiplies the color's alpha, and `over` (name of
   * a color token or literal color) composes the result over that color, which makes it opaque.
   */
  | {
      readonly $token: string;
      readonly alpha?: number | { readonly $token: string };
      readonly over?: string;
    };

// ---------------------------------------------------------------------------------------
// Style
// ---------------------------------------------------------------------------------------

/** CSS color (`#rrggbb`, `#rrggbbaa`, `rgba(...)`) or `"none"`. */
export type Color = string;

/** A gradient stop: `offset` from 0 to 1 and a color (an expression is accepted). */
export interface GradientStopSpec {
  readonly offset: number;
  readonly color: Expr<Color>;
}

/** Linear gradient. */
export interface LinearGradientSpec {
  readonly type: 'linear';
  /** Angle in degrees (0 = left to right, 90 = top to bottom). */
  readonly angle: number;
  readonly stops: readonly GradientStopSpec[];
}

/** Radial gradient (v4): always a circle, from the center out to `radius`. */
export interface RadialGradientSpec {
  readonly type: 'radial';
  /** Fractions of the node's box, each from 0 to 1 (default `[0.5, 0.5]`). */
  readonly center?: readonly [number, number];
  /** Radius in px, greater than 0 (default: half the smaller side of the box). */
  readonly radius?: number;
  readonly stops: readonly GradientStopSpec[];
}

/** Angular (sweep) gradient (v4): the stops cover the full turn, clockwise from `angle`. */
export interface AngularGradientSpec {
  readonly type: 'angular';
  /** Fractions of the node's box, each from 0 to 1 (default `[0.5, 0.5]`). */
  readonly center?: readonly [number, number];
  /** Start angle in degrees, with the linear convention (0 = right, growing clockwise; default 0). */
  readonly angle?: number;
  readonly stops: readonly GradientStopSpec[];
}

export type GradientSpec = LinearGradientSpec | RadialGradientSpec | AngularGradientSpec;

export type FillSpec = Color | GradientSpec;

export interface StrokeSpec {
  readonly color: Expr<Color>;
  readonly width?: Expr<number>;
  readonly align?: 'inside' | 'center' | 'outside';
  /**
   * Dashing: list of numbers ≥ 0. In v4 it accepts an expression (`$switch`/`$if`/`$field` that
   * return the list) and a number `$token` in each item; an invalid resolved value gives the
   * warning `invalid value in stroke.dash` and no dashing.
   */
  readonly dash?: Expr<readonly (number | { readonly $token: string })[]>;
  /**
   * Offset of the stroke from the shape (v4, px ≥ 0, on `frame`, `rect` and `ellipse`): the stroke
   * is drawn on the outline of the shape grown by `offset` on each side (like CSS's
   * `outline-offset`) and `align` is relative to that outline.
   */
  readonly offset?: number | { readonly $token: string };
  /** Stroke end (v4); the default is `butt`. */
  readonly cap?: Expr<'butt' | 'round' | 'square'>;
  /** Stroke corner (v4); the default is `miter`. */
  readonly join?: Expr<'miter' | 'round' | 'bevel'>;
  /** Only these sides have a stroke (v4, on `frame` and `rect`); absent = all four. */
  readonly sides?: Expr<readonly StrokeSide[]>;
  /**
   * The radius of the outline the stroke is drawn on (v4, on `frame` and `rect`): the same forms
   * as the node's `cornerRadius`. It replaces "the node's radius plus `offset`", and `align` is
   * relative to it: an inside stroke has `cornerRadius` outside and `cornerRadius - width` inside.
   * It applies to the whole outline, to `sides` and to `gap`; the fill, the clip and the shadows
   * keep the node's radius.
   */
  readonly cornerRadius?: Expr<number | readonly [Radius, Radius, Radius, Radius]>;
  /**
   * Stroke width (v4, literal): `true` (default) scales with the zoom; `false` keeps the width
   * in screen pixels, at any zoom.
   */
  readonly scale?: boolean;
  /**
   * Gap in the outline (v4, on `frame` and `rect`, without `sides`): the side that the box of the
   * node `node` (the first with that name in the template) crosses is interrupted over the span it
   * covers, plus `padding` (px, default 0) on each side: the cut in the `OutlinedTextField` outline.
   */
  readonly gap?: StrokeGapSpec;
}

export interface StrokeGapSpec {
  readonly node: string;
  readonly padding?: Expr<number>;
}

export type StrokeSide = 'top' | 'right' | 'bottom' | 'left';
export const STROKE_SIDES: readonly StrokeSide[] = ['top', 'right', 'bottom', 'left'];

/** A corner radius: number ≥ 0 or, in v4, number `$token` or an expression that gives a number. */
type Radius = Expr<number> | { readonly $token: string };

/** A shadow measure: a number or, in v4, a number `$token` or an expression that gives a number. */
type ShadowNumber = Expr<number> | { readonly $token: string };

export interface ShadowSpec {
  /**
   * The name of a composite token (`{ "$token": "elevation-1" }`) whose `color`, `x`, `y`, `blur` and
   * `spread` fill the keys this shadow leaves out (formatVersion 4). The token is replaced before
   * drawing, so the resolved shadow has no `$token` and always has `color`.
   */
  readonly $token?: string;
  readonly color: Expr<Color>;
  /** In v4 each measure also accepts a number `$token` or an expression. */
  readonly x?: ShadowNumber;
  readonly y?: ShadowNumber;
  readonly blur?: ShadowNumber;
  /** Grows (or, if negative, shrinks) the shadow's shape on each side (v4, px; literal, `$token` or expression). */
  readonly spread?: ShadowNumber;
  /** CSS `inset` (v4): drawn inside the shape; only on `frame`, `rect` and `ellipse`. Literal boolean. */
  readonly inner?: boolean;
}

export interface FontSpec {
  /**
   * The name of a composite token (`{ "$token": "title" }`) whose `family`, `size`, `weight`,
   * `lineHeight` and `letterSpacing` fill the keys this font leaves out; the keys written next to it
   * win (formatVersion 4). The token is replaced before drawing.
   */
  readonly $token?: string;
  readonly family?: Expr<string>;
  readonly size?: Expr<number>;
  /** 100..900. */
  readonly weight?: Expr<number>;
  readonly italic?: BoolExpr;
  /** Multiple of the size (1.2) or px when > 3. */
  readonly lineHeight?: Expr<number>;
  /** px, or (v4) a percentage of the size as text (`"2%"`, `"-1.5%"`). */
  readonly letterSpacing?: Expr<number | string>;
  /**
   * `justify` (v4): the text fills the box's width, and the last line of each paragraph stays on
   * the left. `start` (the default) and `end` (v4) follow the reading direction: `left`/`right` in
   * `ltr`, `right`/`left` in `rtl`; `left` and `right` remain physical.
   */
  readonly align?: Expr<'left' | 'center' | 'right' | 'justify' | 'start' | 'end'>;
  /** `cap-middle` centers by the capital letter's height (formatVersion 4 only). */
  readonly verticalAlign?: Expr<'top' | 'middle' | 'bottom' | 'cap-middle'>;
  readonly decoration?: Expr<'none' | 'underline' | 'line-through'>;
  /**
   * How the `decoration` line is drawn, like CSS `text-decoration-style`: `solid` (the default),
   * `dotted` or `dashed`. It has no effect without a `decoration` (or with `none`). A run takes
   * this one unless it declares its own. formatVersion 4 only.
   */
  readonly decorationStyle?: Expr<'solid' | 'dotted' | 'dashed'>;
  /** `word` (default) wraps by word; `none` is one line per paragraph. formatVersion 4 only. */
  readonly wrap?: Expr<'word' | 'none'>;
  /** Text that does not fit ends in `…` (width with `wrap: none`; height with `maxLines`). v4. */
  readonly ellipsis?: BoolExpr;
  /** Maximum lines (integer ≥ 1); the last takes the `…` (with `ellipsis`) or is cut. v4 only. */
  readonly maxLines?: Expr<number>;
  /**
   * `shrink` takes the first size of `size`, then `fitSizes`, that fits the text's width (no line
   * wider than the box and, with `maxLines`, within it); `none` (the default) keeps `size`.
   * A literal `shrink` does not combine with `runs`. formatVersion 4 only.
   */
  readonly fit?: Expr<'none' | 'shrink'>;
  /**
   * The sizes `fit: "shrink"` may take after `size`, from the largest to the smallest (1 to 8
   * items: a number greater than 0, or a number expression). No effect without `fit: "shrink"`.
   * formatVersion 4 only.
   */
  readonly fitSizes?: readonly Expr<number>[];
}

// ---------------------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------------------

/**
 * The intrinsic measure (v4, decision 17 of #1078): `"min-content"` is the largest unbreakable
 * piece (text: the widest word) and `"max-content"` the size without wrapping (text: the widest
 * line).
 */
export type IntrinsicSize = 'min-content' | 'max-content';

/**
 * Size of a node on one axis: fixed px, `"fill"` (takes what is left in the parent; in
 * `row`/`column` splits it with the other `fill`s), `"hug"` (from the content: measured text, or
 * children), a fraction of the parent (`"50%"`) or, in v4, `"min-content"`/`"max-content"`
 * (`IntrinsicSize`). `"fill-max"` (v5) takes the whole space the parent passes in children order, never as a
 * weight; off a `row`/`column` main axis it equals `fill`.
 */
export type SizeSpec =
  number | 'fill' | 'fill-max' | 'hug' | IntrinsicSize | `${number}%`;

/**
 * Anchors in the parent with `layout: none`: distance from the edge, like a design tool's constraints. In
 * `formatVersion` 4 each value can be an expression; one that produces no number counts as an
 * absent anchor.
 */
export interface Anchors {
  readonly left?: Expr<number>;
  readonly right?: Expr<number>;
  /**
   * Logical (v4), on the horizontal axis: `start` is the edge where reading begins (left in `ltr`,
   * right in `rtl`) and `end` the opposite. `start` does not combine with `left`, nor `end` with
   * `right`.
   */
  readonly start?: Expr<number>;
  readonly end?: Expr<number>;
  readonly top?: Expr<number>;
  readonly bottom?: Expr<number>;
  /** Centers on the axis (ignores left/right or top/bottom). */
  readonly centerX?: BoolExpr;
  readonly centerY?: BoolExpr;
}

/** Layout type of a frame or slot. */
export type LayoutType = 'none' | 'row' | 'column' | 'grid';
export type LayoutAlign = 'start' | 'center' | 'end' | 'stretch' | 'baseline';
export type LayoutJustify =
  | 'start'
  | 'center'
  | 'end'
  | 'space-between'
  | 'space-around'
  | 'space-evenly'
  | 'stretch';
/** Row wrapping (v4): `none` (default), `wrap` or `wrap-reverse`, like CSS's `flex-wrap`. */
export type LayoutWrap = 'none' | 'wrap' | 'wrap-reverse';

/**
 * Layout of the children. In `formatVersion` 4, `type`, `align` and `justify` accept an expression
 * (the resolved value is checked at drawing: outside the set, it falls back to the default with
 * the warning `invalid value in layout.<key>: <value>`); with a literal `type` `"none"` only
 * `type`, `align` (vertical axis) and `justify` (horizontal axis) apply, with `start` (default),
 * `center`, `end` and `stretch` (v4): they align the children without an anchor on that axis; the
 * child's anchor wins. `justify: "stretch"` only applies in `none`; in `row`/`column` it is invalid.
 */
export interface LayoutSpec {
  readonly type: Expr<LayoutType>;
  readonly gap?: Expr<number>;
  /**
   * One value, [vertical, horizontal] or [top, right, bottom, left]; each item of a list is a
   * number or (v4) a number expression.
   */
  readonly padding?: Expr<
    | number
    | readonly [Expr<number>, Expr<number>]
    | readonly [Expr<number>, Expr<number>, Expr<number>, Expr<number>]
  >;
  /**
   * On the cross axis. `baseline` (v4, only in `row`): the children align by the first baseline,
   * like Compose's `alignByBaseline` and CSS's `align-items: baseline`.
   */
  readonly align?: Expr<LayoutAlign>;
  /** On the main axis (`space-around` and `space-evenly` only in v4). */
  readonly justify?: Expr<LayoutJustify>;
  /**
   * The children in reverse order on the main axis and `start` becomes the end, like CSS's
   * `row-reverse`/`column-reverse` (v4; boolean or expression; default `false`).
   */
  readonly reverse?: BoolExpr;
  /**
   * Row wrapping (v4; only in `row`/`column`): with `wrap` or `wrap-reverse`, a child that does not
   * fit in what is left of the main axis goes to the next line, like CSS's `flex-wrap` (Compose's
   * `FlowRow`/`FlowColumn`). `wrap-reverse` stacks the lines in the opposite direction of the
   * cross axis. Default `none`.
   */
  readonly wrap?: Expr<LayoutWrap>;
  /** Space between the lines, in px (v4; only with `wrap`; default 0). `gap` is within a line. */
  readonly lineGap?: Expr<number>;
  /** Children per line, at most (v4; only with `wrap`; integer ≥ 1; Compose's `maxItemsInEachRow`). */
  readonly maxPerLine?: Expr<number>;
  /** Lines, at most (v4; only with `wrap`; integer ≥ 1): children beyond the last are not drawn. */
  readonly maxLines?: Expr<number>;
  /**
   * The size every child gets on the main axis of a slot (v4; only on a `row`/`column` slot, not with `wrap`):
   * `"fill"` (the slot's inner extent, the box less the padding), a number of px, or an expression that gives one of
   * them. It beats each child's own `sizing`, `weight`, `fill`, floors and caps on that axis, as a pager's page size;
   * the overflow is intended (cut by `clip`). A `hug` slot has no extent for `"fill"`: each child keeps its own size.
   */
  readonly itemSize?: Expr<'fill' | number>;
  /**
   * The slot scrolls along its main axis (v4; on a `row`, `column` or `grid` slot; decision 21 of #5441): a literal
   * boolean or, from version 8, a boolean expression over the instance's fields (`false` by default). A `row` its width, a `column` its height, a `grid` the lines' axis. On that axis only, a `fill` child is
   * its content size (as `hug`), a root `weight` shares nothing and the content may pass the box with no overflow
   * warning; `itemSize` still sets each page's size. `false` is the same as no key. A lazy list's slot.
   */
  readonly scroll?: BoolExpr;
  /**
   * Grid (`type: "grid"`, v4; exactly one of the four tracks, numbers or expression): `columns`
   * (integer ≥ 1) is Compose's `GridCells.Fixed` and CSS's `repeat(n, 1fr)`, or a list of 1 to 24
   * tracks (px, `"<n>fr"` or `"hug"`), CSS's `grid-template-columns`; `minColumnWidth`
   * (> 0) is `GridCells.Adaptive` and `repeat(auto-fit, minmax(x, 1fr))`; `rows` and `minRowHeight`
   * the same on the horizontal grid (which fills columns, `LazyHorizontalGrid`). `gap` stays between
   * the tracks and `lineGap` between the flow lines.
   */
  readonly columns?: Expr<number | TrackList>;
  readonly minColumnWidth?: Expr<number>;
  readonly rows?: Expr<number | TrackList>;
  readonly minRowHeight?: Expr<number>;
  /**
   * Fixed-size tracks (`formatVersion` 5, decision 23 of #5491; a fifth and sixth track key under the "exactly one" rule):
   * `columnWidth` (> 0) gives `max(1, floor((content + gap) / (size + gap)))` columns of exactly that size, Compose's
   * `GridCells.FixedSize` and CSS's `repeat(auto-fill, <n>px)`; `rowHeight` the same on the horizontal grid.
   */
  readonly columnWidth?: Expr<number>;
  readonly rowHeight?: Expr<number>;
  /**
   * The leftover of the tracks' axis, between and around the tracks (v5; `grid` only; default `start`): CSS's
   * `justify-content`. It applies to fixed-size tracks and to a track list with no `fr` track.
   */
  readonly justifyTracks?: Expr<LayoutJustify>;
  /**
   * The leftover of the cross axis, between and around the flow lines (v5; with `wrap` only; default
   * `start`): CSS's `align-content`, `FlowRow(verticalArrangement = …)`.
   */
  readonly alignLines?: Expr<LayoutJustify>;
  /** The flow lines in reverse order, the children keeping their order within a line (v5; `grid` only). */
  readonly reverseLines?: BoolExpr;
}

/** The tracks of a grid (v4): px (a number ≥ 0), `"<n>fr"` (n > 0) or `"hug"`; 1 to 24 of them. */
export type TrackList = readonly (number | string)[];

// ---------------------------------------------------------------------------------------
// Template nodes
// ---------------------------------------------------------------------------------------

/** The 16 CSS `mix-blend-mode` values `blendMode` takes (`normal` is the default). */
export const BLEND_MODES = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
] as const;

export type BlendMode = (typeof BLEND_MODES)[number];

/** The sides `ignorePadding` takes: `start`/`end` are logical (they follow the node's effective direction). */
export const IGNORED_SIDES = ['start', 'end', 'top', 'bottom'] as const;

export type IgnoredSide = (typeof IGNORED_SIDES)[number];

/** The `filter` of a node: only `grayscale` (0 to 1, the CSS `grayscale()` amount). */
export interface FilterSpec {
  readonly grayscale?: Expr<number>;
}

/** The `action` of a node: the address it opens (see `TemplateNodeBase.action`). */
export interface NodeAction {
  readonly open: Expr<string>;
}

interface TemplateNodeBase {
  /** Name of the node (appears in the tree and on hover); optional. */
  readonly name?: string;
  readonly visible?: BoolExpr;
  readonly opacity?: Expr<number>;
  /**
   * `formatVersion` 4: rotates the node (and a frame's children, with its `clip`) in degrees,
   * clockwise, around the center of the box. It is drawing only, like CSS's `transform`: it does
   * not change layout, measure, `hug` or the node's box. Not valid on the root. Without a value,
   * or 0, it does not rotate.
   */
  readonly rotation?: Expr<number>;
  /**
   * `formatVersion` 4: scales the node (and a frame's children, stroke, shadow and `clip`)
   * uniformly around the center of the box, a number ≥ 0 (expression or number `$token`). Drawing
   * only, like `rotation`: layout, measurement, `hug` and the node's box do not change. Valid on
   * the root. Without a value, or 1, it does not scale; 0 draws nothing.
   */
  readonly scale?: Expr<number>;
  /**
   * `formatVersion` 4: filters the node's drawing and its children's (drawing only). Valid on
   * the root.
   */
  readonly filter?: FilterSpec;
  /**
   * `formatVersion` 4: mixes the node's shapes with what the component drawings of the same space already
   * painted under them, like CSS `mix-blend-mode` (one of `BLEND_MODES`, a literal or an expression;
   * `normal` is the default). Each shape of the subtree blends on its own (pass-through): the nearest node,
   * self or ancestor, whose mode is not `normal` decides. It never mixes with the container's image or
   * background color. Drawing only, valid on the root: layout, measurement, `hug`, anchors and warnings do
   * not change.
   */
  readonly blendMode?: Expr<BlendMode>;
  /**
   * `formatVersion` 4: draws the node (and its subtree) above the child markings of the same
   * container, in a second pass, instead of in its place in the drawing. A literal boolean, not
   * valid on the root. Drawing order only: the layout, the measurement, `hug`, the anchors, the
   * slots and the warnings do not change. It has no effect in a component with `screen` nor inside
   * a `component` node, which have no child markings.
   */
  readonly overlay?: boolean;
  /**
   * `formatVersion` 4 (RN4 of #4150): makes the node a link, `{ open: <text expression> }` with only `open`. The
   * address is live when it is an absolute `http(s)://` one or a `mapping://` reference; an empty value is no
   * link, any other text is no link with the warning `invalid value in action.open`, and a literal that is not
   * a link is a validation error. It opens only from the app canvas (the selected marking) and the viewer
   * (`onLink`); the layout, the measurement and the drawing do not change. Not valid on a `repeat`.
   */
  readonly action?: NodeAction;
  /**
   * `formatVersion` 4: pins the reading direction of the subtree (literal `ltr` or `rtl`), instead
   * of following the container's: a phone number, a snippet of code. The node is placed by its
   * parent in the parent's direction; what is inside the node follows the one it pins.
   */
  readonly direction?: Direction;
  /** Size on the axis; accepts an expression in `formatVersion` 4 (invalid: default plus warning). */
  readonly width?: Expr<SizeSpec>;
  readonly height?: Expr<SizeSpec>;
  /**
   * Size limits (px, `formatVersion` 4; accept an expression), applied after `fill`/`hug`/`%` and
   * before the instance's `minSize`. A `fill` that hits the `max` gives the leftover back to the
   * other `fill`s of the same parent, like flexbox.
   */
  readonly minWidth?: Expr<number>;
  readonly maxWidth?: Expr<number>;
  readonly minHeight?: Expr<number>;
  readonly maxHeight?: Expr<number>;
  /**
   * Tracks the node occupies in a `layout: grid` parent (v4; integer ≥ 1, expression; limited to
   * the number of tracks; default 1), like Compose's `GridItemSpan` and CSS's `grid-column: span n`.
   */
  readonly span?: Expr<number>;
  /**
   * Weight of the `fill` node on the main axis of a `row`/`column` parent (v4; number > 0,
   * expression; default 1): what is left is split in proportion to the weights, like Compose's
   * `Modifier.weight` and CSS's `flex-grow`.
   */
  readonly weight?: Expr<number>;
  /**
   * Whether a weighted node takes its whole share (`true`, the default) or only what it needs within it
   * (`false`; the leftover stays in the slot), like Compose's `Modifier.weight(w, fill)` (`formatVersion` 6;
   * boolean, expression). Only valid next to `weight`.
   */
  readonly weightFill?: Expr<boolean>;
  /**
   * `formatVersion` 4: `"intended"` says that the node may go past its parent's box on purpose (a
   * 48 px touch target in a 44 px bar). The "does not fit" checks of the parent are repeated without
   * the flagged children, so a flagged overflow is no `component-overflow` item while a sibling's
   * real one still is. Only the warning changes: layout, measurement, `hug`, `clip` and the drawing
   * stay as they are. Not valid on the root or on a `repeat` (the drawing belongs to its `template`).
   */
  readonly overflow?: 'intended';
  /**
   * `formatVersion` 4: `"absolute"` takes the node out of the flow of a `row`, `column` or `grid`
   * parent (CSS `position: absolute`): it takes no place on the main axis, no `gap`, no `fill`
   * share, no grid cell and no flow line, and the parent's `hug`, baseline and `justify` ignore it.
   * It is sized and placed like a child of a `none` frame of the parent's whole box (the padding does
   * not apply), by its `anchors`. In a `none` parent it changes nothing. Not valid on the root or on
   * a `repeat`'s `template` (the `repeat` itself takes it).
   */
  readonly position?: 'absolute';
  /**
   * `formatVersion` 4: a literal, non-empty list of distinct sides (`start`, `end`, `top`, `bottom`; `start` and
   * `end` follow the node's effective direction) of the parent's padding that the node does not respect when a
   * `row` or `column` parent lays it out. No expression. Not valid on the template root; valid on the root of a
   * `repeat`'s `template` (each row ignores the repeat layout's padding) and inherited by the `repeat`'s frame.
   * No effect in a `none` or `grid` parent or on an absolute child.
   */
  readonly ignorePadding?: readonly IgnoredSide[];
  /** Only with a `layout: none` parent, or on a `position: "absolute"` node. */
  readonly anchors?: Anchors;
  readonly fill?: Expr<FillSpec>;
  readonly stroke?: StrokeSpec;
  /** One shadow, or (v4) 1 to 4: the first sits on top, like CSS's `box-shadow`. */
  readonly shadow?: ShadowSpec | readonly ShadowSpec[];
  /** In v4 each item of the list also accepts a number `$token` or an expression. */
  readonly cornerRadius?: Expr<number | readonly [Radius, Radius, Radius, Radius]>;
}

/**
 * A clip path on a `frame` (`formatVersion` 4, stage #3436): SVG path data in `viewBox` units, scaled on each axis
 * to the frame's box (like the `path` node), that clips the frame's children. The frame's own fill, stroke and
 * shadow stay whole.
 */
export interface ClipPathTemplate {
  /** SVG path data, or a text expression (`$switch`, `$if`, `$concat`…). Empty data clips everything. */
  readonly d: Expr<string>;
  readonly viewBox: readonly [number, number];
  /** A literal (default `nonzero`). */
  readonly fillRule?: 'nonzero' | 'evenodd';
  /** Mirrors the path horizontally inside the box when the frame's direction is `rtl` (default `false`). */
  readonly mirror?: BoolExpr;
}

export interface FrameTemplate extends TemplateNodeBase {
  readonly type: 'frame';
  /** Clips the children to the box (default: only the root clips). Expression only in v4. */
  readonly clip?: BoolExpr;
  /** `formatVersion` 4: clips the children to an arbitrary path, as well as `clip` (the intersection). Drawing only. */
  readonly clipPath?: ClipPathTemplate;
  readonly layout?: LayoutSpec;
  readonly children?: readonly TemplateNode[];
  /**
   * `formatVersion` 4: blurs what is already drawn below the node, clipped to the node's outline, before
   * its fill, like CSS `backdrop-filter: blur(<n>px)` (`n` is the standard deviation). A number >= 0 in
   * component units: a literal, an expression or a number `$token`. Drawing only: no layout change and no
   * enlarged clip.
   */
  readonly backdropBlur?: Expr<number>;
  /**
   * Frame variables (v4, only in the written file): name → expression, used with
   * `{ "$var": "name" }` in this frame and in the descendants. `parseComponent` swaps the `$var`s
   * for the content and returns the frame **without** `let`: whoever uses the parsed component
   * (engine, raster, viewer, Catalog) never sees it (`variables.ts`).
   */
  readonly let?: Readonly<Record<string, unknown>>;
  /**
   * `formatVersion` 4: values that the frame offers to the inner drawing of every `component` node of its
   * subtree (nested ones included), by name, with the slot's shape: name → text or number expression,
   * resolved in the frame's own scope (the outer fields, tokens and mode; in a `repeat`'s `template`,
   * the row's columns and `$index`). The inner `$provided` reads them, and the nearest frame wins. It does not
   * reach the `$provided` of the frame's own template nodes, the child markings of a slot or a slot's `fallback`.
   */
  readonly provide?: Readonly<Record<string, Expr<string | number>>>;
  /**
   * `formatVersion` 4: pins the drawing mode of the frame and its subtree (the template root and a
   * `repeat`'s `template` frame included): axis name → literal entry name (no expressions).
   */
  readonly drawingMode?: Readonly<Record<string, string>>;
}

export interface RectTemplate extends TemplateNodeBase {
  readonly type: 'rect';
  /**
   * `formatVersion` 4: blurs what is already drawn below the node, clipped to the node's outline, before
   * its fill, like CSS `backdrop-filter: blur(<n>px)` (`n` is the standard deviation). A number >= 0 in
   * component units: a literal, an expression or a number `$token`. Drawing only: no layout change and no
   * enlarged clip.
   */
  readonly backdropBlur?: Expr<number>;
}

export interface EllipseTemplate extends TemplateNodeBase {
  readonly type: 'ellipse';
  /**
   * v4: an arc, like `drawArc` without the center. `startAngle` (degrees, default 0: points right,
   * grows clockwise, parametric) and `sweepAngle` (degrees; negative goes counterclockwise,
   * `|sweepAngle| ≥ 360` is the whole ellipse, 0 draws nothing). Without `sweepAngle` the ellipse
   * is whole. With it the engine emits a scene `path` (`arc.ts`).
   */
  readonly startAngle?: Expr<number>;
  readonly sweepAngle?: Expr<number>;
}

/**
 * A run of rich text (`runs`, `formatVersion` 4). The runs of a node break lines as ONE text only,
 * by word; each key accepts an expression and the `text` is evaluated like the node's `text`.
 * `weight`, `italic`, `family`, `size`, `decoration` and `decorationStyle` override those of the node's `font`, and
 * `color` the node's `color`; `lineHeight`, `letterSpacing`, `align`, `verticalAlign`, `wrap`,
 * `ellipsis` and `maxLines` remain the node's only. With `background`, the run becomes an inline
 * box (the "chip"): an unbreakable block with `padding` (a number for both axes or `[vertical,
 * horizontal]`) and corner `radius`. `padding` and `radius` without `background` have no effect.
 */
export interface TextRunText {
  readonly text: Expr<string | number>;
  readonly icon?: undefined;
  readonly weight?: Expr<number>;
  readonly italic?: BoolExpr;
  readonly color?: Expr<Color>;
  readonly decoration?: Expr<'none' | 'underline' | 'line-through'>;
  /** `solid` (default), `dotted` or `dashed`; overrides the node's `font.decorationStyle`. No effect without a `decoration`. */
  readonly decorationStyle?: Expr<'solid' | 'dotted' | 'dashed'>;
  readonly family?: Expr<string>;
  readonly size?: Expr<number>;
  /** Background color of the inline box (`none` = no box). */
  readonly background?: Expr<Color>;
  readonly radius?: Expr<number>;
  readonly padding?: Expr<number | readonly [Expr<number>, Expr<number>]>;
  /**
   * Moves the run up (positive) or down, for `sub` and `sup` (v4): px, or a signed percentage of
   * the run's size (`"33%"`). The drawing only: the measurement does not change.
   */
  readonly baselineShift?: Expr<number | string>;
  /**
   * Engine-internal, never written in a library (no format key): the face of a mention chip, set only by the
   * `markdown` item's expansion on a run whose `text` is the person's name (stage #4537).
   */
  readonly mention?: MentionRunFace;
}

/** The face of a mention chip run: the columns of a `$mentionFaces` row the chip draws. */
export interface MentionRunFace {
  readonly initials: string;
  readonly color: string;
  readonly person: string;
  readonly photo: string;
}

/**
 * An icon run (`{ "icon": "<name>" }`, v4): an icon of the library's set inside the line, an
 * unbreakable box centered on the line like the chip. `color` defaults to the node's `color`;
 * `size` is the icon's height in px (default: the node's font size) and the width is
 * `size × viewBox width / viewBox height`. Any other run key is not valid on it.
 */
export interface IconRunTemplate {
  readonly icon: Expr<string>;
  readonly text?: undefined;
  readonly color?: Expr<Color>;
  readonly size?: Expr<number>;
  /** As in the text run; a percentage is of the icon's `size`. */
  readonly baselineShift?: Expr<number | string>;
}

/** A run of rich text: a text run or an icon run. */
export type TextRunTemplate = TextRunText | IconRunTemplate;

/** The style keys of a text run: every key but `text` (the style objects of a `markdown` item). */
export type TextRunStyle = Omit<TextRunText, 'text' | 'icon'>;

/**
 * A `runs` item that holds restricted markdown (v4, the `markdown` run item): `{ "markdown": <text
 * expression> }` gives the runs of the text, parsed by `parseMarkdown` with the line breaks kept. Bold,
 * italic, code and a link label take the style of `strong`, `em`, `code` and `link`: the defaults are
 * `weight` 700, `italic` true, `family` `font-mono` and `decoration` `underline`, and what a style object
 * says (any text-run key but `text`, each literal or an expression) goes over them. A list item is a line
 * prefixed `• ` or `<n>. ` with two spaces of indent per level; headings, quotes and tables are plain lines
 * and a fenced code block is one `code` run per line; a link is its label (not clickable) and raw HTML is
 * text. The expansion (`expandRepeats`) replaces the item with the runs before the engine, which only sees
 * literal runs, so it mixes with fixed runs and with a runs table, and inside a `repeat` it reads the row.
 */
export interface MarkdownRunTemplate {
  readonly markdown: Expr<string | number>;
  readonly strong?: TextRunStyle;
  readonly em?: TextRunStyle;
  readonly code?: TextRunStyle;
  readonly link?: TextRunStyle;
}

/** The style objects of a `markdown` item, in the order the parser and the schema list them. */
export const MARKDOWN_STYLE_KEYS = ['strong', 'em', 'code', 'link'] as const;

/** A tag of an inline format as the drawing reads it (the shape `inlineFormats` declares: `src/model/inlineFormats.ts`). */
export interface InlineTag {
  readonly style?: Readonly<Record<string, unknown>>;
  readonly before?: unknown;
  readonly after?: unknown;
  readonly hide?: true;
  readonly icon?: Readonly<Record<string, unknown>>;
}

/** An inline text format as the drawing reads it, attached to a component by the catalog (`resolvedInlineFormats`). */
export interface InlineFormat {
  readonly id: string;
  readonly delimiters?: readonly [string, string];
  readonly entities?: boolean;
  readonly tags: Readonly<Record<string, InlineTag>>;
}

/**
 * A `runs` item that holds marked-up text (v4, the `markup` run item): `{ "markup": <text expression>, "format":
 * "<id>" }` reads the text through the inline format `<id>` of the specialization (`inlineFormats`) and gives the
 * runs its tags stand for: a style for the content, an inline icon or literal text. `format` is a literal id. The
 * expansion (`expandRepeats`) replaces the item with the runs before the engine, which only sees literal runs, so
 * it mixes with fixed runs, a runs table and a `markdown` item, and inside a `repeat` it reads the row. It is not a
 * run: a runs table's `template` cannot be one.
 */
export interface MarkupRunTemplate {
  readonly markup: Expr<string | number>;
  readonly format: string;
}

/**
 * A `runs` item that comes from a `table` field of the type (v4): `{ "field", "template" }` gives
 * one run per row, between the fixed runs, with the words of the `repeat` node. The `template` is
 * ONE run (text or icon) that reads the row's columns with `$field`, `$index` being the row's
 * index, or a `$switch` / `$if` that picks that run per row (`RunsTableSwitch`, `RunsTableIf`: their
 * results are runs, one level only). The expansion (`expandRepeats`) replaces the item with the
 * rows' runs before the engine, which only sees literal runs. It does not combine with `count`,
 * and it is not valid inside the `template` of a `repeat`.
 */
export interface RunsTableTemplate {
  readonly field: string;
  readonly template: TextRunTemplate | RunsTableSwitch | RunsTableIf;
}

/**
 * The `template` of a runs table that picks its run per row by a column (or a field of the type):
 * the case named by the value, else `default`; with neither, the row gives no run.
 */
export interface RunsTableSwitch {
  readonly $switch: string;
  readonly cases: Readonly<Record<string, TextRunTemplate>>;
  readonly default?: TextRunTemplate;
}

/** The `template` of a runs table that picks its run per row by a condition: `then`, else `else`; with neither, no run. */
export interface RunsTableIf {
  readonly $if: Condition;
  readonly then: TextRunTemplate;
  readonly else?: TextRunTemplate;
}

/** A run of a runs table's `template`, with its path inside the item (`template`, `template.cases.<k>`, `template.default`, `template.then`, `template.else`). */
export interface RunsTableBranch {
  readonly path: string;
  readonly run: unknown;
}

/**
 * The runs of a runs table item's `template` as the JSON has them: the single run, or each result
 * of a `$switch` (`cases`, `default`) or `$if` (`then`, `else`). Whatever is there is returned, valid
 * or not (the parser checks each one).
 */
export function runsTableBranches(template: unknown): RunsTableBranch[] {
  return isBranchingTemplate(template)
    ? branchResults(template)
    : [{ path: 'template', run: template }];
}

/**
 * The runs an item of `runs` stands for, each with its path: the run itself (`at`), or, for a runs
 * table, every run of its `template` (`at.template`, `at.template.cases.<k>`, …).
 */
export function runItemRuns(item: unknown, at: string): { run: unknown; at: string }[] {
  // A `markdown` item carries its runs' styles: each style object is checked like a run's keys.
  if (isMarkdownItem(item))
    return MARKDOWN_STYLE_KEYS.filter((key) => key in item).map((key) => ({
      run: item[key],
      at: `${at}.${key}`,
    }));
  // A `markup` item holds no run: the icons of its tags are the format's (`inlineFormats`), checked there.
  if (isMarkupItem(item)) return [];
  if (!isRunsTable(item)) return [{ run: item, at }];
  return runsTableBranches(item.template).map((branch) => ({
    run: branch.run,
    at: `${at}.${branch.path}`,
  }));
}

/** Is the runs table `template` a `$switch` or a `$if` (and not a run)? */
export function isBranchingTemplate(
  template: unknown,
): template is Record<string, unknown> {
  return (
    typeof template === 'object' &&
    template !== null &&
    !Array.isArray(template) &&
    ('$switch' in template || '$if' in template)
  );
}

/** The results of a branching `template`: each case, then `default`, `then` and `else` when present. */
function branchResults(template: Record<string, unknown>): RunsTableBranch[] {
  const cases = template.cases;
  const fromCases =
    typeof cases === 'object' && cases !== null && !Array.isArray(cases)
      ? Object.entries(cases).map(([key, run]) => ({
          path: `template.cases.${key}`,
          run,
        }))
      : [];
  const named = (['default', 'then', 'else'] as const)
    .filter((key) => key in template)
    .map((key) => ({ path: `template.${key}`, run: template[key] }));
  return [...fromCases, ...named];
}

/** An item of `runs`: a run, a runs table (`field` + `template`), a `markdown` item or a `markup` item. */
export type TextRunItem =
  TextRunTemplate | RunsTableTemplate | MarkdownRunTemplate | MarkupRunTemplate;

/**
 * Does the value under this key hold rows items: the list of a text node's `runs` (where the runs tables live) or
 * the body of a `$join` or a `$sum` (`{ field, template, … }`, the same shape as a runs table)?
 */
export function isRunsKey(node: Record<string, unknown>, key: string): boolean {
  return (node.type === 'text' && key === 'runs') || key === '$join' || key === '$sum';
}

/**
 * A node that reads the rows of a `table` field: a `repeat`, a `polyline`, a runs table as an
 * item of `runs` or the body of a `$join`. Its `field` is cited; the keys of `rowScopeKeys` read the row's columns.
 */
export function isRowsNode(node: Record<string, unknown>, runsItem: boolean): boolean {
  return (
    node.type === 'repeat' || node.type === 'polyline' || (runsItem && isRunsTable(node))
  );
}

/** The keys of a rows node whose expressions are evaluated per row: the `template` (`repeat`, runs table) or the `x` and `y` of a `polyline`. */
export function rowScopeKeys(node: Record<string, unknown>): readonly string[] {
  return node.type === 'polyline' ? ['x', 'y'] : ['template'];
}

/** Is the `runs` item a `markdown` item (`{ markdown, strong?, em?, code?, link? }`)? */
export function isMarkdownItem(item: unknown): item is MarkdownRunTemplate {
  return (
    typeof item === 'object' &&
    item !== null &&
    !Array.isArray(item) &&
    'markdown' in item
  );
}

/** Is the `runs` item a `markup` item (`{ markup, format }`)? */
export function isMarkupItem(item: unknown): item is MarkupRunTemplate {
  return (
    typeof item === 'object' && item !== null && !Array.isArray(item) && 'markup' in item
  );
}

/** Is the `runs` item a runs table (`{ field, template }`) and not a run? */
export function isRunsTable(item: unknown): item is RunsTableTemplate {
  return (
    typeof item === 'object' &&
    item !== null &&
    !Array.isArray(item) &&
    ('field' in item || 'template' in item) &&
    !('type' in item) &&
    !('text' in item) &&
    !('icon' in item)
  );
}

/**
 * Text of the node: `text` (a single style) **or** `runs` (runs with their own style, only in
 * `formatVersion` 4); both together are not valid, and one of them is required.
 */
export interface TextTemplate extends TemplateNodeBase {
  readonly type: 'text';
  readonly text?: Expr<string | number>;
  readonly runs?: readonly TextRunItem[];
  readonly font?: FontSpec;
  /** Text color (the node's `fill`). Default: `#000000`. */
  readonly color?: Expr<Color>;
  /**
   * Distances from the baseline (v4), like Compose's `Modifier.paddingFromBaseline(top, bottom)`
   * (px ≥ 0): `top` from the top of the node's box to the first baseline; `bottom`, from the last
   * baseline to the bottom of the box.
   */
  readonly baselinePadding?: BaselinePadding;
  /**
   * Scope of a `repeat` row (`$r0_1`), placed by the expansion on the node whose line count a
   * `$lines` of the same row cites; it never comes from the file (the parser refuses the key).
   */
  readonly linesScope?: string;
}

export interface BaselinePadding {
  readonly top?: Expr<number>;
  readonly bottom?: Expr<number>;
}

export interface PathTemplate extends TemplateNodeBase {
  readonly type: 'path';
  /** SVG data, drawn in a `viewBox` box and scaled to the node's box. */
  readonly d: Expr<string>;
  readonly viewBox: readonly [number, number];
  readonly fillRule?: 'nonzero' | 'evenodd';
  /** Mirrors the drawing horizontally when the node's direction is `rtl` (v4; default `false`). */
  readonly mirror?: BoolExpr;
}

/**
 * A line and an area drawn from the rows of a `table` field (`formatVersion` 4): `field` is the
 * literal key of the type's `table` field, and `x` and `y` are numbers read **per row** (the row's
 * columns, which shadow a type field of the same name, and `{ "$field": "$index" }`, like inside a
 * `repeat`'s `template`). Without `x`, `x` is the row's index. The points follow the table's
 * order; a row without a number in `x` or `y` is a gap. They are mapped to the node's box by a
 * range: `xMin`, `xMax`, `yMin` and `yMax` (numbers in the instance's scope) or, without one, the
 * minimum or maximum of the valid points. The node becomes a scene `group` with the area (`fill`,
 * closed down to the bottom edge of the box) and the line (`stroke`). `width` and `height`
 * default to `fill`; `hug` and the intrinsic measures are refused (the layout never depends on the
 * data). Inside a `repeat`'s `template` it reads the current row's sub-table.
 */
export interface PolylineTemplate extends TemplateNodeBase {
  readonly type: 'polyline';
  /** Key of the type's `table` field whose rows are the points (literal text). */
  readonly field: string;
  /** Number per row (decision 8 of #3436); without it, the row's index. */
  readonly x?: Expr<number>;
  /** Number per row. */
  readonly y: Expr<number>;
  readonly xMin?: Expr<number>;
  readonly xMax?: Expr<number>;
  readonly yMin?: Expr<number>;
  readonly yMax?: Expr<number>;
  /**
   * `"own"` (the default): the undeclared bounds come from this polyline's points. `"shared"`, inside a `repeat`'s
   * `template`: from the points of every row of the nearest enclosing `repeat` (stage #4134). A literal, never an
   * expression; outside a `repeat` it draws as `"own"`.
   */
  readonly range?: 'own' | 'shared';
  /** `"linear"` (the default): straight segments; `"smooth"`: the monotone cubic in x (decision 12 of #3436). */
  readonly curve?: Expr<'linear' | 'smooth'>;
  /** Mirrors the drawing horizontally when the node's direction is `rtl` (default `false`). */
  readonly mirror?: BoolExpr;
}

/**
 * Space reserved for another component (e.g. a button's icon, a card's content).
 * In the lab it draws only a dashed outline with the name; in the app, it would be filled by the
 * child marking.
 */
export interface SlotTemplate extends TemplateNodeBase {
  readonly type: 'slot';
  /**
   * Name of the slot (v4; pattern `^[a-z][a-zA-Z0-9_-]*$`, so it can equal the platform's
   * parameter, such as `floatingActionButton`): required in every slot when the template has more than
   * one, unique in the component; optional when it is the only one. The type's `slots` (the
   * specialization) and the `slot` of a placement refer to it.
   */
  readonly id?: string;
  readonly label?: Expr<string>;
  /**
   * Default content (v4): a `frame` drawn in the slot's box while no child marking is in it, like the
   * reserve content of a `<slot>` (Web Components, Vue) or the default value of a Compose lambda.
   * It cannot have a `slot`. The fields only it cites are the slot's default-content fields
   * (`fallbackFields`); the box and the visibility of the slot (and of its ancestors) cannot depend
   * on them.
   */
  readonly fallback?: FrameTemplate;
  /**
   * How the child instances are organized inside the slot (component with a slot): `row`/`column`
   * position the children by sibling order and save their rectangles; `none` (or absent) leaves
   * each child in its own rectangle. `gap` and `padding` can come from fields.
   */
  readonly layout?: LayoutSpec;
  /**
   * Clips the child markings to the slot's box (v4; boolean or expression; default `false`):
   * the child's drawing only appears inside it.
   */
  readonly clip?: BoolExpr;
  /**
   * `"intended"` (v4): the child markings may go past the slot's box on purpose (touch targets), so
   * they give no `content larger than the box: slot` shortfall. `slot-not-accepted`, `slot-full`,
   * `slot-hidden` and the `clip` do not change.
   */
  readonly childOverflow?: 'intended';
  /**
   * Inherited color (v4): values that the slot offers to the child markings, by name (free, no
   * platform name). Each value is resolved in the parent (its fields, tokens and mode) and the
   * child reads it with `{ "$provided": "<name>", "default": … }`, like Compose's
   * `CompositionLocal`. A value that produces nothing does not offer: the ancestor further up wins.
   */
  readonly provide?: Readonly<Record<string, Expr<string | number>>>;
  /**
   * `"slot"` (format 7, D1 of #5608): the whole `provide` reaches only the child markings in this slot
   * (Compose's `CompositionLocalProvider` around one lambda), stacked on top of the marking-wide offer.
   * Absent: the first slot with `provide` offers to the children of every slot.
   */
  readonly provideTo?: 'slot';
}

/**
 * Drawn table (`formatVersion` 2): repeats the `template` (the drawing of **one** row) for each
 * row of the type's `table` field. Inside the `template`, `{ "$field": "<column>" }` (and `$has`,
 * `$eq`, `$switch`) reads the row's column; a column **shadows** the type's field of the same name
 * (the field remains valid for what is not a column). The rows stack in `direction`
 * (`column`, the default, or `row`) with `gap`. The node behaves like a `hug` frame on the axis of
 * the rows and `fill` on the other, and the `template` is `hug` on the rows' axis, unless it says
 * otherwise.
 * With no rows, the node is empty. It cannot contain `repeat` or `slot`. Only `name`, `visible`,
 * `opacity`, `width`, `height` and `anchors` apply to the node: the drawing (background, border,
 * corners) belongs to the `template` of each row or to the frame that wraps the `repeat`.
 */
export interface RepeatTemplate extends Omit<TemplateNodeBase, 'direction'> {
  readonly type: 'repeat';
  /** Key of the type's `table` field whose rows repeat (exactly one of `field` and `count`). */
  readonly field?: string;
  /**
   * `formatVersion` 4: the key of a `table` field whose resolved columns repeat (stage #5100, decision 22): one copy
   * per column, in order, reading `{ "$column": "name" | "id" | "type" | "index" }` and, inside a row copy of a
   * `repeat` over the same table, `{ "$column": "value" }` (that row's cell). Exactly one of `field`, `count` and `columns`.
   */
  readonly columns?: string;
  /**
   * `formatVersion` 4: the key of a `tagSet` field whose tags repeat (stage #5100, decision 32): one copy per tag of the
   * field's value, in value order (an id that is not a tag of the field's set is skipped), reading
   * `{ "$tag": "name" | "color" | "icon" | "index" }`. Exactly one of `field`, `count`, `columns` and `tags`.
   */
  readonly tags?: string;
  /**
   * `formatVersion` 4: the `template` repeats `max(0, floor(count))` times, up to 1000 (above that,
   * 1000 with the warning `repeat limited to 1000 rows: <node name>`). Inside it,
   * `{ "$field": "$index" }` is the
   * row index (0, 1, …), also in the `repeat` by `field`; the innermost `repeat`'s wins.
   */
  readonly count?: Expr<number>;
  readonly direction?: 'column' | 'row';
  /** Space between the rows (px). */
  readonly gap?: Expr<number>;
  /**
   * `formatVersion` 4: `"fill"` makes the `repeat` take the parent's axis (like a `fill` child) and
   * divide the rows' axis equally among them, minus the `gap`s; the `template`'s `fill` (or omitted)
   * size on the rows' axis is the fraction. `"none"` (default): the `repeat` is `hug` on the rows'
   * axis.
   */
  readonly distribute?: 'none' | 'fill';
  /**
   * `formatVersion` 4: the layout of the rows (`row`, `column` or `grid`, complete) in place of
   * `direction` + `gap`; both together are not valid. Without it, nothing changes.
   * `distribute: "fill"` does not combine with `grid`.
   */
  readonly layout?: LayoutSpec;
  /**
   * `formatVersion` 4: wrapping of the `repeat` in a line (`direction: "row"`; in `column`, the
   * columns), with the same meaning as `layout.wrap`, `lineGap`, `maxPerLine` and `maxLines` of a
   * frame (the `repeat` has no `layout`).
   */
  readonly wrap?: Expr<LayoutWrap>;
  readonly lineGap?: Expr<number>;
  readonly maxPerLine?: Expr<number>;
  readonly maxLines?: Expr<number>;
  /** The drawing of one row. */
  readonly template: FrameTemplate;
}

/** How the image fills the box. `fill-width`, `fill-height`, `scale-down`, `none`: `formatVersion` 4. */
export type ImageFit =
  'cover' | 'contain' | 'fill' | 'fill-width' | 'fill-height' | 'scale-down' | 'none';

/** The `ImageFit` values that only exist in `formatVersion` 4. */
export const IMAGE_FITS_V4: readonly ImageFit[] = [
  'fill-width',
  'fill-height',
  'scale-down',
  'none',
];

/**
 * Image of the `image` node (`formatVersion` 3; the package file, 4). `src` is **restricted** by
 * validation, not by the type (`Expr<string>` models the forms): the image's `https://` URL (a
 * literal text), exactly `{ "$field": "<field>" }` (a `string` field of the type, or a `string`
 * column inside a `repeat`) or, in formatVersion 4, an image file of the library package: a
 * literal path (relative to the package root, with `/`, no `..`, ending in `.png`, `.jpg`,
 * `.jpeg` or `.webp`), or a `$switch` or `$if` whose every result is such a literal path. No
 * other expression (`$concat`, a `$field` with `default`, a `$switch` with a URL) is valid, so the
 * component does not build the URL with data from other fields and send it to the server of whoever
 * wrote the specialization. When drawing, a `$field` value that is a package path draws the
 * package image (`asset` in the scene), an `https://` value the remote one (`url`), anything else
 * the placeholder. `fit` (default `cover`) says how the image fills the box. The node's
 * `fill` is the **background** behind the image. `width`/`height` do not accept `hug`: the layout
 * never depends on the downloaded image. The model never downloads or reads the image; whoever
 * draws decides (the placeholder appears while there is no ready or allowed image).
 */
export interface ImageTemplate extends TemplateNodeBase {
  readonly type: 'image';
  readonly src: Expr<string>;
  /** In v4 an expression that gives one of the fits. */
  readonly fit?: Expr<ImageFit>;
}

/**
 * Icon from the library's set (`formatVersion` 4; `icons` of the specialization). `name` is the
 * name in the set (literal or expression); `color` paints the paths without their own color and
 * those that ask for the node's color (`fill`/`stroke` `true`); `strokeWidth` (`viewBox` units)
 * swaps the width of all strokes. The `name` is the icon's (there is no node name). `hug` measures
 * the icon's `viewBox`. Name outside the set: placeholder
 * with the warning `unknown icon: <name>`; a literal name outside the set is a library error.
 */
export interface IconTemplate extends Omit<TemplateNodeBase, 'name'> {
  readonly type: 'icon';
  readonly name: Expr<string>;
  readonly color?: Expr<Color>;
  readonly strokeWidth?: Expr<number>;
  /**
   * Mirrors the icon horizontally when the node's direction is `rtl` (v4). Absent, the icon's `mirror`
   * in the set (`mapping-icons` formatVersion 2) applies, which in turn is `false`.
   */
  readonly mirror?: BoolExpr;
}

/**
 * A component of the same specialization drawn inside this one (`formatVersion` 4). `id` is the id
 * of an annotation type of the specialization (its `component` draws the node), or an expression
 * that chooses it (instance swap: a literal, `$field` of an `enum` field, or a `$switch`/`$if` with
 * literal results; an empty result draws nothing); `values` gives the
 * inner type's fields, each an expression evaluated in the OUTER component's scope (a `table`
 * field only accepts `{ "$field": "<outer table field>" }`, a `ref` field cannot be given);
 * `provide` offers inherited values (`$provided`) to the inner drawing, like a slot's. The node has
 * no drawing of its own: no `fill`, `stroke`, `shadow`, `cornerRadius`, `children` or `layout`.
 * The library rejects types without a component, with a slot or with `screen` drawing, and cycles.
 */
export interface ComponentNodeTemplate extends TemplateNodeBase {
  readonly type: 'component';
  readonly id: Expr<string>;
  readonly values?: Readonly<Record<string, Expr<string | number | boolean | null>>>;
  readonly provide?: Readonly<Record<string, Expr<string | number>>>;
  /**
   * Pins the drawing mode of the inner drawing (`formatVersion` 4): axis name → the entry its `$token`s
   * resolve in, a literal or the forms of the instance swap `id` (`$field` of an `enum`, `$switch`, `$if`;
   * an empty result pins nothing on that axis). The axes it leaves out follow the space. The node's own keys
   * (`values`, `provide`, sizes) read the selection where the node sits.
   */
  readonly drawingMode?: Readonly<Record<string, Expr<string>>>;
}

export type TemplateNode =
  | FrameTemplate
  | RectTemplate
  | EllipseTemplate
  | TextTemplate
  | PathTemplate
  | PolylineTemplate
  | SlotTemplate
  | RepeatTemplate
  | ImageTemplate
  | IconTemplate
  | ComponentNodeTemplate;

// ---------------------------------------------------------------------------------------
// File
// ---------------------------------------------------------------------------------------

/**
 * How the instance is sized when it arrives **without a rectangle** (screen from an external
 * JSON, laid out by `layoutScreen` in `layout.ts`): fixed px, `"fill"` (takes the space the
 * parent gives on that axis), `"hug"` (from the content: the measured template, or the slot's
 * children) or, in v4,
 * `"min-content"`/`"max-content"` (the intrinsic measure). Absent axis = px of `size`. Not valid for
 * instances with a rectangle (editor, `*.screen.json`).
 */
export type InstanceSizeSpec = number | 'fill' | 'fill-max' | 'hug' | IntrinsicSize;

/**
 * `sizing` per axis: the literal value or, in v4, an expression that gives a number ≥ 0, `"fill"`
 * or `"hug"`,
 * evaluated with the instance's values (`$size` and `$lines` do not apply here).
 */
export interface ComponentSizing {
  readonly width?: Expr<InstanceSizeSpec>;
  readonly height?: Expr<InstanceSizeSpec>;
}

/** Anchor points of the drawing in screen pixels (`screen.anchor`). */
export const SCREEN_ANCHORS = [
  'center',
  'top-left',
  'top',
  'top-right',
  'left',
  'right',
  'bottom-left',
  'bottom',
  'bottom-right',
] as const;
export type ScreenAnchor = (typeof SCREEN_ANCHORS)[number];

/**
 * Drawing in screen pixels (v4, only at the file's root): the template is drawn at the component's
 * `size` in screen pixels, at any zoom, anchored at the `anchor` point of the marking's
 * rectangle (which stays in image pixels). The drawing may go beyond the rectangle.
 */
export interface ScreenSpec {
  readonly anchor?: ScreenAnchor;
}

// The sides and the alignment of the anchor have a single definition, in `../types` (the project
// format, which
// does not import from here): the component file re-exports them.
export {
  ANCHOR_ALIGNS,
  ANCHOR_SIDES,
  type AnchorAlign,
  type AnchorSide,
} from '../anchorSides';

/**
 * How the type prefers to touch the anchor (v4, only at the file's root): the defaults of `side`,
 * `align` and `offset` of a marking that declares an anchor without stating them. All optional:
 * absent ones are `top`, `center` and `{ main: 0, cross: 0 }`. `offset` is a number or a numeric expression (evaluated with the
 * instance's values; an empty or non-finite result counts as 0), in component UNITS (the
 * container's density converts it to pixels when applying); see `componentAnchorDefaults`.
 */
export interface ComponentAnchor {
  readonly side?: AnchorSide;
  readonly align?: AnchorAlign;
  readonly offset?: { readonly main?: Expr<number>; readonly cross?: Expr<number> };
  /**
   * Version 7: when true, the snap uses the OPPOSITE side (`top`/`bottom`, `start`/`end`) if the rectangle on the
   * declared side would pass the container's edge on that axis and the opposite side has room (a menu under a
   * field near the container's bottom opens above it). Default false. `$anchor.side` reads the side used; the
   * stored `anchor.side` is untouched.
   */
  readonly flip?: boolean;
}

export interface ComponentFile {
  readonly format: typeof COMPONENT_FORMAT;
  readonly formatVersion: ComponentFormatVersion;
  /** Id of the component (unique in the specialization); the type's `component` points to the file. */
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  /** Initial size of the instance when created (px). */
  readonly size: { readonly width: number; readonly height: number };
  /** Minimum size (px), so that resizing does not break the drawing. */
  readonly minSize?: { readonly width: number; readonly height: number };
  /** Sizing without a rectangle (see `ComponentSizing`); absent = `size` on both axes. */
  readonly sizing?: ComponentSizing;
  /**
   * Arrange `weight` (v4): the share of the free main-axis space this component takes as a child
   * marking of a `row`/`column` slot, like the `weight` of a `fill` node in a template. A number
   * greater than 0, or an expression evaluated with the instance's values (an empty result: not
   * weighted). The base is 0 and `minSize`/`minWidth`/`maxWidth` limit it.
   */
  readonly weight?: Expr<number>;
  /** Root `weightFill` (v6): next to the root `weight`, `false` takes only the content within the share. Default `true`. */
  readonly weightFill?: Expr<boolean>;
  /** Drawing in screen pixels anchored to the marking's rectangle (v4); see `ScreenSpec`. */
  readonly screen?: ScreenSpec;
  /** How the type prefers to touch the anchor (v4); see `ComponentAnchor`. */
  readonly anchor?: ComponentAnchor;
  /**
   * Preview values of the fields (library and new instance): the fields come from the
   * specialization's type; here only the example values.
   */
  readonly preview?: FieldValues;
  /**
   * `formatVersion` 4: the fields that take what the outer drawing offers (field key → the name of a provided
   * value). It belongs to the component that reads, the one a `component` node draws, and is opt-in: a field
   * outside it never takes a provided value. Ignored when the component is drawn as a marking.
   */
  readonly inherit?: Readonly<Record<string, string>>;
  /** Root of the drawing: takes the whole rectangle of the instance. */
  readonly template: FrameTemplate;
  /**
   * Tokens of the drawing mode (name → value), set by the catalog when loading the specialization;
   * they never come from the file (the parser refuses the key). See `tokens.ts`.
   */
  readonly resolvedTokens?: Readonly<Record<string, string | number>>;
  /**
   * The tables of the specialization's tokens per selection (axes), built on first use and shared by
   * its components, set by the catalog: the drawing picks the table of the marking's effective selection
   * without reloading the component. Absent = only `resolvedTokens`.
   */
  readonly tokenTables?: TokenTables;
  /** Icon set of the specialization (`icons`), set by the catalog; never comes from the file. */
  readonly resolvedIcons?: IconSet;
  /**
   * The specialization's inline text formats (`inlineFormats`) that the `markup` run items read, set by the catalog
   * like `resolvedIcons`; the parser refuses the key in the file. Without one, a `markup` item draws its raw text.
   */
  readonly resolvedInlineFormats?: readonly InlineFormat[];
  /**
   * The components that its `component` nodes draw (type id → the inner component and its fields),
   * set by the catalog like `resolvedIcons`; the parser refuses the key in the file. A type in a
   * nesting cycle has no entry. See `nesting.ts` (`attachResolvedComponents`).
   */
  readonly resolvedComponents?: Readonly<Record<string, ResolvedComponent>>;
}

/** What a `component` node needs to know about a field of the inner type (`values` fills it). */
export interface ResolvedComponentField {
  readonly key: string;
  readonly type:
    | 'string'
    | 'number'
    | 'date'
    | 'enum'
    | 'color'
    | 'icon'
    | 'person'
    | 'tagSet'
    | 'table'
    | 'ref'
    | 'object';
  readonly required: boolean;
  /** The field's `default`: what the inner drawing gets when the node's `values` does not give it. */
  readonly default?: FieldValue;
  /** The options of an `enum` field: the types a node's `id` may draw when it cites the field (instance swap). */
  readonly options?: readonly string[];
  /** The columns of a `table` field (a `repeat` template's `id` may cite an `enum` column, which shadows the field). */
  readonly columns?: readonly ResolvedComponentColumn[];
  /** The inner fields of an `object` field (formatVersion 35): a dotted `$field` walks them, an `enum` there resolves an `id`. */
  readonly fields?: readonly ResolvedComponentField[];
}

/** A column of a `table` field, as an `id` expression needs it: its key and, for an `enum`, its options. */
export interface ResolvedComponentColumn {
  readonly key: string;
  readonly options?: readonly string[];
  /** The columns of a `table` column (an inner `repeat` reads them; its `enum` columns resolve an `id` too). */
  readonly columns?: readonly ResolvedComponentColumn[];
  /** The inner fields of an `object` column (a dotted `$field` in the row walks them). */
  readonly fields?: readonly ResolvedComponentField[];
}

/** The inner component of a `component` node (with its own `resolvedComponents`) and its type's fields. */
export interface ResolvedComponent {
  readonly component: ComponentFile;
  readonly fields: readonly ResolvedComponentField[];
}

/** How the specialization's type references the component (new key, spec formatVersion 4). */
export interface ComponentRef {
  /** Path of the file relative to the specialization's, e.g. `components/button.json`. */
  readonly component: string;
}
