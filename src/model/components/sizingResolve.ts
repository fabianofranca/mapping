/**
 * The evaluated `sizing` of a component (decisions 9 and 10 of #898), apart from the fit in `sizing.ts` so that
 * the engine (`instantiate.ts`, which sizes the `component` node with it) does not import the fit, which
 * imports the engine.
 * Pure functions, no DOM.
 */
import { templateMessage } from '../messages';
import type { ModelMessage } from '../modelMessage';
import type {
  ComponentFile,
  Condition,
  Direction,
  Expr,
  FieldValues,
  InstanceSizeSpec,
} from './componentFormat';
import { type InstanceAnchor, anchorFieldValues } from './anchor';
import { type InstanceContainer, containerFieldValues } from './container';
import { type InstanceStyle, styleFieldValues } from './style';
import {
  DIRECTION_FIELD,
  evaluate,
  evaluateCondition,
  isEmpty,
  readPath,
} from './expressions';
import { type ResolvedTokens, substituteTokens } from './tokens';
import { describeValue, isIntrinsicSize, parseSizeSpec } from './layoutValues';
import { numericValue } from './gridPlan';
import { COMPONENT_FORMAT_VERSION_LAYOUT } from './componentFormat';

export type SizingAxis = 'width' | 'height';

/** Where the axis value came from: the `size` (no `sizing`, or an invalid value), the literal or the expression. */
export type SizingSource = 'size' | 'literal' | 'expression';

export interface ResolvedAxis {
  /** `fill-max` reads as `fill` here: whoever lays out a flow's main axis in order reads `fillMax`. */
  readonly spec: Exclude<InstanceSizeSpec, 'fill-max'>;
  readonly source: SizingSource;
  /** The axis is `fill-max` (v5): the whole space the parent passes, in children order, never as a weight. */
  readonly fillMax?: true;
}

export interface ResolvedSizing {
  readonly width: ResolvedAxis;
  readonly height: ResolvedAxis;
  /** One warning per axis with an invalid value, in the order `width`, `height`. */
  readonly messages: readonly ModelMessage[];
}

function plainSpec(value: unknown, fillMax: boolean): InstanceSizeSpec | undefined {
  const spec = parseSizeSpec(value);
  // `fill-max` only exists from formatVersion 5; before it, coming from an expression, it is an invalid value.
  if (spec === 'fill-max' && !fillMax) return undefined;
  // `sizing` has no percentage (`"50%"`): it is an invalid value.
  const known =
    spec === 'fill' || spec === 'fill-max' || spec === 'hug' || isIntrinsicSize(spec);
  return typeof spec === 'string' && !known ? undefined : spec;
}

/**
 * The reserved values of an instance, which `sizing` reads like the template does (decision 6 of #1893):
 * `$anchor.*` (with no anchor the five stay empty), `$container.*` (with no container they stay empty, decision 17
 * of #1901: unlike `$size`, the container is known before measuring) and `$direction` (default `ltr`).
 */
export interface ReservedValues {
  readonly anchor?: InstanceAnchor | undefined;
  readonly container?: InstanceContainer | undefined;
  /** The annotation's style (`$style.name`); absent in a preview and on an annotation with none. */
  readonly style?: InstanceStyle | undefined;
  readonly direction?: Direction | undefined;
}

/** The values plus the reserved ones, which shadow a field of the same name (as in `instantiate`). */
function withReserved(values: FieldValues, reserved: ReservedValues): FieldValues {
  return {
    ...values,
    [DIRECTION_FIELD]: reserved.direction ?? 'ltr',
    ...anchorFieldValues(reserved.anchor),
    ...containerFieldValues(reserved.container),
    ...styleFieldValues(reserved.style),
  };
}

/** An axis as the layout reads it: `fill-max` is `fill` plus the `fillMax` flag. */
function axisOf(spec: InstanceSizeSpec, source: SizingSource): ResolvedAxis {
  return spec === 'fill-max' ? { spec: 'fill', source, fillMax: true } : { spec, source };
}

/**
 * The component's `sizing`, evaluated with `values`; an axis without `sizing` takes the `size`.
 * A `$token` of an axis becomes the value of `tokens` (the drawing mode's table; without it, the
 * component's `resolvedTokens`) before evaluating: one without a value is an invalid value.
 * With `reserved` (an instance: `fitComponentSize`, Arrange, the screen's layout), the expression also
 * reads `$anchor.*`, `$container.*` and `$direction` as the instance's template does; without it, nothing changes.
 */
export function resolveSizing(
  component: ComponentFile,
  values: FieldValues,
  tokens: ResolvedTokens | undefined = component.resolvedTokens,
  reserved?: ReservedValues,
): ResolvedSizing {
  const messages: ModelMessage[] = [];
  const scope = reserved === undefined ? values : withReserved(values, reserved);
  const hasFillMax = component.formatVersion >= COMPONENT_FORMAT_VERSION_LAYOUT;
  const axis = (name: SizingAxis): ResolvedAxis => {
    const raw: Expr<InstanceSizeSpec> | undefined = component.sizing?.[name];
    const size: ResolvedAxis = { spec: component.size[name], source: 'size' };
    if (raw === undefined) return size;
    if (typeof raw !== 'object') return axisOf(raw, 'literal');
    const resolved = substituteTokens(raw, tokens ?? {}) as Expr<unknown> | undefined;
    const value =
      resolved === undefined ? undefined : evaluate<unknown>(resolved, scope, undefined);
    const spec = plainSpec(value, hasFillMax);
    if (spec !== undefined) return axisOf(spec, 'expression');
    // An empty `$field` axis takes the current size (the layout writes it into the field, decision 15 of #3136):
    // it is not an invalid value.
    if (value === undefined && landingField(resolved, scope) !== undefined) return size;
    messages.push(
      templateMessage('engine.invalidValue', {
        label: `sizing.${name}`,
        value: describeValue(value),
      }),
    );
    return size;
  };
  const width = axis('width');
  const height = axis('height');
  return { width, height, messages };
}

/**
 * The key of the `{ "$field": key }` a `sizing` expression lands on with `values`: the leaf itself, or the branch
 * a `$switch` or `$if` picks (decision 15 of #3136). `undefined` when the value is a literal or a computation
 * (`$mul`, `$concat`…): such an axis cannot be resized by a field.
 */
export function landingField(expr: unknown, values: FieldValues): string | undefined {
  if (typeof expr !== 'object' || expr === null || Array.isArray(expr)) return undefined;
  const e = expr as Record<string, unknown>;
  if ('$field' in e) return typeof e.$field === 'string' ? e.$field : undefined;
  if ('$if' in e) return landingField(ifBranch(e, values), values);
  if ('$switch' in e) return landingField(switchBranch(e, values), values);
  return undefined;
}

/** The branch an `$if` picks with `values`. */
function ifBranch(e: Record<string, unknown>, values: FieldValues): unknown {
  return evaluateCondition(e.$if as Condition, values) ? e.then : e.else;
}

/** The case a `$switch` picks with `values`, else its `default`. */
function switchBranch(e: Record<string, unknown>, values: FieldValues): unknown {
  const cases = (e.cases ?? {}) as Record<string, unknown>;
  const key = readPath(values, e.$switch as string);
  const name = String(key);
  return !isEmpty(key) && Object.hasOwn(cases, name) ? cases[name] : e.default;
}

/** The numeric field each axis of the evaluated `sizing` is (`undefined` = no field: fixed, `hug`, `fill`…). */
export function resolveSizingFields(
  component: ComponentFile,
  values: FieldValues,
  tokens: ResolvedTokens | undefined = component.resolvedTokens,
  reserved?: ReservedValues,
): Partial<Record<SizingAxis, string>> {
  const scope = reserved === undefined ? values : withReserved(values, reserved);
  const out: Partial<Record<SizingAxis, string>> = {};
  for (const axis of ['width', 'height'] as const) {
    const raw = component.sizing?.[axis];
    if (raw === undefined || typeof raw !== 'object') continue;
    const key = landingField(substituteTokens(raw, tokens ?? {}), scope);
    if (key !== undefined) out[axis] = key;
  }
  return out;
}

/** The root `weight` of an instance evaluated: the weight (`undefined` = not weighted) and its warnings. */
export interface ResolvedWeight {
  readonly weight: number | undefined;
  readonly messages: readonly ModelMessage[];
}

/**
 * The component's root `weight` (v4), evaluated with `values` and the same options as `resolveSizing`
 * (tokens, `$anchor.*`, `$container.*` and `$direction`). No value, `null`, a blank text or no
 * `weight` key: not weighted and no warning. A result that is not a finite number greater than 0: not weighted, with the
 * warning `invalid value in weight: <value>`.
 */
export function resolveWeight(
  component: ComponentFile,
  values: FieldValues,
  tokens: ResolvedTokens | undefined = component.resolvedTokens,
  reserved?: ReservedValues,
): ResolvedWeight {
  const raw = component.weight as Expr<unknown> | undefined;
  if (raw === undefined) return { weight: undefined, messages: [] };
  const scope = reserved === undefined ? values : withReserved(values, reserved);
  const resolved = substituteTokens(raw, tokens ?? {}) as Expr<unknown> | undefined;
  const value =
    resolved === undefined ? undefined : evaluate<unknown>(resolved, scope, undefined);
  if (isEmptyWeight(value)) return { weight: undefined, messages: [] };
  const n = numericValue(value);
  if (Number.isFinite(n) && n > 0) return { weight: n, messages: [] };
  return {
    weight: undefined,
    messages: [
      templateMessage('engine.invalidValue', {
        label: 'weight',
        value: describeValue(value),
      }),
    ],
  };
}

/**
 * The component's root `weightFill` (v6, WF2 of #5622), evaluated like `resolveWeight` (same options): `true` (the default)
 * takes the whole share, `false` only what the content needs within it. It is read next to a root `weight` only; a result
 * that is not a boolean gives the default with the warning `invalid value in weightFill: <value>`.
 */
export function resolveWeightFill(
  component: ComponentFile,
  values: FieldValues,
  tokens: ResolvedTokens | undefined = component.resolvedTokens,
  reserved?: ReservedValues,
): { readonly weightFill: boolean; readonly messages: readonly ModelMessage[] } {
  const raw = component.weightFill as Expr<unknown> | undefined;
  if (raw === undefined || component.weight === undefined)
    return { weightFill: true, messages: [] };
  const scope = reserved === undefined ? values : withReserved(values, reserved);
  const resolved = substituteTokens(raw, tokens ?? {}) as Expr<unknown>;
  const value = evaluate<unknown>(resolved, scope, undefined);
  if (typeof value === 'boolean') return { weightFill: value, messages: [] };
  if (value === undefined || value === null) return { weightFill: true, messages: [] };
  return {
    weightFill: true,
    messages: [
      templateMessage('engine.invalidValue', {
        label: 'weightFill',
        value: describeValue(value),
      }),
    ],
  };
}

/** No value, `null` or a blank text: the weight is empty (not weighted, no warning). */
function isEmptyWeight(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === 'string' && value.trim() === '')
  );
}

/** The floor and ceiling of a weighted child's main axis (the component's own limits, before the marking minimum). */
export interface WeightLimits {
  readonly min: number;
  readonly max: number;
}

/**
 * The limits a weighted component keeps on `axis`: the floor is the larger of its `minSize` and the
 * root template's `minWidth`/`minHeight` (evaluated with the instance's values, a negative or invalid
 * result counts as none); the ceiling is the root's `maxWidth`/`maxHeight` (`Infinity` without one).
 */
export function resolveWeightLimits(
  component: ComponentFile,
  values: FieldValues,
  axis: SizingAxis,
  tokens: ResolvedTokens | undefined = component.resolvedTokens,
  reserved?: ReservedValues,
): WeightLimits {
  const scope = reserved === undefined ? values : withReserved(values, reserved);
  const limit = (expr: Expr<number> | undefined): number | undefined => {
    if (expr === undefined) return undefined;
    const resolved = substituteTokens(expr, tokens ?? {}) as Expr<unknown>;
    const n = numericValue(evaluate<unknown>(resolved, scope, Number.NaN));
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  };
  const root = component.template;
  const wide = axis === 'width';
  return {
    min: Math.max(
      component.minSize?.[axis] ?? 0,
      limit(wide ? root.minWidth : root.minHeight) ?? 0,
    ),
    max: limit(wide ? root.maxWidth : root.maxHeight) ?? Infinity,
  };
}
