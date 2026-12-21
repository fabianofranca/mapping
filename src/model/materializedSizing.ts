import type {
  ComponentFile,
  FieldValues,
  InstanceSizeSpec,
} from './components/componentFormat';
import type { InstantiateOptions } from './components/instantiate';
import {
  fitComponentSize,
  resolveSizing,
  resolveWeightLimits,
  type SizingAxis,
} from './components/sizing';
import { isIntrinsicSize } from './components/layoutValues';
import type { ModelMessage } from './modelMessage';
import type { Rect } from './types';

// The size of one materialized marking by its evaluated `sizing` (stage #3136, decisions 1, 11, 13, 14 and 15):
// every axis is computed, none is "kept as stored". A fixed axis is its px, a `$field` axis is its field, a `hug`
// axis is measured by the content (the width limited by the room to the image's edge), a `fill` axis outside a
// slot takes the room the layout gives it, and the axis its parent's `stretch` or `weight` owns keeps what the
// parent gave it. Every computed axis stays between the floor and the cap of decision 11. Pure.

export interface NodeSizeInput {
  readonly component: ComponentFile;
  readonly values: FieldValues;
  /** The drawing options of the marking (measurer, tokens, direction, container, anchor, slot contents). */
  readonly options: InstantiateOptions;
  /** The current rectangle, in component units. */
  readonly rect: Rect;
  /** The axes the parent owns (`align: stretch`, `weight`): they keep the rectangle's value. */
  readonly owned: Readonly<Record<SizingAxis, boolean>>;
  /** The room a `fill` axis takes outside a slot (decision 13); an axis without an entry keeps its value. */
  readonly room: Readonly<Partial<Record<SizingAxis, number>>>;
  /**
   * The main axis of the parent's `row`/`column` slot when the marking is not weighted on it: a `fill` axis there is
   * the component's `size`. A `fill` main axis with no root `weight` counts as a weight of 1 (decision 18 of #5441),
   * so the parent owns it (`owned`) and this fallback is what a slot that shares nothing leaves.
   */
  readonly slotMain?: SizingAxis | undefined;
  /** The room to the image's edge, which limits a `hug` width (decision 14); `undefined` = no limit. */
  readonly edge: number | undefined;
  /**
   * The space the parent's slot passed the marking, per axis (decision 21 of #5491): a px axis is cut to it and a `hug`
   * axis is measured within it. The floors yield to it. An axis without an entry has no limit.
   */
  readonly space?: Readonly<Partial<Record<SizingAxis, number | undefined>>> | undefined;
  /** The smallest an axis can be, in units (1 image pixel). */
  readonly least: number;
}

export interface NodeSize {
  readonly rect: Rect;
  /** The width / the height were measured by the content (`hug`). */
  readonly hugW: boolean;
  readonly hugH: boolean;
  readonly messages: readonly ModelMessage[];
}

/** What an axis does: take a px (a fixed axis, a field, the room of `fill`, or what the parent owns) or measure the content. */
type Plan = { readonly kind: 'px'; readonly value: number } | { readonly kind: 'hug' };

function planOf(axis: SizingAxis, spec: InstanceSizeSpec, input: NodeSizeInput): Plan {
  if (input.owned[axis]) return { kind: 'px', value: input.rect[axis] };
  if (spec === 'fill') return { kind: 'px', value: fillValue(axis, input) };
  if (typeof spec === 'number') return { kind: 'px', value: spec };
  return { kind: 'hug' };
}

/** A `fill` axis: the room outside a slot, the type's `size` on a slot's main axis, or what the parent gave it. */
function fillValue(axis: SizingAxis, input: NodeSizeInput): number {
  const room = input.room[axis];
  if (room !== undefined) return room;
  return input.slotMain === axis ? input.component.size[axis] : input.rect[axis];
}

/** The axis between the floor and the cap (a floor above the cap wins). */
function bounded(value: number, min: number, max: number, least: number): number {
  const floor = Math.max(min, least);
  return Math.min(Math.max(value, floor), Math.max(max, floor));
}

/** The rectangle of the marking by its `sizing`; the top-left corner stays. */
export function sizeNode(input: NodeSizeInput): NodeSize {
  const { component, values, options, rect } = input;
  const reserved = {
    anchor: options.anchor,
    direction: options.direction,
    container: options.container,
  };
  const resolved = resolveSizing(component, values, options.tokens, reserved);
  const plans = {
    width: planOf('width', resolved.width.spec, input),
    height: planOf('height', resolved.height.spec, input),
  };
  const hug = { width: plans.width.kind === 'hug', height: plans.height.kind === 'hug' };
  const given = (axis: SizingAxis): number => {
    const plan = plans[axis];
    return plan.kind === 'px' ? plan.value : rect[axis];
  };
  const fitted =
    hug.width || hug.height
      ? fitComponentSize(component, values, options, {
          base: { width: given('width'), height: given('height') },
          auto: hug,
          ...(input.edge === undefined ? {} : { maxWidth: input.edge }),
        })
      : undefined;
  const size = (axis: SizingAxis): number => {
    const plan = plans[axis];
    const raw = plan.kind === 'hug' ? (fitted?.[axis] ?? rect[axis]) : plan.value;
    const limits = resolveWeightLimits(component, values, axis, options.tokens, reserved);
    const value = bounded(raw, limits.min, limits.max, input.least);
    const space = input.space?.[axis];
    return space === undefined ? value : Math.max(input.least, Math.min(value, space));
  };
  return {
    rect: { ...rect, width: size('width'), height: size('height') },
    // An intrinsic width (`min-content`/`max-content`) is measured but is not a `hug` of the slot's content.
    hugW: hug.width && !isIntrinsicSize(resolved.width.spec),
    hugH: hug.height,
    messages: [...resolved.messages, ...(fitted?.messages ?? [])],
  };
}
