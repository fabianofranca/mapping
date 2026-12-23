import { t } from '../i18n';
import type { Arrow, Layer, Marking, Project } from '../model';
import { Icon } from './icons';
import { arrowShort, markingLabel } from './labels';

/** The layer tag (dot and name) of the Incomplete and Warnings tables. */
export function LayerCell({ layer }: { readonly layer: Layer }) {
  return (
    <span class="list-layer-tag" style={{ '--layer-color': layer.color }}>
      <span class="layer-dot" aria-hidden="true" />
      <span class="list-layer-name" title={layer.name}>
        {layer.name}
      </span>
    </span>
  );
}

/** Membership path of the marking, with the arrow (if any) at the end: "Origin › → Destination". */
export function markingPathLabel(
  project: Project,
  path: readonly Marking[],
  arrow?: Arrow,
): string {
  return [
    ...path.map((m) => markingLabel(project, m)),
    ...(arrow ? [arrowShort(project, arrow)] : []),
  ].join(t('marking.pathSeparator'));
}

interface MarkingCellProps {
  /** The visible text (path or name). */
  readonly label: string;
  /** The button's accessible name. */
  readonly name: string;
  readonly arrow?: boolean;
  readonly current?: boolean;
  readonly needsReview?: boolean;
}

/** The first column's button: the marking (or arrow) that the row describes. */
export function MarkingCell({
  label,
  name,
  arrow,
  current,
  needsReview,
}: MarkingCellProps) {
  return (
    <button
      type="button"
      class="list-marking"
      aria-current={current || undefined}
      aria-label={name}
    >
      {arrow && <Icon name="arrow" />}
      {needsReview && (
        <span class="tree-warning" title={t('marking.needsReview')}>
          ⚠{' '}
        </span>
      )}
      {label}
    </button>
  );
}
