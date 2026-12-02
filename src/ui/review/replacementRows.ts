import { t } from '../../i18n';
import {
  findSpecType,
  projectIndex,
  typeName,
  type Annotation,
  type Project,
} from '../../model';
import { markingLabel } from '../labels';
import { displayLines } from '../typedText';

// What the Replacement card says about the two sides of a pair (stage #3206, RV7, decision 12): the
// name, type, position and size of each, and the Before | After table. Presentation only: pure
// functions over the two projects (the committed one for the removed side, the preview for the new one).

/** One side of the pair: the marking `id` in `project`, or nothing (it is not there). */
export interface SideRead {
  readonly project: Project | null;
  readonly id: string;
}

/** The shown name of a side ("Hero"); "—" when the marking is not in its project. */
export function sideName(side: SideRead): string {
  const marking = side.project ? projectIndex(side.project).markings.get(side.id) : null;
  return side.project && marking ? markingLabel(side.project, marking) : EMPTY;
}

/** The component type's name of the marking, or "Marking". */
export function sideType(side: SideRead): string {
  const { project } = side;
  if (!project) return t('review.replacement.markingType');
  for (const a of projectIndex(project).annotationsByMarking.get(side.id) ?? []) {
    const type = a.type ? findSpecType(project, a.type) : null;
    if (type?.type.component !== undefined) return type.type.name;
  }
  return t('review.replacement.markingType');
}

/** The placeholder of a field only one side has. */
export const EMPTY = '—';

export interface ReplacementRow {
  /** Stable key of the row (the type and the field, plus the occurrence). */
  readonly key: string;
  readonly label: string;
  readonly before: string;
  readonly after: string;
}

/** The (label, text) lines of one annotation: the typed fields it fills in, or the pairs of a free one. */
function lines(
  project: Project,
  a: Annotation,
): { readonly type: string; readonly lines: { label: string; text: string }[] } {
  const type = typeName(project, a);
  if (type !== null) {
    return {
      type,
      lines: displayLines(project, a, 'summary')
        .filter((line) => line.kind === 'value')
        .map((line) => ({ label: line.label, text: line.text })),
    };
  }
  return {
    type: t('review.replacement.freeType'),
    lines: a.entries.map((e) => ({ label: e.key, text: e.value })),
  };
}

/** The values of a side by (annotation type, field label, occurrence), in the order they are met. */
function annotationValues(side: SideRead): Map<string, { label: string; text: string }> {
  const found = new Map<string, { label: string; text: string }>();
  const { project } = side;
  if (!project) return found;
  const seen = new Map<string, number>();
  for (const a of projectIndex(project).annotationsByMarking.get(side.id) ?? []) {
    const read = lines(project, a);
    for (const line of read.lines) {
      const base = `${read.type}\u0000${line.label}`;
      const n = seen.get(base) ?? 0;
      seen.set(base, n + 1);
      found.set(`${base}\u0000${n}`, {
        label: t('review.replacement.row.field', { type: read.type, field: line.label }),
        text: line.text === '' ? EMPTY : line.text,
      });
    }
  }
  return found;
}

function geometry(side: SideRead): { position: string; size: string } {
  const marking = side.project ? projectIndex(side.project).markings.get(side.id) : null;
  if (!marking) return { position: EMPTY, size: EMPTY };
  const { x, y, width, height } = marking.rect;
  const n = (v: number) => String(Number(v.toFixed(1)));
  return { position: `${n(x)}, ${n(y)}`, size: `${n(width)} × ${n(height)}` };
}

/**
 * The table: Name, Position and Size first, then one row per (annotation type, field label) of
 * either side. A field only one side has shows "—" on the other.
 */
export function replacementRows(before: SideRead, after: SideRead): ReplacementRow[] {
  const was = geometry(before);
  const is = geometry(after);
  const rows: ReplacementRow[] = [
    {
      key: 'name',
      label: t('review.replacement.row.name'),
      before: sideName(before),
      after: sideName(after),
    },
    {
      key: 'position',
      label: t('review.replacement.row.position'),
      before: was.position,
      after: is.position,
    },
    {
      key: 'size',
      label: t('review.replacement.row.size'),
      before: was.size,
      after: is.size,
    },
  ];
  const old = annotationValues(before);
  const next = annotationValues(after);
  for (const key of new Set([...old.keys(), ...next.keys()])) {
    const a = old.get(key);
    const b = next.get(key);
    rows.push({
      key,
      label: (a ?? b)?.label ?? key,
      before: a?.text ?? EMPTY,
      after: b?.text ?? EMPTY,
    });
  }
  return rows;
}
