import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import { parseIconsText, type IconPath, type IconSet } from '../model/components/icons';
import { isIconValue } from '../model/specStyles';
import type { ProjectIconPack } from '../model';
import type { ActionResult } from '../store/history';
import { Button, TextField } from './controls';
import { useEditor } from './EditorContext';
import { Popover } from './Popover';

interface IconPickerFieldProps {
  /** Accessible name of the control. */
  readonly label: string;
  readonly id?: string;
  readonly value: string | null;
  /** The library's icon set; without it (and without packs) the field is a text box (the name is typed). */
  readonly iconSet: IconSet | undefined;
  /** The project's icon packs, offered in their own sections: their icons are written `<pack>:<name>`. */
  readonly iconPacks?: readonly ProjectIconPack[] | undefined;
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

/**
 * One icon of the set drawn as an inline SVG (an unknown name draws nothing). `mono` draws it in `currentColor` only,
 * ignoring the icon's own colors (the layer icon takes the layer color, stage #5127, decision 24).
 */
export function IconGlyph({
  set,
  name,
  mono = false,
  class: className = 'icon-glyph',
}: {
  readonly set: IconSet;
  readonly name: string;
  readonly mono?: boolean;
  readonly class?: string;
}) {
  const def = Object.hasOwn(set.icons, name) ? set.icons[name] : undefined;
  if (def === undefined) return <span class={className} aria-hidden="true" />;
  const [w, h] = def.viewBox ?? set.viewBox;
  return (
    <svg class={className} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      {def.paths.map((p, i) => {
        const stroked = p.stroke !== undefined && p.stroke !== false;
        const filled = p.fill === true || typeof p.fill === 'string' || !stroked;
        return (
          <path
            key={i}
            d={p.d}
            fill={filled ? (mono ? 'currentColor' : paintOf(p.fill)) : 'none'}
            stroke={stroked ? (mono ? 'currentColor' : paintOf(p.stroke)) : 'none'}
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

/** A block of the grid: the library's set or one pack, with the prefix its values carry (`<pack>:`). */
export interface IconSection {
  readonly key: string;
  /** The section heading; `null` when the library's set is the only one (the grid stays flat). */
  readonly title: string | null;
  readonly set: IconSet;
  readonly prefix: string;
  /** What an option shows and the search reads in place of `prefix` (a section whose values carry a longer encoding). */
  readonly shown?: string;
}

/** The packs that can be picked from: a pack whose file is missing or invalid, or has no icons, is left out. */
function usablePacks(packs: readonly ProjectIconPack[] | undefined): ProjectIconPack[] {
  return (packs ?? []).filter(
    (pack) => pack.icons !== null && Object.keys(pack.icons.icons).length > 0,
  );
}

/** The library's set and each usable pack, in sections (decision 32 of #4147). */
function sectionsOf(
  set: IconSet | undefined,
  packs: readonly ProjectIconPack[] | undefined,
): readonly IconSection[] {
  const usable = usablePacks(packs);
  const sections: IconSection[] = [];
  if (set !== undefined) {
    sections.push({
      key: 'library',
      title: usable.length > 0 ? t('typed.iconLibrary') : null,
      set,
      prefix: '',
    });
  }
  for (const pack of usable) {
    if (pack.icons === null) continue;
    sections.push({
      key: `pack:${pack.id}`,
      title: t('typed.iconPackSection', { name: pack.name }),
      set: pack.icons,
      prefix: `${pack.id}:`,
    });
  }
  return sections;
}

/** The values (`name` or `<pack>:<name>`) of a section that match the search, sorted. */
function sectionNames(section: IconSection, query: string): readonly string[] {
  const needle = query.trim().toLowerCase();
  const shown = section.shown ?? section.prefix;
  return Object.keys(section.set.icons)
    .filter((name) => (shown + name).includes(needle))
    .sort()
    .map((name) => section.prefix + name);
}

/** The set and the icon name a value draws: a `<pack>:<name>` value reads the pack, the rest the library's set. */
function glyphOf(
  value: string,
  set: IconSet | undefined,
  packs: readonly ProjectIconPack[] | undefined,
): { readonly set: IconSet; readonly name: string } | null {
  const at = value.indexOf(':');
  if (at < 0) return set === undefined ? null : { set, name: value };
  const pack = usablePacks(packs).find((p) => p.id === value.slice(0, at));
  return pack?.icons ? { set: pack.icons, name: value.slice(at + 1) } : null;
}

interface GridProps {
  readonly sections: readonly IconSection[];
  readonly value: string | null;
  readonly required: boolean;
  readonly onPick: (name: string | null) => void;
  /** The line shown when no option is left (the search found none, or there is no source). */
  readonly emptyText?: string;
}

function IconOption({
  section,
  value,
  chosen,
  onPick,
}: {
  readonly section: IconSection;
  readonly value: string;
  readonly chosen: boolean;
  readonly onPick: (name: string) => void;
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      role="option"
      class="icon-picker-option"
      aria-label={(section.shown ?? section.prefix) + value.slice(section.prefix.length)}
      aria-selected={chosen}
      title={(section.shown ?? section.prefix) + value.slice(section.prefix.length)}
      onClick={() => onPick(value)}
    >
      <IconGlyph set={section.set} name={value.slice(section.prefix.length)} />
    </Button>
  );
}

/** The panel: search box and the grid of options (arrows move, Enter picks). */
export function IconGrid({ sections, value, required, onPick, emptyText }: GridProps) {
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  useEffect(() => search.current?.focus(), []);
  const shown = sections.map((section) => ({
    section,
    names: sectionNames(section, query),
  }));
  const empty = shown.every((entry) => entry.names.length === 0);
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
        {!required && (
          <Button
            variant="ghost"
            size="sm"
            role="option"
            class="icon-picker-option"
            aria-label={t('typed.iconNone')}
            aria-selected={value === null}
            title={t('typed.iconNone')}
            onClick={() => onPick(null)}
          >
            <span class="icon-picker-none">{t('typed.iconNone')}</span>
          </Button>
        )}
        {shown.map(({ section, names }) => {
          const options = names.map((name) => (
            <IconOption
              key={name}
              section={section}
              value={name}
              chosen={name === value}
              onPick={onPick}
            />
          ));
          if (section.title === null) return options;
          // A section with no match is left out while searching.
          return names.length === 0 ? null : (
            <div
              key={section.key}
              class="icon-picker-section"
              role="group"
              aria-label={section.title}
            >
              <h4 class="icon-picker-heading">{section.title}</h4>
              {options}
            </div>
          );
        })}
        {empty && (
          <p class="muted icon-picker-empty">{emptyText ?? t('typed.iconEmpty')}</p>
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
  const {
    label,
    id,
    value,
    iconSet,
    iconPacks,
    required,
    readOnly,
    invalid = false,
    onSet,
  } = props;
  const sections = sectionsOf(iconSet, iconPacks);
  if (sections.length === 0) return <IconTextField {...props} />;
  const shown = value ?? t('typed.iconNone');
  const glyph = value === null ? null : glyphOf(value, iconSet, iconPacks);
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
          {glyph !== null && <IconGlyph set={glyph.set} name={glyph.name} />}
          <span class="icon-picker-name">{shown}</span>
        </Button>
      )}
    >
      {(close) => (
        <IconGrid
          sections={sections}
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
