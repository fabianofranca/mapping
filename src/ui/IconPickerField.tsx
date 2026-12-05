import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import { parseIconsText, type IconPath, type IconSet } from '../model/components/icons';
import { isIconValue } from '../model/specStyles';
import type { ActionResult } from '../store/history';
import { Button, TextField } from './controls';
import { useEditor } from './EditorContext';
import { Popover } from './Popover';

interface IconPickerFieldProps {
  /** Accessible name of the control. */
  readonly label: string;
  readonly id?: string;
  readonly value: string | null;
  /** The library's icon set; without it the field is a text box (the name is typed). */
  readonly iconSet: IconSet | undefined;
  readonly required: boolean;
  readonly readOnly: boolean;
  readonly invalid?: boolean;
  readonly title?: string;
  /** Saves the value (`null` clears). */
  readonly onSet: (value: string | null) => ActionResult;
}

/** The paint of a path: the text color unless the icon gives its own plain color. */
function paintOf(value: IconPath['fill'] | IconPath['stroke']): string {
  return typeof value === 'string' ? value : 'currentColor';
}

/** One icon of the set drawn as an inline SVG (an unknown name draws nothing). */
function IconGlyph({ set, name }: { readonly set: IconSet; readonly name: string }) {
  const def = Object.hasOwn(set.icons, name) ? set.icons[name] : undefined;
  if (def === undefined) return <span class="icon-glyph" aria-hidden="true" />;
  const [w, h] = def.viewBox ?? set.viewBox;
  return (
    <svg class="icon-glyph" viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      {def.paths.map((p, i) => {
        const stroked = p.stroke !== undefined && p.stroke !== false;
        const filled = p.fill === true || typeof p.fill === 'string' || !stroked;
        return (
          <path
            key={i}
            d={p.d}
            fill={filled ? paintOf(p.fill) : 'none'}
            stroke={stroked ? paintOf(p.stroke) : 'none'}
            stroke-width={p.width}
            stroke-linecap={p.cap}
            stroke-linejoin={p.join}
            fill-rule={p.fillRule}
          />
        );
      })}
    </svg>
  );
}

/** The icon set of the specialization the annotation's type comes from (`undefined` without one). */
export function useIconSetOf(specId: string | undefined): IconSet | undefined {
  const { derived } = useEditor();
  const text =
    specId === undefined ? undefined : derived.catalog.value.get(specId)?.iconsText;
  return useMemo(() => {
    if (text === undefined) return undefined;
    const parsed = parseIconsText(text);
    return parsed.ok ? parsed.set : undefined;
  }, [text]);
}

const NONE = '';

/** The options of the grid: "None" (optional field) and the names that match the search. */
function visibleOptions(
  set: IconSet,
  query: string,
  required: boolean,
): readonly string[] {
  const needle = query.trim().toLowerCase();
  const names = Object.keys(set.icons)
    .filter((name) => name.includes(needle))
    .sort();
  return required ? names : [NONE, ...names];
}

interface GridProps {
  readonly set: IconSet;
  readonly value: string | null;
  readonly required: boolean;
  readonly onPick: (name: string | null) => void;
}

/** The panel: search box and the grid of options (arrows move, Enter picks). */
function IconGrid({ set, value, required, onPick }: GridProps) {
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => search.current?.focus(), []);
  const options = visibleOptions(set, query, required);
  const move = (from: HTMLElement | null, step: number) => {
    const items = [
      ...(grid.current?.querySelectorAll<HTMLElement>('[role=option]') ?? []),
    ];
    const at = from === null ? -1 : items.indexOf(from);
    const next = Math.min(items.length - 1, Math.max(0, at + step));
    items[next]?.focus();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const steps: Record<string, number> = {
      ArrowDown: 1,
      ArrowRight: 1,
      ArrowUp: -1,
      ArrowLeft: -1,
    };
    const step = steps[e.key];
    if (step === undefined) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    const inGrid = target?.getAttribute('role') === 'option';
    // In the search box only Down enters the grid: Left, Right and Up edit the text.
    if (!inGrid && e.key !== 'ArrowDown') return;
    e.preventDefault();
    move(inGrid ? target : null, step);
  };
  return (
    <div class="icon-picker" onKeyDown={onKeyDown}>
      <TextField
        inputRef={search}
        type="search"
        role="searchbox"
        size="sm"
        aria-label={t('typed.iconSearch')}
        placeholder={t('typed.iconSearch')}
        value={query}
        onInput={(e) => setQuery(e.currentTarget.value)}
      />
      <div
        class="icon-picker-grid"
        role="listbox"
        aria-label={t('typed.iconList')}
        ref={grid}
      >
        {options.map((name) => (
          <Button
            key={name}
            variant="ghost"
            size="sm"
            role="option"
            class="icon-picker-option"
            aria-label={name === NONE ? t('typed.iconNone') : name}
            aria-selected={name === NONE ? value === null : name === value}
            title={name === NONE ? t('typed.iconNone') : name}
            onClick={() => onPick(name === NONE ? null : name)}
          >
            {name === NONE ? (
              <span class="icon-picker-none">{t('typed.iconNone')}</span>
            ) : (
              <IconGlyph set={set} name={name} />
            )}
          </Button>
        ))}
        {options.length === (required ? 0 : 1) && (
          <p class="muted icon-picker-empty">{t('typed.iconEmpty')}</p>
        )}
      </div>
    </div>
  );
}

/** Text box used when the library has no icon set: the name (or `<pack>:<name>`) is typed. */
function IconTextField({
  label,
  id,
  value,
  required,
  readOnly,
  invalid = false,
  title,
  onSet,
}: IconPickerFieldProps) {
  const [error, setError] = useState<string | null>(null);
  const commit = (typed: string): boolean => {
    const text = typed.trim();
    if (text !== '' && !isIconValue(text)) {
      setError(t('typed.invalidIcon'));
      return false;
    }
    const result = onSet(text === '' ? null : text);
    setError(result.ok ? null : t('typed.invalidValue'));
    return result.ok;
  };
  return (
    <>
      <TextField
        id={id}
        size="sm"
        invalid={invalid || error !== null}
        title={title}
        aria-label={label}
        aria-required={required}
        disabled={readOnly}
        value={value ?? ''}
        onCommit={commit}
      />
      {error !== null && (
        <p class="field-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/**
 * Editor of an `icon` field: a button with the current icon that opens a grid of the library's set,
 * with a search box and a "None" entry. A `<pack>:<name>` value shows as text.
 */
export function IconPickerField(props: IconPickerFieldProps) {
  const { label, id, value, iconSet, required, readOnly, invalid = false, onSet } = props;
  if (iconSet === undefined) return <IconTextField {...props} />;
  const shown = value ?? t('typed.iconNone');
  return (
    <Popover
      class="icon-picker-host"
      label={label}
      trigger={({ open, toggle }) => (
        <Button
          id={id}
          size="sm"
          class={invalid ? 'icon-picker-trigger is-invalid' : 'icon-picker-trigger'}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-invalid={invalid}
          aria-label={`${label}: ${shown}`}
          disabled={readOnly}
          onClick={toggle}
        >
          {value !== null && !value.includes(':') && (
            <IconGlyph set={iconSet} name={value} />
          )}
          <span class="icon-picker-name">{shown}</span>
        </Button>
      )}
    >
      {(close) => (
        <IconGrid
          set={iconSet}
          value={value}
          required={required}
          onPick={(name) => {
            const result = onSet(name);
            if (result.ok) close();
          }}
        />
      )}
    </Popover>
  );
}
