/**
 * The drawing mode a `frame` pins (`drawingMode`, stage #3438, decisions 5 and 10): a literal object of axis
 * names to entries. Pure functions, no DOM.
 *
 * - `literalFramePin` reads a frame's own pin; `applyTokens` uses it to resolve the frame's keys and subtree in
 *   the pinned table.
 * - `collectFramePins` gives, per node (and per `$tokenNamed` expression) under a pinned frame, the pin that
 *   applies there, nested pins merged per axis, the nearest winning. The engine reads it for the `component`
 *   nodes, the slot's `fallback` and the `$tokenNamed`s under a frame, as it reads `dirOf`.
 */
import type { TokenSelection } from './tokens';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The literal pin of a `frame` node: each axis whose entry is a non-empty text. `undefined` when the node is
 * not a frame, has no `drawingMode`, or pins nothing (level 1 refuses an expression on a frame).
 */
export function literalFramePin(
  node: Record<string, unknown>,
): TokenSelection | undefined {
  if (node.type !== 'frame' || !isRecord(node.drawingMode)) return undefined;
  const pin: Record<string, string> = {};
  for (const [axis, entry] of Object.entries(node.drawingMode))
    if (typeof entry === 'string' && entry !== '') pin[axis] = entry;
  return Object.keys(pin).length === 0 ? undefined : pin;
}

/** The pin applied to each node and `$tokenNamed` expression under a pinned frame (the frame's own keys included). */
export type FramePins = ReadonlyMap<object, TokenSelection>;

const NONE: FramePins = new Map();

/** The node types a pin is read at (the engine looks them up by identity); a `values` object with a `type` key is not one. */
const PINNED_TYPES: ReadonlySet<unknown> = new Set([
  'frame',
  'slot',
  'component',
  'text',
]);

const isTemplateNode = (tree: Record<string, unknown>): boolean =>
  PINNED_TYPES.has(tree.type);

function visit(
  tree: unknown,
  inherited: TokenSelection | undefined,
  out: Map<object, TokenSelection>,
): void {
  if (Array.isArray(tree)) {
    for (const item of tree) visit(item, inherited, out);
    return;
  }
  if (!isRecord(tree)) return;
  const own = literalFramePin(tree);
  const effective = own === undefined ? inherited : { ...inherited, ...own };
  if (effective !== undefined && (isTemplateNode(tree) || '$tokenNamed' in tree))
    out.set(tree, effective);
  for (const value of Object.values(tree)) visit(value, effective, out);
}

const byTemplate = new WeakMap<object, FramePins>();

/**
 * The pins of a template (after the `repeat` expansion): empty when no frame pins anything, so a drawing without
 * `drawingMode` keeps the same engine paths. Cached per template object, so an instance of a component with no
 * `repeat` walks it once.
 */
export function collectFramePins(template: unknown): FramePins {
  const cached =
    typeof template === 'object' && template !== null
      ? byTemplate.get(template)
      : undefined;
  if (cached !== undefined) return cached;
  const out = new Map<object, TokenSelection>();
  visit(template, undefined, out);
  const pins = out.size === 0 ? NONE : out;
  if (typeof template === 'object' && template !== null) byTemplate.set(template, pins);
  return pins;
}

/** The pin of a node or expression: the enclosing frames', on top of the `base` the instance already carries. */
export function pinAt(
  pins: FramePins,
  node: object,
  base: TokenSelection | undefined,
): TokenSelection | undefined {
  const own = pins.get(node);
  if (own === undefined) return base;
  return base === undefined ? own : { ...base, ...own };
}
