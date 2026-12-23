import type { AccessibilityAudit } from './accessibility';
import { noticeUsage, type NoticeUsage } from './notices';
import { memoByProject } from './projectIndex';
import { VALUES_FIELD_PREFIX, type Change } from './proposal';
import type { Project } from './types';

// Notices of the project's annotations (stage #486, AV3) and the count of the annotations with an
// accessibility warning (stage #2085, shown in the status bar). Pure and without browser APIs; the
// reactive derivation lives in `store/derived.ts`.

/** The notices that affect each project annotation (only those that have any), in file order. */
export const noticesByAnnotation: (
  p: Project,
) => ReadonlyMap<string, readonly NoticeUsage[]> = memoByProject((p) => {
  const map = new Map<string, NoticeUsage[]>();
  for (const usage of noticeUsage(p)) {
    for (const id of usage.annotationIds) {
      const list = map.get(id);
      if (list) list.push(usage);
      else map.set(id, [usage]);
    }
  }
  return map;
});

/** The notices that affect the annotation (empty if none). */
export function annotationNotices(
  p: Project,
  annotationId: string,
): readonly NoticeUsage[] {
  return noticesByAnnotation(p).get(annotationId) ?? [];
}

/**
 * How many annotations have an accessibility warning (stage #2085: the status bar). An annotation
 * with several warnings counts once; one with only a pending item
 * (no `findings`) does not count.
 */
export function auditedCount(audit: AccessibilityAudit): number {
  let count = 0;
  for (const entry of audit.values()) if (entry.findings.length > 0) count += 1;
  return count;
}

/**
 * The notices that a proposal change brings (stage #486, decision 10), read from `p`, the
 * project with the change applied (the preview): creating the annotation (empty `field`) brings
 * all those it comes to have; changing the type (`type`), those of the type; a field's value
 * (`values.<key>`), those of the field and of its columns. Removals, other entities and other
 * fields bring none. Only the MCP batch report reads it now: the review no longer shows notices
 * (stage #2085, decision 5).
 */
export function changeNotices(
  p: Project,
  change: Pick<Change, 'entity' | 'kind' | 'entityId'>,
  field: string,
): readonly NoticeUsage[] {
  if (change.entity !== 'annotation' || change.kind === 'remove') return [];
  const all = annotationNotices(p, change.entityId);
  if (field === '') return all;
  if (field === 'type') return all.filter((u) => u.scope === 'type');
  if (!field.startsWith(VALUES_FIELD_PREFIX)) return [];
  const key = field.slice(VALUES_FIELD_PREFIX.length);
  return all.filter((u) => u.scope !== 'type' && u.key === key);
}
