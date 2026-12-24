// Lookups of the mirror containers (schema v36, stage #5513) and the follow of decision 10: the operations of an
// original carry its mirrors. Every path starts from the index, memoized per `containers` array, so a project
// without mirrors pays one pass over its containers per version. A leaf module: `containers.ts` imports it.
import { fail } from './errors';
import { isMirror, sameSettings, withSettings } from './mirrorInvariants';
import type { Project, ProjectContainer } from './types';

type Index = ReadonlyMap<string, readonly ProjectContainer[]>;

const NO_MIRRORS: readonly ProjectContainer[] = [];
const indexes = new WeakMap<readonly ProjectContainer[], Index>();

function indexOf(containers: readonly ProjectContainer[]): Index {
  let index = indexes.get(containers);
  if (index === undefined) {
    const built = new Map<string, ProjectContainer[]>();
    for (const c of containers) {
      if (!isMirror(c)) continue;
      const original = c.mirrorOf as string;
      const list = built.get(original);
      if (list) list.push(c);
      else built.set(original, [c]);
    }
    indexes.set(containers, (index = built));
  }
  return index;
}

export function hasMirrors(p: Pick<Project, 'containers'>): boolean {
  return indexOf(p.containers).size > 0;
}

/** The mirrors of the container, in project order (`[]` for one without mirrors or an unknown id). */
export function mirrorsOf(
  p: Pick<Project, 'containers'>,
  containerId: string,
): readonly ProjectContainer[] {
  return indexOf(p.containers).get(containerId) ?? NO_MIRRORS;
}

/** The original of a mirror; `null` when the container is not a mirror (or does not exist). */
export function mirrorSource(
  p: Pick<Project, 'containers'>,
  containerId: string,
): ProjectContainer | null {
  if (!hasMirrors(p)) return null;
  const originalId = p.containers.find((c) => c.id === containerId)?.mirrorOf;
  if (originalId == null) return null;
  return p.containers.find((c) => c.id === originalId) ?? null;
}

/** The ids with those of their mirrors: what goes away when they are deleted (decision 6). */
export function withMirrorIds(
  p: Pick<Project, 'containers'>,
  containerIds: ReadonlySet<string>,
): ReadonlySet<string> {
  if (!hasMirrors(p)) return containerIds;
  const all = new Set(containerIds);
  for (const id of containerIds) for (const m of mirrorsOf(p, id)) all.add(m.id);
  return all;
}

/** An operation a mirror refuses because it follows its original (decisions 7 and 10). */
export function requireNotMirror(c: ProjectContainer): void {
  if (isMirror(c)) fail('mirror-follows-original', c.id);
}

/** The mirrors of `originalId` with its size and settings; `p` itself when nothing changes. */
export function followOriginal<P extends Pick<Project, 'containers'>>(
  p: P,
  originalId: string,
): P {
  if (mirrorsOf(p, originalId).length === 0) return p;
  const original = p.containers.find((c) => c.id === originalId);
  if (!original) return p;
  return {
    ...p,
    containers: p.containers.map((c) =>
      c.mirrorOf === originalId && !sameSettings(c, original)
        ? withSettings(c, original)
        : c,
    ),
  };
}

/** `followOriginal` for every original: after a path that rebuilds containers (a proposal, a restore). */
export function followOriginals<P extends Pick<Project, 'containers'>>(p: P): P {
  let next = p;
  for (const id of indexOf(p.containers).keys()) next = followOriginal(next, id);
  return next;
}
