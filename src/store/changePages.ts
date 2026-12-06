import { projectIndex, type Change, type Project } from '../model';

// Changes grouped by page for the review's Page menu (stage #4338, HC1, decision 2). Pure and
// without browser APIs; it lives beside `pageOfChange` (not in `src/model/`) because it only
// groups for the interface.

/** The changes of a proposal by page, each list in proposal order. */
export interface PageChanges {
  readonly byPage: ReadonlyMap<string, readonly string[]>;
  /** Changes with no page: project, specializations, layers, perspectives… */
  readonly other: readonly string[];
}

export const NO_PAGE_CHANGES: PageChanges = { byPage: new Map(), other: [] };

type PageOf = ReadonlyMap<string, string>;

/** The `pageId` a change's value carries (`{ pageId, position }` of a page move). */
function carriedPage(value: Change['to']): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const id = (value as { readonly pageId?: unknown }).pageId;
  return typeof id === 'string' ? id : null;
}

/** The item a change is about, or `null` when it is not about an item. */
function itemOf(change: Change): string | null {
  const direct = change.markingId ?? change.imageId;
  if (direct !== null) return direct;
  const own =
    change.entity === 'marking' || change.entity === 'image' || change.entity === 'arrow';
  return own ? change.entityId : null;
}

/** The pages of one change: every page it counts on (a move between pages counts on both). */
function pagesOf(
  change: Change,
  current: PageOf,
  after: PageOf | undefined,
): readonly string[] {
  if (change.entity === 'page') return [change.entityId];
  if (change.field === 'page') {
    const both = [carriedPage(change.from), carriedPage(change.to)];
    return [...new Set(both.filter((p): p is string => p !== null))];
  }
  const item = itemOf(change);
  if (item === null) return [];
  const page =
    after?.get(item) ??
    current.get(item) ??
    carriedPage(change.to) ??
    carriedPage(change.from);
  return page === null || page === undefined ? [] : [page];
}

/**
 * Groups `changes` by page: `current` is the committed project, `after` the project with the
 * changes (or `null`, then `current` alone decides).
 */
export function changesByPage(
  current: Project,
  after: Project | null,
  changes: readonly Change[],
): PageChanges {
  const currentPages = projectIndex(current).pageOf;
  const afterPages = after === null ? undefined : projectIndex(after).pageOf;
  const byPage = new Map<string, string[]>();
  const other: string[] = [];
  for (const change of changes) {
    const pages = pagesOf(change, currentPages, afterPages);
    if (pages.length === 0) other.push(change.id);
    for (const page of pages) {
      const list = byPage.get(page);
      if (list) list.push(change.id);
      else byPage.set(page, [change.id]);
    }
  }
  return { byPage, other };
}
