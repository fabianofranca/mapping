import type { RefObject } from 'preact';
import { t } from '../../i18n';
import { Button } from '../controls';

export interface CatalogPageIndexEntry {
  readonly id: string;
  readonly title: string;
}

interface CatalogPageIndexProps {
  readonly entries: readonly CatalogPageIndexEntry[];
  /** The id of the heading each entry leads to. */
  readonly headingId: (id: string) => string;
  /** How many grid rows of the page the column spans (header + sections). */
  readonly rows: number;
  /** The page element that holds the headings. */
  readonly page: RefObject<HTMLElement | null>;
}

/** Brings the heading to the top of the scrolling body and moves focus to it. */
function goTo(page: Element | null, headingId: string): void {
  const heading = page?.querySelector<HTMLElement>(`[id="${headingId}"]`);
  if (heading === null || heading === undefined) return;
  heading.scrollIntoView?.({ block: 'start' });
  heading.focus({ preventScroll: true });
}

/** "On this page": the sections of the maximized component page, sticky at the top of the dialog body. */
export function CatalogPageIndex({
  entries,
  headingId,
  rows,
  page,
}: CatalogPageIndexProps) {
  return (
    <nav
      class="catalog-page-index"
      aria-label={t('catalog.page.onThisPage')}
      style={{ gridRow: `1 / span ${rows}` }}
    >
      {entries.map((entry) => (
        <Button
          key={entry.id}
          variant="ghost"
          size="sm"
          onClick={() => goTo(page.current, headingId(entry.id))}
        >
          {entry.title}
        </Button>
      ))}
    </nav>
  );
}
