/**
 * Inherited color (format 4): what the `slot` of an ancestor offers (`provide`) and what the child
 * reads (`$provided`). Pure functions over the component and the already resolved values; whoever
 * walks the tree (the drawing cache, the viewer's and the lab's screen) uses these.
 */
import {
  COMPONENT_FORMAT_VERSION_SLOT_VALUES,
  type ComponentFile,
  type ComponentNodeTemplate,
  type FrameTemplate,
  type SlotTemplate,
  type FieldValues,
  type TemplateNode,
} from './componentFormat';
import {
  evaluate,
  formatNumber,
  slotKey,
  SLOT_PREFIX,
  toNumber,
  type ProvidedValues,
} from './expressions';
import { componentSlots, slotKey as slotIdKey } from './slots';
import { isColorValue, isIconValue } from '../specStyles';
import { isFormatColor } from './tokens';

export type { ProvidedValues };

/** No offered value (always the same object, to compare by identity). */
export const NO_PROVIDED: ProvidedValues = Object.freeze({});

const NO_NAMES: readonly string[] = Object.freeze([]);

/** Walks the template's JSON object (`children` and the repeat's `template`) looking for `visit`. */
function walk(node: unknown, visit: (record: Record<string, unknown>) => void): void {
  if (Array.isArray(node)) return node.forEach((item) => walk(item, visit));
  if (typeof node !== 'object' || node === null) return;
  const record = node as Record<string, unknown>;
  visit(record);
  for (const value of Object.values(record)) walk(value, visit);
}

/** An object that is the `$provided` expression (only `$provided` and `default`), not a `provide` with that name. */
function isReadExpr(record: Record<string, unknown>): boolean {
  return Object.keys(record).every((key) => key === '$provided' || key === 'default');
}

const readsCache = new WeakMap<ComponentFile, readonly string[]>();

/**
 * The names the component reads with `$provided`, without repetition and in order: in its template and
 * through every inner component of a `component` node (`resolvedComponents`, recursively, as `containerReads`
 * does: the inner drawing sees what the ancestor markings offer). Memoized per component.
 */
export function providedReads(component: ComponentFile): readonly string[] {
  const hit = readsCache.get(component);
  if (hit !== undefined) return hit;
  const names = new Set<string>();
  walk(component.template, (record) => {
    if (typeof record.$provided === 'string' && isReadExpr(record))
      names.add(record.$provided);
  });
  for (const inner of Object.values(component.resolvedComponents ?? {}))
    for (const name of providedReads(inner.component)) names.add(name);
  const result = names.size === 0 ? NO_NAMES : [...names].sort();
  readsCache.set(component, result);
  return result;
}

/** Does the slot offer anything (`provide` with at least one name)? */
function slotProvides(slot: SlotTemplate): boolean {
  return slot.provide !== undefined && Object.keys(slot.provide).length > 0;
}

/**
 * The first `slot` of the template with `provide` and without `provideTo`, or none. With several slots
 * (`formatVersion` 4) it is not always the first one: the Scaffold offers the content color in its `content`
 * slot, which comes after the bars. What it offers reaches the children of the marking, whichever slot they are in.
 */
export function providingSlot(component: ComponentFile): SlotTemplate | undefined {
  return componentSlots(component).find(
    (slot) => slot.provideTo === undefined && slotProvides(slot),
  );
}

const scopedCache = new WeakMap<ComponentFile, readonly SlotTemplate[]>();
const NO_SLOT_LIST: readonly SlotTemplate[] = Object.freeze([]);

/** The slots with `provideTo` that offer something: each reaches only its own children (D1 of #5608). Memoized. */
export function scopedSlots(component: ComponentFile): readonly SlotTemplate[] {
  let hit = scopedCache.get(component);
  if (hit === undefined) {
    const found = componentSlots(component).filter(
      (slot) => slot.provideTo === 'slot' && slotProvides(slot),
    );
    hit = found.length === 0 ? NO_SLOT_LIST : found;
    scopedCache.set(component, hit);
  }
  return hit;
}

/**
 * What of an offer reaches the color scope (`$provided`): only the texts the format reads as a color
 * (`isFormatColor`: `#hex`, `rgb()`, `hsl()`, `transparent`, `none`). A text or a number offered by a slot,
 * a frame or a node goes only to `inherit` (decision 9 of #2405). Nothing left: `undefined`; nothing
 * dropped: the same object.
 */
export function colorOffers(
  offered: ProvidedValues | undefined,
): ProvidedValues | undefined {
  if (offered === undefined) return undefined;
  const entries = Object.entries(offered);
  const colors = entries.filter(
    ([, value]) => typeof value === 'string' && isFormatColor(value),
  );
  if (colors.length === entries.length) return offered;
  return colors.length === 0 ? undefined : Object.fromEntries(colors);
}

/** What `fitInherited` needs of a field: its type and, for an `enum`, its options. */
interface FieldShape {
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
  readonly options?: readonly string[];
}

/**
 * An inherited value (text or a number from the in-drawing scope) as the inner field's value, or `undefined`
 * when it does not fit the field's type (decision 7 of #2405): `number` takes a number or a numeric text
 * (as a number); `enum` takes one of its options, or a number whose text is one; `string` and `date` take a
 * text, and a number becomes its text; `color` and `icon` take only a text that is a `#RRGGBB` or an icon
 * name (`fitStyled`), and a number is dropped. A `table` or `ref` field never inherits.
 */
export function fitInherited(
  field: FieldShape,
  value: string | number,
): string | number | undefined {
  if (field.type === 'number') return toNumber(value);
  const text = typeof value === 'number' ? formatNumber(value) : value;
  if (field.type === 'enum') return field.options?.includes(text) ? text : undefined;
  if (field.type === 'string' || field.type === 'date')
    return typeof value === 'number' && !Number.isFinite(value) ? undefined : text;
  return fitStyled(field.type, value);
}

/** A `color` field takes a `#RRGGBB` text and an `icon` field an icon name; anything else does not fit. */
function fitStyled(type: FieldShape['type'], value: string | number): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (type === 'color') return isColorValue(value) ? value : undefined;
  return type === 'icon' && isIconValue(value) ? value : undefined;
}

/** The part of `scope` that the component reads; `NO_PROVIDED` if it reads nothing (the common case). */
export function pickProvided(
  scope: ProvidedValues,
  component: ComponentFile,
): ProvidedValues {
  const names = providedReads(component);
  if (names.length === 0) return NO_PROVIDED;
  const picked: Record<string, string | number> = {};
  for (const name of names) {
    const value = Object.hasOwn(scope, name) ? scope[name] : undefined;
    if (value !== undefined) picked[name] = value;
  }
  return Object.keys(picked).length === 0 ? NO_PROVIDED : picked;
}

/** The same names with the same values. */
export function sameProvided(a: ProvidedValues, b: ProvidedValues): boolean {
  if (a === b) return true;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && Object.is(a[key], b[key]))
  );
}

/** What a parent's children inherit: what the parent inherited, with what it offers on top (the nearest wins). */
export function extendProvided(
  inherited: ProvidedValues,
  offered: ProvidedValues | undefined,
): ProvidedValues {
  if (offered === undefined || Object.keys(offered).length === 0) return inherited;
  return { ...inherited, ...offered };
}

const NO_FRAMES: readonly FrameTemplate[] = Object.freeze([]);

/** Does the frame offer anything (`provide` with at least one name)? */
function offers(frame: FrameTemplate): boolean {
  return frame.provide !== undefined && Object.keys(frame.provide).length > 0;
}

/**
 * For each `component` node of the template, the frames with `provide` that enclose it, outermost first
 * (decision 7 of #3286: a frame's `provide` reaches the inner drawing of every `component` node of its
 * subtree, nested ones included; the nearest wins). A frame does not reach through a slot, so the slot's
 * `fallback` is not walked. A node with no such frame has no entry. Memoized per template object.
 */
export function enclosingProvides(
  template: TemplateNode,
): ReadonlyMap<ComponentNodeTemplate, readonly FrameTemplate[]> {
  const hit = framesCache.get(template);
  if (hit !== undefined) return hit;
  const found = new Map<ComponentNodeTemplate, readonly FrameTemplate[]>();
  const visit = (node: TemplateNode, frames: readonly FrameTemplate[]): void => {
    if (node.type === 'component') {
      if (frames.length > 0) found.set(node, frames);
      return;
    }
    if (node.type !== 'frame') return;
    const inside = offers(node) ? [...frames, node] : frames;
    for (const child of node.children ?? []) visit(child, inside);
  };
  visit(template, NO_FRAMES);
  framesCache.set(template, found);
  return found;
}

const framesCache = new WeakMap<
  TemplateNode,
  ReadonlyMap<ComponentNodeTemplate, readonly FrameTemplate[]>
>();

// ---------------------------------------------------------------------------------------
// `$slot.<name>` (format 7, A2 of #5493): everything a slot's `provide` offers, read by the children by name
// ---------------------------------------------------------------------------------------

const slotReadsCache = new WeakMap<ComponentFile, readonly string[]>();

/** The `provide` names that a string cites as `$slot.<name>` (the whole string is the field name). */
function slotNameOf(text: unknown): string | undefined {
  if (typeof text !== 'string' || !text.startsWith(SLOT_PREFIX)) return undefined;
  const name = text.slice(SLOT_PREFIX.length);
  return name === '' ? undefined : name;
}

/** Every `$slot.<name>` cited as a field, switch key or condition operand anywhere in the JSON. */
function collectSlotNames(node: unknown, names: Set<string>): void {
  if (typeof node === 'string') {
    const name = slotNameOf(node);
    if (name !== undefined) names.add(name);
    return;
  }
  if (typeof node !== 'object' || node === null) return;
  for (const value of Array.isArray(node) ? node : Object.values(node))
    collectSlotNames(value, names);
}

/**
 * The names the component reads with `$slot.<name>` (template, `sizing`, `weight`), without repetition and sorted.
 * Memoized per component. Below `formatVersion` 7 the pseudo-fields do not exist: nothing is read.
 */
export function slotReads(component: ComponentFile): readonly string[] {
  const hit = slotReadsCache.get(component);
  if (hit !== undefined) return hit;
  const names = new Set<string>();
  if (component.formatVersion >= COMPONENT_FORMAT_VERSION_SLOT_VALUES)
    collectSlotNames(component, names);
  const result = names.size === 0 ? NO_NAMES : [...names].sort();
  slotReadsCache.set(component, result);
  return result;
}

/**
 * The reserved values (`$slot.<name>`) the component receives from what its ancestors offer: only the names it
 * reads, and only those some ancestor offers (the others stay absent, so an expression takes its `default`).
 */
export function slotFieldValues(
  component: ComponentFile,
  offers: ProvidedValues,
): FieldValues {
  const names = slotReads(component);
  if (names.length === 0) return {};
  const out: Record<string, string | number> = {};
  for (const name of names) {
    const value = Object.hasOwn(offers, name) ? offers[name] : undefined;
    if (value !== undefined) out[slotKey(name)] = value;
  }
  return out;
}

/** A `provide` evaluated with the marking's values: a finite number, or a text that is not blank. */
function offeredValues(
  provide: SlotTemplate['provide'],
  values: FieldValues,
): ProvidedValues | undefined {
  if (provide === undefined) return undefined;
  const out: Record<string, string | number> = {};
  for (const [name, expr] of Object.entries(provide)) {
    const value = evaluate<unknown>(expr, values, undefined);
    if (typeof value === 'number' && Number.isFinite(value)) out[name] = value;
    else if (typeof value === 'string' && value.trim() !== '') out[name] = value;
  }
  return Object.keys(out).length === 0 ? undefined : out;
}

/**
 * What a marking offers to all its children: the providing slot's `provide` evaluated with the marking's
 * values. `undefined` when it offers nothing.
 */
export function slotOffersOf(
  component: ComponentFile,
  values: FieldValues,
): ProvidedValues | undefined {
  return offeredValues(providingSlot(component)?.provide, values);
}

/** What the slot `key` offers only to its own children (`provideTo`), or `undefined`. */
export function scopedOffersOf(
  component: ComponentFile,
  values: FieldValues,
  key: string,
): ProvidedValues | undefined {
  const slot = scopedSlots(component).find((s) => slotIdKey(s) === key);
  return offeredValues(slot?.provide, values);
}
