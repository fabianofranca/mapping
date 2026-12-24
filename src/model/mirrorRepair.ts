// Repair of the mirror invariants (schema v36, stage #5513, decision 9; docs/FORMAT.md, "Inconsistent files").
// No repair deletes data: the markings of a mirror stay, and a file stays on disk.
import { pruneLoneVariantGroups } from './containerVariants';
import type { InvariantCode, InvariantIssue } from './invariants';
import { isMirror, MIRROR_CODES, unmirrored, withSettings } from './mirrorInvariants';
import type { RepairRecord } from './repair';
import type { Project, ProjectContainer } from './types';

type Containers = ReadonlyMap<string, ProjectContainer>;
type Codes = ReadonlySet<InvariantCode>;

/**
 * The container at the end of the `mirrorOf` chain of `c`: `cycle` when the chain comes back on itself,
 * `null` when it ends at a container that does not exist (that one is repaired first).
 */
function rootOf(
  c: ProjectContainer,
  containers: Containers,
): ProjectContainer | 'cycle' | null {
  const seen = new Set([c.id]);
  let current = containers.get(c.mirrorOf as string);
  while (current && isMirror(current)) {
    if (seen.has(current.id)) return 'cycle';
    seen.add(current.id);
    current = containers.get(current.mirrorOf as string);
  }
  return current ?? null;
}

/** The key problems: the mirror is pointed at the original's original, or stops being one. */
function repairLink(
  c: ProjectContainer,
  codes: Codes,
  containers: Containers,
): { next: ProjectContainer; code: InvariantCode } | null {
  const dropped = (['mirror-missing', 'mirror-self'] as const).find((x) => codes.has(x));
  if (dropped) return { next: unmirrored(c), code: dropped };
  if (!codes.has('mirror-of-mirror')) return null;
  const root = rootOf(c, containers);
  if (root === null) return null;
  const next = root === 'cycle' ? unmirrored(c) : { ...c, mirrorOf: root.id };
  return { next, code: 'mirror-of-mirror' };
}

/** What a mirror that keeps its link may not hold, or must copy. */
function repairCopies(
  c: ProjectContainer,
  codes: Codes,
  containers: Containers,
  record: (code: InvariantCode) => void,
): ProjectContainer {
  let next = c;
  if (codes.has('mirror-content')) {
    next = { ...next, file: null, background: null };
    record('mirror-content');
  }
  const original = containers.get(c.mirrorOf as string);
  if (codes.has('mirror-settings') && original) {
    next = withSettings(next, original);
    record('mirror-settings');
  }
  if (codes.has('mirror-variant')) {
    const { variantGroup: _group, ...rest } = next;
    void _group;
    next = rest;
    record('mirror-variant');
  }
  return next;
}

function codesByContainer(issues: readonly InvariantIssue[]): Map<string, Codes> {
  const byId = new Map<string, Set<InvariantCode>>();
  for (const issue of issues) {
    if (!MIRROR_CODES.includes(issue.code)) continue;
    const codes = byId.get(issue.id) ?? new Set<InvariantCode>();
    byId.set(issue.id, codes.add(issue.code));
  }
  return byId;
}

/** One pass of the mirror repairs; the same project when there is nothing to repair. */
export function repairMirrors(
  p: Project,
  issues: readonly InvariantIssue[],
  out: RepairRecord[],
): Project {
  const byId = codesByContainer(issues);
  if (byId.size === 0) return p;
  const containers = new Map(p.containers.map((c) => [c.id, c]));
  const groups = new Set<string>();
  let changed = false;
  const repaired = p.containers.map((c) => {
    const codes = byId.get(c.id);
    if (!codes) return c;
    const name = c.name ?? c.file;
    const record = (code: InvariantCode) => {
      changed = true;
      out.push({
        action: 'fixed',
        code,
        entity: 'image',
        id: c.id,
        ...(name === null ? {} : { name }),
      });
    };
    const link = repairLink(c, codes, containers);
    if (link) record(link.code);
    const linked = link?.next ?? c;
    if (!isMirror(linked)) return linked;
    if (codes.has('mirror-variant')) groups.add(c.variantGroup as string);
    return repairCopies(linked, codes, containers, record);
  });
  if (!changed) return p;
  const next = { ...p, containers: repaired };
  return groups.size === 0 ? next : pruneLoneVariantGroups(next, groups);
}
