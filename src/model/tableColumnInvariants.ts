import { fold } from './fold';
import type { InvariantCode } from './invariants';
import { fieldOf, findSpecType } from './specLookup';
import { SECTION_KEY } from './tableColumns';
import type { Annotation, Project, Style, TableColumn, TableColumns } from './types';

// The invariants of custom columns (v32, stage #5100, decision 13): in each list, an id that is not empty, not `_id`
// or `_section` and unique; a name trimmed, not empty and unique without case; and every `fixed` declared column.
// Structural and independent of what the specialization says today, except the `fixed` ones: a field the type no longer
// declares stays stored and is not reported. No mechanical repair: the list is the user's, so it stays reported.

type Report<T> = (code: InvariantCode, item: T, otherId?: string) => void;

/** The first rule a list breaks, as a code; `null` when it is valid. */
function listProblem(list: readonly TableColumn[]): InvariantCode | null {
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const c of list) {
    if (c.id === '' || c.id === '_id' || c.id === SECTION_KEY || ids.has(c.id)) {
      return 'columns-id';
    }
    ids.add(c.id);
    const text = c.name.trim();
    if (text === '' || text !== c.name || names.has(fold(text))) return 'columns-name';
    names.add(fold(text));
  }
  return null;
}

/** The ids of the declared `fixed` columns of the `customColumns` table `key` of `type`; empty when it is none. */
function fixedIds(p: Project, type: Annotation['type'], key: string): readonly string[] {
  const resolved = type === null ? null : findSpecType(p, type);
  const field = resolved === null ? null : fieldOf(resolved.type, key);
  if (field === null || field.type !== 'table' || field.customColumns !== true) return [];
  return field.columns.filter((c) => c.fixed === true).map((c) => c.key);
}

function check<T>(
  p: Project,
  type: Annotation['type'],
  columns: TableColumns | undefined,
  item: T,
  report: Report<T>,
): void {
  for (const [key, list] of Object.entries(columns ?? {})) {
    const problem = listProblem(list);
    if (problem !== null) report(problem, item, key);
    else if (fixedIds(p, type, key).some((id) => !list.some((c) => c.id === id))) {
      report('columns-fixed-missing', item, key);
    }
  }
}

/** Reports every problem of the custom columns of the annotations and the styles of the project. */
export function validateTableColumns(
  p: Project,
  reports: { readonly style: Report<Style>; readonly annotation: Report<Annotation> },
): void {
  for (const a of p.annotations) check(p, a.type, a.columns, a, reports.annotation);
  for (const s of p.styles ?? []) check(p, s.type, s.columns, s, reports.style);
}
