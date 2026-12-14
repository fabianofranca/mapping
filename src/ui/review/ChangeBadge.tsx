import { t } from '../../i18n';
import type { ChangeType, EntryKind } from '../../model';

// The text badge of a change row (stage #5229, RV2, D2): "Novo" in success colors, "Alterado" in
// warning colors, "Removido" in danger colors. It replaces the leading glyph of the kind in the change
// list and the change tree; the glyph stays in the canvas legend (D23).

/** The badge a change type gets: created is new, removed is removed, anything else is changed. */
export function badgeKindOf(type: ChangeType): EntryKind {
  if (type === 'created') return 'new';
  return type === 'removed' ? 'removed' : 'changed';
}

/** The word of a badge ("New", "Changed", "Removed"). */
export function badgeWord(kind: EntryKind): string {
  return t(`review.badge.${kind}`);
}

export function ChangeBadge({
  kind,
  label,
}: {
  readonly kind: EntryKind;
  /** Another text for the badge (the History's "New in this commit"). */
  readonly label?: string;
}) {
  return (
    <span class="change-badge" data-kind={kind} data-badge={kind}>
      {label ?? badgeWord(kind)}
    </span>
  );
}
