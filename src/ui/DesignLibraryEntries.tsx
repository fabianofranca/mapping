import { useId, useState } from 'preact/hooks';
import { t } from '../i18n';
import type { LibraryEntry } from '../model';
import { Button } from './controls/Button';
import { DesignFindingRow } from './DesignFindingRow';
import { Icon } from './icons';
import { messageText } from './modelMessage';

// The library's own findings, apart from the screen's (stage #4002, phase D3, decisions 5 and 30): one collapsed line,
// "From the library", that opens one block per type with the findings its default drawing brings. Shared by the
// review's Design group and a container's Design section. Read-only: nothing here selects a marking, because a
// finding of the default drawing is about no marking of the screen.

function Entry({ entry }: { readonly entry: LibraryEntry }) {
  return (
    <li class="review-design-library-type">
      <b>{t('design.library.type', { name: entry.name, count: entry.instances })}</b>
      <ul class="review-design-list" aria-label={entry.name}>
        {entry.findings.map((f, i) => (
          <DesignFindingRow key={i} finding={f} />
        ))}
      </ul>
      {entry.sizesText !== undefined && (
        <p class="muted review-design-hint">{messageText(entry.sizesText)}</p>
      )}
    </li>
  );
}

export function DesignLibraryEntries({
  entries,
}: {
  readonly entries: readonly LibraryEntry[] | undefined;
}) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  if (entries === undefined || entries.length === 0) return null;
  const title = t('design.library.title', { count: entries.length });
  return (
    <div class="review-design-library">
      <Button
        size="sm"
        class="button-link"
        aria-expanded={open}
        aria-controls={open ? bodyId : undefined}
        onClick={() => setOpen(!open)}
      >
        <Icon name={open ? 'chevronDown' : 'chevronRight'} />
        {title}
      </Button>
      {open && (
        <ul id={bodyId} class="review-design-list" aria-label={title}>
          {entries.map((e) => (
            <Entry key={`${e.spec}/${e.type}`} entry={e} />
          ))}
        </ul>
      )}
    </div>
  );
}
