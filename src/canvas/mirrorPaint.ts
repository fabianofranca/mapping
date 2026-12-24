// The project the drawings are instantiated from when a mirror's original is not in the drawn one (another
// page, or outside the perspective; stage #5513): the drawn project plus that original and its markings.
import { projectIndex, type Project } from '../model';
import type { Mirrors } from './components/mirrorDrawing';

export interface MirrorPaint {
  /** The drawn project itself when every original is in it. */
  readonly project: Project;
  /** The markings added to it. */
  readonly added: ReadonlySet<string>;
}

const NONE: ReadonlySet<string> = new Set();

export function mirrorPaintOf(
  drawn: Project,
  uncut: Project,
  mirrors: Mirrors,
): MirrorPaint {
  const present = projectIndex(drawn).containers;
  const missing = new Set([...mirrors.values()].filter((id) => !present.has(id)));
  if (missing.size === 0) return { project: drawn, added: NONE };
  const all = projectIndex(uncut).containers;
  const containers = [...missing].flatMap((id) => all.get(id) ?? []);
  const markings = uncut.markings.filter(
    (m) => m.containerId !== null && missing.has(m.containerId),
  );
  const added = new Set(markings.map((m) => m.id));
  const annotations = uncut.annotations.filter((a) => added.has(a.markingId));
  return {
    project: {
      ...drawn,
      containers: [...drawn.containers, ...containers],
      markings: [...drawn.markings, ...markings],
      annotations: [...drawn.annotations, ...annotations],
    },
    added,
  };
}
