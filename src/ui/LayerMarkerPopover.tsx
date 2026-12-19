import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../i18n';
import {
  annotationsOf,
  roleLabelOf,
  typeName,
  type Annotation,
  type Layer,
} from '../model';
import { goToAnnotation, type LayerMarkerPopoverState } from '../store/ui';
import { Button } from './controls';
import { useEditor } from './EditorContext';
import { LayerIcon } from './LayerIcon';
import { focusCanvasArea } from './toolWindowLayout';
import { annotationSummary } from './typedText';

// The layer marker's popover (stage #5127, LM6, decisions 17, 33 and 34): the items of one or more layers on one
// marking, beside the marking and never over it. A row opens the item in Details; in Edit the section ends with the
// add button. Opened by a click on a pill (`ui.layerMarkerPopover`), closed by Esc, a click outside, a pan or zoom (the
// canvas controller), a change of mode or the marking leaving the drawn project.

/** Minimum gap between the popover and the window edge. */
const EDGE = 8;
/** Space between the marking and the popover. */
const GAP = 8;

/** The row's text: the role name, the type name (a free annotation has none) and the summary, joined by " · ". */
function rowText(
  project: Parameters<typeof roleLabelOf>[0],
  annotation: Annotation,
): string {
  return [
    roleLabelOf(project, annotation),
    typeName(project, annotation),
    annotationSummary(project, annotation),
  ]
    .filter((part) => part !== null && part !== '')
    .join(' · ');
}

/**
 * Places the panel to the right of the marking's box, to its left when there is no room, and inside the window
 * vertically. `data-side` tells which side it took (for the tests and the cloud tester).
 */
function place(el: HTMLElement, box: LayerMarkerPopoverState['box']): void {
  const width = globalThis.innerWidth || document.documentElement.clientWidth;
  const height = globalThis.innerHeight || document.documentElement.clientHeight;
  const right = box.x + box.width + GAP;
  const fitsRight = right + el.offsetWidth + EDGE <= width;
  const left = Math.max(EDGE, box.x - GAP - el.offsetWidth);
  el.dataset.side = fitsRight ? 'right' : 'left';
  el.style.left = `${fitsRight ? right : left}px`;
  el.style.top = `${Math.max(EDGE, Math.min(box.y, height - el.offsetHeight - EDGE))}px`;
}

function Section({
  layer,
  markingId,
  canAdd,
  onOpen,
  onAdd,
}: {
  readonly layer: Layer;
  readonly markingId: string;
  readonly canAdd: boolean;
  readonly onOpen: (annotation: Annotation) => void;
  readonly onAdd: (layer: Layer) => void;
}) {
  const { review } = useEditor();
  const project = review.derived.shownProject.value;
  if (!project) return null;
  const items = annotationsOf(project, markingId, layer.id);
  if (items.length === 0) return null;
  return (
    <section
      class="layer-marker-section"
      aria-label={layer.name}
      style={{ '--layer-color': layer.color }}
    >
      <header class="layer-marker-header">
        <LayerIcon project={project} layer={layer} />
        <span class="layer-marker-name">{layer.name}</span>
        <span class="layer-marker-count muted">
          {t('layerMarker.popover.count', { count: items.length })}
        </span>
      </header>
      <div class="menu-items">
        {items.map((annotation) => (
          <Button key={annotation.id} onClick={() => onOpen(annotation)}>
            {rowText(project, annotation)}
          </Button>
        ))}
        {canAdd && (
          <Button onClick={() => onAdd(layer)}>
            {t('layerMarker.popover.add', { layer: layer.name })}
          </Button>
        )}
      </div>
    </section>
  );
}

/** The popover itself; renders nothing while `ui.layerMarkerPopover` is `null`. */
export function LayerMarkerPopover() {
  const { ui, store, review } = useEditor();
  const state = ui.layerMarkerPopover.value;
  const project = review.derived.shownProject.value;
  const editing = ui.editing.value;
  const mode = ui.mode.value;
  const panel = useRef<HTMLDivElement>(null);
  const close = () => {
    ui.layerMarkerPopover.value = null;
  };
  // The marking left the drawn project, or the layers listed have no item on it any more (undo, delete, MCP).
  const gone =
    state !== null &&
    (project === null ||
      !state.layerIds.some(
        (id) => annotationsOf(project, state.markingId, id).length > 0,
      ));

  // A change of mode closes it (not the mount: the first run has nothing to compare with); so does the marking
  // leaving the drawn project.
  const modeKey = `${editing}|${mode}`;
  const lastMode = useRef(modeKey);
  useEffect(() => {
    if (lastMode.current === modeKey) return;
    lastMode.current = modeKey;
    if (ui.layerMarkerPopover.peek() !== null) close();
    // `close` only writes to a stable signal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modeKey]);
  useEffect(() => {
    if (gone) close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone]);

  // Beside the marking, and focus in on open.
  useLayoutEffect(() => {
    const el = panel.current;
    if (!state || !el) return;
    place(el, state.box);
    el.querySelector<HTMLElement>('button')?.focus();
  }, [state]);

  // The listeners enter with the popover, with no gap for a click outside.
  useLayoutEffect(() => {
    if (!state) return;
    const onDown = (e: PointerEvent) => {
      if (!panel.current?.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
      focusCanvasArea();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey, true);
    // A resize leaves the popover off its marking: it closes, as the context menu does.
    globalThis.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey, true);
      globalThis.removeEventListener('resize', close);
    };
    // `close` only writes to a stable signal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  if (!state || !project || gone) return null;
  // Edit only: not View, not a review, not a read-only project.
  const canAdd = editing && !store.locked.value && review.proposalId.value === null;
  const layers = state.layerIds
    .map((id) => project.layers.find((l) => l.id === id))
    .filter((l): l is Layer => l !== undefined);

  const open = (annotation: Annotation) => {
    close();
    goToAnnotation(ui, annotation, null, project);
  };
  const add = (layer: Layer) => {
    close();
    ui.selection.value = { kind: 'marking', id: state.markingId };
    ui.pendingLayerAdd.value = {
      markingId: state.markingId,
      layerId: layer.id,
      at: performance.now(),
    };
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const rows = [...(panel.current?.querySelectorAll<HTMLElement>('button') ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    const step = e.key === 'ArrowDown' ? 1 : -1;
    rows[(at + step + rows.length) % rows.length]?.focus();
  };

  return (
    <div
      class="popover layer-marker-popover"
      role="dialog"
      aria-label={t('layerMarker.popover.label')}
      ref={panel}
      onKeyDown={onKeyDown}
    >
      {layers.map((layer) => (
        <Section
          key={layer.id}
          layer={layer}
          markingId={state.markingId}
          canAdd={canAdd}
          onOpen={open}
          onAdd={add}
        />
      ))}
    </div>
  );
}
