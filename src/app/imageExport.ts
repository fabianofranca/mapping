// "Export image…": the PNG of a marking, a selection of markings, or a whole container: the file's crop, or the
// drawn components (stage #4056), at the full size of the original pixels, through "Save as" or a download. A read: it never writes the
// project (it reads `store.committed`, like `copyCrop`).
import { messagePath } from '../model/quotedName';
import { t } from '../i18n';
import {
  type DrawnBackground,
  renderDrawnExport,
} from '../canvas/components/drawnExport';
import type { LayerDrawing } from '../canvas/components/componentLayer';
import { sharedRemoteImageSource } from '../canvas/components/remoteImages';
import { readCanvasTokens } from '../canvas/theme';
import {
  containerBackgroundColor,
  containerExportTarget,
  exportImageName,
  imageExportTarget,
  mirrorSource,
  projectIndex,
  shortCode,
  type ImageExportRefusal,
  type ImageExportSubject,
  type ImageExportTarget,
  type Project,
  type ProjectContainer,
  type Rect,
} from '../model';
import { cropToPng } from '../storage/imageCrop';
import { canSaveWithPicker, downloadFile, saveBlobWithPicker } from '../storage/share';
import { isItemSelected, peekSelectedItems, showToast } from '../store/ui';
import { withViewDrawingMode } from '../store/viewDrawingMode';
import { personPhotosOf } from '../storage/personPhotos';
import type { EditorContextValue } from '../ui/EditorContext';
import { reportError } from '../utils/report';

const PNG = 'image/png';

/**
 * The markings an "Export image…" from `markingId`'s menu exports: every selected marking when
 * that one is in the selection, otherwise it alone. Selected arrows and containers have no pixels
 * of their own to crop and are ignored.
 */
export function exportMarkingIds(
  editor: Pick<EditorContextValue, 'ui'>,
  markingId: string,
): readonly string[] {
  const items = peekSelectedItems(editor.ui);
  if (!isItemSelected(items, { kind: 'marking', id: markingId })) return [markingId];
  return items.filter((i) => i.kind === 'marking').map((i) => i.id);
}

/** What "Export image…" would export for `markingIds` in `project` (the committed one): the target or why not. */
export function exportTargetIn(
  project: Project | null,
  markingIds: readonly string[],
): ImageExportTarget {
  if (!project) return { ok: false, reason: 'not-in-project' };
  return imageExportTarget(project, markingIds);
}

/** What "Export image…" would export for a whole container of `project` (the committed one). */
export function containerTargetIn(
  project: Project | null,
  containerId: string,
): ImageExportTarget {
  if (!project) return { ok: false, reason: 'not-in-project' };
  return containerExportTarget(project, containerId);
}

/** The i18n key of the tooltip that says why the item is disabled. */
export function exportRefusalKey(
  reason: ImageExportRefusal,
):
  'export.image.differentImages' | 'export.image.notDrawn' | 'export.image.notInProject' {
  if (reason === 'different-images') return 'export.image.differentImages';
  return reason === 'not-drawn' ? 'export.image.notDrawn' : 'export.image.notInProject';
}

interface ExportPlan {
  readonly target: Extract<ImageExportTarget, { ok: true }>;
  readonly container: ProjectContainer | null;
  readonly name: string;
}

/** A mirror with no name of its own has no file either: its export name comes from its original. */
function namedFor(project: Project, container: ProjectContainer): ProjectContainer {
  return container.name === null
    ? (mirrorSource(project, container.id) ?? container)
    : container;
}

function planExport(
  project: Project,
  target: ImageExportTarget,
  subject: ImageExportSubject,
): ExportPlan | null {
  if (!target.ok) return null;
  const { space } = target;
  const index = projectIndex(project);
  const container =
    space.kind === 'container' ? (index.containers.get(space.containerId) ?? null) : null;
  const page =
    space.kind === 'canvas'
      ? project.pages.find((p) => p.id === space.pageId)
      : undefined;
  const named = container
    ? namedFor(project, container)
    : page
      ? { name: page.name, file: null }
      : null;
  if (!named) return null;
  return {
    target,
    container,
    name: exportImageName(named, subject, t('export.image.selectionWord')),
  };
}

function markingSubject(
  project: Project,
  markingIds: readonly string[],
): ImageExportSubject | null {
  const first = markingIds[0];
  if (first === undefined) return null;
  return markingIds.length === 1
    ? { kind: 'one', code: shortCode(project, 'm', first) }
    : { kind: 'many', count: markingIds.length };
}

/** The rect a drawing covers in its space: the screen-anchored one's, or its marking's. */
function drawingRect(project: Project, d: LayerDrawing): Rect | null {
  return d.screen?.rect ?? projectIndex(project).markings.get(d.markingId)?.rect ?? null;
}

function intersects(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  );
}

/** Decision 7: a container with a file is cropped, byte for byte, unless a drawing reaches into the region. */
function needsDrawing(
  project: Project,
  plan: ExportPlan,
  drawings: ReadonlyMap<string, LayerDrawing>,
): boolean {
  const { container, target } = plan;
  if (container === null || container.file === null) return true;
  const { markings } = projectIndex(project);
  for (const d of drawings.values()) {
    if (d.containerId !== container.id || d.hidden) continue;
    // A floating marking is never drawn into the export, so it cannot stop the exact crop.
    if (markings.get(d.markingId)?.floating) continue;
    const rect = drawingRect(project, d);
    if (rect && intersects(rect, target.rect)) return true;
  }
  return false;
}

/**
 * The drawings the export may draw: a canvas export keeps only those of its page (every canvas marking has a
 * `null` container, whatever page it is on), a container export keeps them all (the renderer filters by space).
 */
function pageDrawings(
  project: Project,
  plan: ExportPlan,
  drawings: ReadonlyMap<string, LayerDrawing>,
): ReadonlyMap<string, LayerDrawing> {
  const { space } = plan.target;
  if (space.kind !== 'canvas') return drawings;
  const { pageOf } = projectIndex(project);
  const kept = new Map<string, LayerDrawing>();
  for (const [id, d] of drawings) {
    const page = d.containerId === null ? pageOf.get(d.markingId) : undefined;
    if (d.containerId !== null || page === space.pageId) kept.set(id, d);
  }
  return kept;
}

/** What is behind the drawings: the container's file, its background color, or nothing (the canvas). */
async function backgroundOf(
  editor: EditorContextValue,
  project: Project,
  container: ProjectContainer | null,
): Promise<DrawnBackground> {
  if (container === null) return null;
  // A mirror has neither file nor background: it shows its original's (stage #5513).
  if (container.file !== null) {
    return { kind: 'file', data: await readContainerFile(editor, container.file) };
  }
  const color = containerBackgroundColor(project, container.id);
  return color === null ? null : { kind: 'color', color };
}

async function readContainerFile(
  editor: EditorContextValue,
  file: string,
): Promise<Blob> {
  const data = await editor.session.readImage(file);
  if (!data) throw new Error(`image file missing: ${messagePath(file)}`);
  return data;
}

/** The package-image resolver and its notifier, when the session has the package cache. */
function packageImageOptions(session: EditorContextValue['session']) {
  const images = session.components.images;
  return {
    packageImage: (specId: string, asset: string) => images.resolve(specId, asset),
    subscribePackage: (listener: (key: string) => void) => images.subscribe(listener),
  };
}

/** The mention chips' photo resolver and its notifier: the session's people store, decoded once. */
function personPhotoOptions(session: EditorContextValue['session']) {
  const photos = personPhotosOf(session.people);
  return {
    personPhoto: (id: string) => photos.resolve(id),
    subscribePersonPhoto: (listener: (id: string) => void) => photos.subscribe(listener),
  };
}

/** The PNG of the region: the file's crop, or the drawn composition (decisions 5 to 10 of #4056). */
async function renderPng(
  editor: EditorContextValue,
  project: Project,
  plan: ExportPlan,
  onLeftOut: () => void,
): Promise<Blob> {
  const { container, target } = plan;
  const original = container && mirrorSource(project, container.id);
  const drawings = pageDrawings(project, plan, editor.derived.viewDrawingsOf(project));
  if (!needsDrawing(project, plan, drawings)) {
    const file = container?.file;
    return cropToPng(await readContainerFile(editor, file ?? ''), target.rect, null);
  }
  const remote = sharedRemoteImageSource();
  const result = await renderDrawnExport({
    region: target.rect,
    background: await backgroundOf(
      editor,
      withViewDrawingMode(project, editor.ui.viewDrawingMode.value),
      original ?? container,
    ),
    drawings,
    spaceId: container?.id ?? null,
    ...(original ? { mirrorOf: original.id } : {}),
    floating: new Set(project.markings.filter((m) => m.floating).map((m) => m.id)),
    remoteImage: (url) => remote.resolve(url),
    subscribeRemote: (listener) => remote.subscribe(listener),
    palette: readCanvasTokens().component,
    ...packageImageOptions(editor.session),
    ...personPhotoOptions(editor.session),
  });
  if (result.leftOut) onLeftOut();
  return result.blob;
}

/**
 * Exports the image of `markingIds` (components of one space, or any markings over one file; the menu disables the
 * item otherwise): the file's crop when no drawing reaches the region, else the drawn composition. "Save as" opens
 * straight from the call, before any `await` (the picker needs the click's user gesture); without the picker the
 * file is downloaded. A canceled picker is silent.
 */
export async function exportMarkingsImage(
  editor: EditorContextValue,
  markingIds: readonly string[],
): Promise<void> {
  const project = editor.store.committed.peek();
  const subject = project ? markingSubject(project, markingIds) : null;
  const plan =
    project && subject
      ? planExport(project, exportTargetIn(project, markingIds), subject)
      : null;
  if (project && plan) await runPlan(editor, project, plan);
}

/** Exports the whole container `containerId` of the committed project (its background and its components). */
export async function exportContainerImage(
  editor: EditorContextValue,
  containerId: string,
): Promise<void> {
  const project = editor.store.committed.peek();
  const plan = project
    ? planExport(project, containerTargetIn(project, containerId), { kind: 'container' })
    : null;
  if (project && plan) await runPlan(editor, project, plan);
}

async function runPlan(
  editor: EditorContextValue,
  project: Project,
  plan: ExportPlan,
): Promise<void> {
  let leftOut = false;
  const png = renderPng(editor, project, plan, () => {
    leftOut = true;
  });
  // Only marks the promise as handled while "Save as" opens; the consumer below reports once.
  png.catch(() => undefined);
  const outcome = await runExport(plan.name, png);
  if (outcome === 'cancelled') return;
  const message = t(OUTCOME_TOAST[outcome]);
  showToast(
    editor.ui,
    leftOut && outcome !== 'failed'
      ? `${message} ${t('export.image.remoteLeftOut')}`
      : message,
  );
}

type ExportOutcome = 'saved' | 'downloaded' | 'failed' | 'cancelled';

const OUTCOME_TOAST = {
  saved: 'export.image.done',
  downloaded: 'export.image.downloaded',
  failed: 'export.image.failed',
} as const;

/** Writes the PNG through the picker (it reports its own failures) or a download (reported here). */
async function runExport(name: string, png: Promise<Blob>): Promise<ExportOutcome> {
  if (canSaveWithPicker()) {
    return saveBlobWithPicker(name, PNG, png);
  }
  try {
    downloadFile(new File([await png], name, { type: PNG }));
    return 'downloaded';
  } catch (e) {
    reportError('export.image', e);
    return 'failed';
  }
}
