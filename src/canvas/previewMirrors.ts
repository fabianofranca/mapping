// The mirrors of a read-only preview (stage #5513). Its project is cut to the item's group, which
// leaves a mirror's original out: it is read back from the project the cut came from.
import { hasMirrors, refPreviewProject, type Project } from '../model';
import type { Mirrors } from './components/mirrorDrawing';
import { mirrorPaintOf, type MirrorPaint } from './mirrorPaint';

export interface PreviewMirrors extends MirrorPaint {
  readonly mirrors: Mirrors;
}

/**
 * What the mirrors of `cut` (the preview of `itemId`) are painted from, or `null` without mirrors.
 * `sources` are the projects the cut may come from: its own is the one that gives this very cut.
 */
export function previewMirrors(
  cut: Project,
  itemId: string,
  sources: () => readonly (Project | null | undefined)[],
): PreviewMirrors | null {
  if (!hasMirrors(cut)) return null;
  const source = sources().find((p) => p && refPreviewProject(p, itemId) === cut);
  if (!source) return null;
  const mirrors = new Map(
    cut.containers.flatMap((c) =>
      c.mirrorOf == null ? [] : [[c.id, c.mirrorOf] as const],
    ),
  );
  return { mirrors, ...mirrorPaintOf(cut, source, mirrors) };
}
