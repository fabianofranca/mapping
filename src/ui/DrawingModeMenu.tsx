import { t } from '../i18n';
import { ariaKeys } from '../app/shortcuts';
import { Button, Tooltip } from './controls';
import { axisLabel, drawingModeLabel } from './drawingModes';
import { Icon } from './icons';
import { PickerList, PickerOption } from './PickerList';
import { Popover } from './Popover';

// The drawing-mode button and its popover (stage #4347, decision 18), built on `Popover` + `PickerList`
// like the perspective picker. It knows no store: the caller gives the axes, the entry in force on each,
// and what to do on a pick, so the toolbar (the person's view) and the Catalog (VM3) share it.

const STOPS = '[role="option"], .drawing-view-action';

interface DrawingModeMenuProps {
  /** The axes to list (axis → its entries), in order. */
  readonly axes: ReadonlyMap<string, readonly string[]>;
  /** The entry in force on an axis: the one that gets the check. */
  readonly effective: (axis: string) => string | undefined;
  /** The project's entry on an axis: the row that gets the "project default" tag. Omitted: no tag. */
  readonly projectDefault?: (axis: string) => string | undefined;
  /** A line under an axis (a container that pins it); `null` for none. */
  readonly pinNote?: (axis: string) => string | null;
  readonly onPick: (axis: string, entry: string) => void;
  /** "Use the project's default"; omitted: the action is not shown. */
  readonly onClear?: () => void;
  /** The action is shown but cannot be used (there is nothing to clear). */
  readonly clearDisabled?: boolean;
  /** Heading and line at the top of the popover. */
  readonly heading?: string;
  readonly intro?: string;
  /** The button: the text before the value ("Drawing:"), the value, and its accessible name. */
  readonly prefix: string;
  readonly value: string;
  readonly buttonLabel: string;
  /** The tip of the button, and the shortcut it shows. */
  readonly tooltip?: string;
  readonly shortcut?: string;
  /** Accessible name of the list. */
  readonly listLabel: string;
}

interface AxisListProps extends Pick<
  DrawingModeMenuProps,
  'effective' | 'projectDefault' | 'pinNote' | 'onPick'
> {
  readonly axis: string;
  readonly entries: readonly string[];
  readonly titled: boolean;
  readonly close: () => void;
}

function AxisList({
  axis,
  entries,
  titled,
  effective,
  projectDefault,
  pinNote,
  onPick,
  close,
}: AxisListProps) {
  const now = effective(axis);
  const project = projectDefault?.(axis);
  const note = pinNote?.(axis) ?? null;
  return (
    <div role="group" aria-label={axisLabel(axis)}>
      {titled && (
        <div class="drawing-view-group" aria-hidden="true">
          {axisLabel(axis)}
        </div>
      )}
      {entries.map((entry) => (
        <PickerOption
          key={entry}
          rowClass="drawing-view-row"
          name={drawingModeLabel(entry)}
          selected={entry === now}
          onPick={() => {
            close();
            onPick(axis, entry);
          }}
        >
          {entry === project && (
            <span class="drawing-view-row-tag">{t('drawingView.projectTag')}</span>
          )}
        </PickerOption>
      ))}
      {note !== null && <p class="drawing-view-pin">{note}</p>}
    </div>
  );
}

function MenuBody(props: DrawingModeMenuProps & { readonly close: () => void }) {
  const { axes, onClear, clearDisabled, heading, intro, listLabel, close } = props;
  return (
    <div class="drawing-view-menu">
      {(heading !== undefined || intro !== undefined) && (
        <div class="drawing-view-head">
          {heading !== undefined && <div class="drawing-view-heading">{heading}</div>}
          {intro !== undefined && <p class="drawing-view-intro">{intro}</p>}
        </div>
      )}
      <PickerList
        class="drawing-view-list"
        label={listLabel}
        stops={STOPS}
        actionsClass="drawing-view-actions"
        actions={
          onClear !== undefined && (
            <Button
              class="drawing-view-action"
              disabled={clearDisabled === true}
              onClick={() => {
                close();
                onClear();
              }}
            >
              {t('drawingView.useProject')}
            </Button>
          )
        }
      >
        {[...axes].map(([axis, entries]) => (
          <AxisList
            key={axis}
            axis={axis}
            entries={entries}
            titled={axes.size > 1}
            effective={props.effective}
            projectDefault={props.projectDefault}
            pinNote={props.pinNote}
            onPick={props.onPick}
            close={close}
          />
        ))}
      </PickerList>
    </div>
  );
}

export function DrawingModeMenu(props: DrawingModeMenuProps) {
  const { prefix, value, buttonLabel, tooltip, shortcut, listLabel } = props;
  return (
    <Popover
      class="drawing-view-picker"
      label={listLabel}
      trigger={({ open, toggle }) => (
        <Tooltip label={tooltip ?? buttonLabel} shortcut={shortcut} suppressed={open}>
          {/* Exception to Button: select-like trigger (menu-trigger) (docs/DESIGN-SYSTEM.md, "Loose buttons") */}
          <button
            type="button"
            class="menu-trigger drawing-view-trigger"
            aria-label={buttonLabel}
            aria-haspopup="listbox"
            aria-expanded={open}
            aria-keyshortcuts={ariaKeys(shortcut)}
            onClick={toggle}
          >
            <span class="drawing-view-prefix">{prefix}</span>
            <span class="drawing-view-value">{value}</span>
            <span class="drawing-view-chevron" aria-hidden="true">
              <Icon name="chevronDown" />
            </span>
          </button>
        </Tooltip>
      )}
    >
      {(close) => <MenuBody {...props} close={close} />}
    </Popover>
  );
}
