import {
  addPerspective,
  buildPerspective,
  withPerspectiveArrows,
  canEditImagePlacement,
  canEditMarkingGeometry,
  fail,
  isMarkingRoot,
  moveRoots,
  projectIndex,
  removePerspective,
  removeRoots,
  renamePerspective,
  sendRoots,
  type Perspective,
  type PerspectiveStart,
  type Project,
} from '../src/model';
import { ToolError } from './errors';
import type { Operation } from './operations';

// The six perspective operations of the batch (stage #2802, decision 8). Each one is a pure function over
// the batch's copy of the project: the batch resolves what the agent cited (a perspective by id, name or
// `$alias`; a root by reference, id or `$alias`) and these functions apply the model's operation. Only the
// project's "For everyone" perspectives exist here; the "Only me" ones stay in the browser.

/** What the batch resolves for these operations. */
export interface PerspectiveContext {
  /** The perspective a text cites (id, name or `$alias`); `perspective-not-found` otherwise. */
  readonly perspective: (text: string) => Perspective;
  /** The id of the container or marking a text cites (reference, id or `$alias`). */
  readonly root: (text: string) => string;
}

export interface PerspectiveStep {
  readonly project: Project;
  readonly description: string;
  readonly created?: readonly { readonly kind: 'perspective'; readonly id: string }[];
}

type PerspectiveOp = Extract<
  Operation,
  {
    op:
      | 'add_perspective'
      | 'rename_perspective'
      | 'delete_perspective'
      | 'send_to_perspective'
      | 'remove_from_perspective'
      | 'move_in_perspective';
  }
>;

/** Names of the operations this module applies. */
export const PERSPECTIVE_OPS: ReadonlySet<string> = new Set([
  'add_perspective',
  'rename_perspective',
  'delete_perspective',
  'send_to_perspective',
  'remove_from_perspective',
  'move_in_perspective',
]);

const quoted = (name: string) => `"${name}"`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** `start` of `add_perspective`: `main` is the Full one (`null`), `empty` none, else a perspective to copy. */
function startOf(text: string | undefined, cx: PerspectiveContext): PerspectiveStart {
  const key = (text ?? 'empty').trim().toLocaleLowerCase();
  if (key === 'empty') return 'empty';
  if (key === 'main') return null;
  return cx.perspective(text ?? '');
}

function add(
  op: Extract<PerspectiveOp, { op: 'add_perspective' }>,
  p: Project,
  cx: PerspectiveContext,
): PerspectiveStep {
  const id = crypto.randomUUID();
  const startFrom = startOf(op.start, cx);
  // `hiddenLayers: []` and no arrow layouts even when copying: a proposal never carries them.
  const built = withPerspectiveArrows(
    buildPerspective(p, { id, name: op.name, startFrom, hiddenLayers: [] }),
    [],
  );
  const project = addPerspective(p, built);
  const made = project.perspectives.at(-1) as Perspective;
  return {
    project,
    description: `Add the perspective ${quoted(made.name)} (${plural(made.items.length, 'root')})`,
    created: [{ kind: 'perspective', id }],
  };
}

function renamePerspectiveStep(
  op: Extract<PerspectiveOp, { op: 'rename_perspective' }>,
  p: Project,
  cx: PerspectiveContext,
): PerspectiveStep {
  const target = cx.perspective(op.perspective);
  return {
    project: renamePerspective(p, target.id, op.name),
    description: `Rename the perspective ${quoted(target.name)} to ${quoted(op.name.trim())}`,
  };
}

function remove(
  op: Extract<PerspectiveOp, { op: 'delete_perspective' }>,
  p: Project,
  cx: PerspectiveContext,
): PerspectiveStep {
  const target = cx.perspective(op.perspective);
  return {
    project: removePerspective(p, target.id),
    description: `Delete the perspective ${quoted(target.name)}`,
  };
}

/** The distinct root ids a list of texts cites, in order. */
function rootIds(texts: readonly string[], cx: PerspectiveContext): string[] {
  return [...new Set(texts.map((text) => cx.root(text)))];
}

function replaceTarget(p: Project, target: Perspective, next: Perspective): Project {
  if (next === target) return p;
  return {
    ...p,
    perspectives: p.perspectives.map((x) => (x.id === target.id ? next : x)),
  };
}

function send(
  op: Extract<PerspectiveOp, { op: 'send_to_perspective' }>,
  p: Project,
  cx: PerspectiveContext,
): PerspectiveStep {
  const target = cx.perspective(op.perspective);
  const ids = rootIds(op.roots, cx);
  const next = sendRoots(p, target, ids, null);
  const sent = next.items.length - target.items.length;
  return {
    project: replaceTarget(p, target, next),
    description:
      sent === 0
        ? `Send to the perspective ${quoted(target.name)}: nothing changes, the ${ids.length === 1 ? 'root is' : 'roots are'} already there`
        : `Send ${plural(sent, 'root')} to the perspective ${quoted(target.name)}`,
  };
}

/** `root-not-in-perspective`: the perspective does not have the root. */
function notInPerspective(target: Perspective, root: string): ToolError {
  return new ToolError(
    'root-not-in-perspective',
    `the perspective ${quoted(target.name)} does not have the root ${root}`,
    {
      perspective: { id: target.id, name: target.name },
      root,
      hint: 'see `roots` in get_perspective; send it first with `send_to_perspective`',
    },
  );
}

function requireIn(target: Perspective, ids: readonly string[]): void {
  const have = new Set(target.items.map((item) => item.root));
  for (const id of ids) if (!have.has(id)) throw notInPerspective(target, id);
}

function drop(
  op: Extract<PerspectiveOp, { op: 'remove_from_perspective' }>,
  p: Project,
  cx: PerspectiveContext,
): PerspectiveStep {
  const target = cx.perspective(op.perspective);
  const ids = rootIds(op.roots, cx);
  requireIn(target, ids);
  return {
    project: replaceTarget(p, target, removeRoots(target, ids)),
    description: `Remove ${plural(ids.length, 'root')} from the perspective ${quoted(target.name)}`,
  };
}

/** The app's lock check on moving a root: a locked container or marking stays where it is. */
function requireMovable(p: Project, root: string): void {
  const containers = projectIndex(p).containers;
  const free = containers.has(root)
    ? canEditImagePlacement(p, root)
    : canEditMarkingGeometry(p, root);
  if (!free) fail('locked', root);
}

function move(
  op: Extract<PerspectiveOp, { op: 'move_in_perspective' }>,
  p: Project,
  cx: PerspectiveContext,
): PerspectiveStep {
  const target = cx.perspective(op.perspective);
  const root = cx.root(op.root);
  requireIn(target, [root]);
  requireMovable(p, root);
  if (isMarkingRoot(p, root) && !(Number.isInteger(op.x) && Number.isInteger(op.y))) {
    fail('rect-not-integer', root);
  }
  const item = target.items.find((x) => x.root === root)!;
  const next = moveRoots(p, target, [{ root, dx: op.x - item.x, dy: op.y - item.y }]);
  return {
    project: replaceTarget(p, target, next),
    description:
      next === target
        ? `Move a root in the perspective ${quoted(target.name)}: nothing changes, it is already at (${op.x}, ${op.y})`
        : `Move a root in the perspective ${quoted(target.name)} to (${op.x}, ${op.y})`,
  };
}

/** Applies one perspective operation to the batch's project. */
export function applyPerspectiveOp(
  op: PerspectiveOp,
  p: Project,
  cx: PerspectiveContext,
): PerspectiveStep {
  switch (op.op) {
    case 'add_perspective':
      return add(op, p, cx);
    case 'rename_perspective':
      return renamePerspectiveStep(op, p, cx);
    case 'delete_perspective':
      return remove(op, p, cx);
    case 'send_to_perspective':
      return send(op, p, cx);
    case 'remove_from_perspective':
      return drop(op, p, cx);
    case 'move_in_perspective':
      return move(op, p, cx);
  }
}
