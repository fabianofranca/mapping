import { useLayoutEffect, useRef } from 'preact/hooks';
import { t } from '../i18n';
import { isFiltered, setCanvasFilter, toggleDrawings } from '../store/canvasFilter';
import { Choice, IconButton } from './controls';
import { useEditor } from './EditorContext';
import { FOCUSABLE } from './focus';
import { Popover } from './Popover';

// The canvas filter (stage #3181): the eye of the canvas bar and the "Show on canvas" popover it
// opens, the same in View and in Edit, with the elements and the specializations with drawings.

type Flag = 'containers' | 'images' | 'outline' | 'names' | 'arrows';

const ELEMENTS: readonly {
  readonly flag: Flag;
  readonly label:
    | 'view.containers'
    | 'view.images'
    | 'view.outline'
    | 'view.names'
    | 'view.panelArrows';
  readonly hint?: 'view.panelArrowsHint';
}[] = [
  { flag: 'containers', label: 'view.containers' },
  { flag: 'images', label: 'view.images' },
  { flag: 'outline', label: 'view.outline' },
  { flag: 'names', label: 'view.names' },
  { flag: 'arrows', label: 'view.panelArrows', hint: 'view.panelArrowsHint' },
];

/** The panel content; on mount, takes focus to the first control. */
function PanelBody() {
  const { ui, derived } = useEditor();
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    root.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
  }, []);
  const filter = ui.canvasFilter.value;
  const specs = derived.drawingSpecs.value;
  return (
    <div class="view-panel" ref={root}>
      <h2 class="view-panel-title">{t('view.panelTitle')}</h2>
      <div class="view-panel-group" role="group" aria-label={t('view.groupElements')}>
        <h3 class="view-panel-heading">{t('view.groupElements')}</h3>
        {ELEMENTS.map(({ flag, label, hint }) => (
          <Choice
            key={flag}
            label={t(label)}
            hint={hint ? t(hint) : undefined}
            checked={filter[flag]}
            onChange={(e) => setCanvasFilter(ui, { [flag]: e.currentTarget.checked })}
          />
        ))}
      </div>
      {specs.length > 0 && (
        <div class="view-panel-group" role="group" aria-label={t('view.groupDrawings')}>
          <h3 class="view-panel-heading">{t('view.groupDrawings')}</h3>
          {specs.map((spec) => (
            <Choice
              key={spec.specId}
              label={
                <span class="view-panel-layer">
                  <span
                    class="layer-dot"
                    aria-hidden="true"
                    style={{ '--layer-color': spec.color }}
                  />
                  {spec.name}
                </span>
              }
              checked={!filter.hiddenDrawings.has(spec.specId)}
              onChange={() => toggleDrawings(ui, spec.specId)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** The eye (the bar binds it to this ref), to give focus back to it. */
export const eyeButton: { current: HTMLButtonElement | null } = { current: null };

/** The "⋯" of the canvas bar (`OverflowMenu`), which holds the place of hidden buttons. */
export const overflowButton: { current: HTMLButtonElement | null } = { current: null };

/** Did the narrow bar hide the eye (`.canvas-bar-low` with no box)? */
function lowHidden(): boolean {
  const low = eyeButton.current?.closest('[data-canvas-low]');
  return !!low && getComputedStyle(low).display === 'none';
}

/** Where focus returns to: the eye, or the "⋯" if the narrow bar hid the button. */
export function eyeControl(): HTMLElement | null {
  return lowHidden() ? overflowButton.current : eyeButton.current;
}

/** Focus is inside the panel or lost (on the page): a close by scroll or resize leaves another field's focus alone. */
function focusWasHere(): boolean {
  const active = document.activeElement;
  return (
    active === null ||
    active === document.body ||
    active.closest('[role="dialog"]') !== null
  );
}

/**
 * The eye of the canvas bar (always enabled; accent dot while something is unchecked) and the
 * "Show on canvas" panel it opens. Closing the panel gives focus back to the eye, or to the "⋯"
 * when the narrow bar hides the eye.
 */
export function CanvasFilterPanel() {
  const { ui } = useEditor();
  const onOpenChange = (next: boolean) => {
    ui.viewPanel.value = next;
    if (!next && focusWasHere()) eyeControl()?.focus();
  };
  return (
    <Popover
      class="view-panel-host"
      align="end"
      label={t('view.panelTitle')}
      panelClass="view-panel-popover"
      anchor={() => (lowHidden() ? overflowButton.current : null)}
      open={ui.viewPanel.value}
      onOpenChange={onOpenChange}
      trigger={({ open, toggle }) => (
        // Only the button yields in the narrow bar; the panel (outside the group) stays renderable.
        <span class="canvas-bar-low" data-canvas-low>
          <IconButton
            icon="eye"
            label={t('view.panelOpen')}
            aria-haspopup="dialog"
            aria-expanded={open}
            marked={isFiltered(ui.canvasFilter.value)}
            tooltipSuppressed={open}
            buttonRef={eyeButton}
            onClick={toggle}
          />
        </span>
      )}
    >
      <PanelBody />
    </Popover>
  );
}
