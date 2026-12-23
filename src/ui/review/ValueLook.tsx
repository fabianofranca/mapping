import type { ComponentChildren } from 'preact';
import { t } from '../../i18n';
import {
  fieldLabel,
  isRecord,
  mentionDisplay,
  parseRefValue,
  refPathLabel,
  resolveRef,
  tableRows,
  type JsonValue,
  type Project,
  type SpecField,
  type Tag,
} from '../../model';
import type { IconSet } from '../../model/components/icons';
import { isColorValue } from '../../model/specStyles';
import { tagsOfSet } from '../../model/tags';
import { shownPeople } from '../../store/peopleLookup';
import { locale } from '../../store/settings';
import { classes } from '../controls/classes';
import { Icon } from '../icons';
import { IconGlyph } from '../IconPickerField';
import { MentionChip } from '../MentionChip';
import { takesMentions } from '../people/personOptions';
import { usePeople } from '../people/usePeople';
import { displayTexts, labelTexts } from '../typedText';
import { EXCERPT_MIN_LENGTH, changedExcerpt } from './excerpt';

// The look of a value of a field's type (stage #5731, decisions 70 and 72): what Ours, Theirs, Base and Edited show
// in a merge conflict, and the field that holds the chosen one. It only draws; it edits nothing.

type FieldOf<T extends SpecField['type']> = Extract<SpecField, { type: T }>;

export interface ValueLookProps {
  /** The field of the type; `null` for a name, a free pair or another value with no field. */
  readonly field: SpecField | null;
  /** The stored value; a pair (`{ key, value }`) shows its value. */
  readonly value: JsonValue | undefined;
  /** Where tags, reference targets and icon packs are looked up; the first that has them wins. */
  readonly projects: readonly Project[];
  /** The icon set of the type's library (`useIconSetOf`). */
  readonly iconSet?: IconSet | undefined;
  /** Every value shown beside this one (ours, theirs, base, edited): a long text is cut to what differs. */
  readonly sides?: readonly (JsonValue | undefined)[];
}

/** The text of a value, or of a pair's value. */
function textOf(value: JsonValue | undefined): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (isRecord(value) && typeof value.value === 'string') return value.value;
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** Nothing to show: no value, an empty text or list, or an object with no filled subfield. */
function isEmpty(field: SpecField | null, value: JsonValue | undefined): boolean {
  if (value === undefined || value === null || value === '') return true;
  if (Array.isArray(value)) return value.length === 0;
  if (field?.type !== 'object') return false;
  return field.fields.every((inner) => isEmpty(inner, subfield(value, inner.key)));
}

function subfield(value: JsonValue | undefined, key: string): JsonValue | undefined {
  return isRecord(value) ? (value[key] as JsonValue | undefined) : undefined;
}

const isLongText = (text: string): boolean =>
  text.length > EXCERPT_MIN_LENGTH || text.includes('\n');

/** Whether the value goes on the line below its side's label (decision 72). */
export function stacksValue(
  field: SpecField | null,
  value: JsonValue | undefined,
): boolean {
  if (isEmpty(field, value)) return false;
  if (field?.type === 'person' || field?.type === 'object') return true;
  return (field === null || field.type === 'string') && isLongText(textOf(value));
}

/** A plain text; a long one is cut to what differs from the other sides, with the full text in the tooltip. */
function TextLook({ field, value, sides }: ValueLookProps) {
  const shown = (v: JsonValue | undefined): string => {
    const text = textOf(v);
    return field !== null && takesMentions(field)
      ? mentionDisplay(text, shownPeople.value)
      : text;
  };
  const text = shown(value);
  if (sides === undefined || !isLongText(text))
    return <span class="value-look">{text}</span>;
  return (
    <span class="value-look value-look-excerpt" title={text}>
      {changedExcerpt(text, sides.map(shown))}
    </span>
  );
}

/** A date as the interface language writes it; what is not a date stays as stored. */
function dateText(value: string): string {
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale.value, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  }).format(date);
}

function ColorLook({ value }: ValueLookProps) {
  const text = textOf(value);
  return (
    <span class="value-look value-look-row">
      {isColorValue(text) && (
        <span class="value-look-dot" style={{ background: text }} aria-hidden="true" />
      )}
      {text}
    </span>
  );
}

/** The set and the name an icon value draws: `<pack>:<name>` reads a pack, a plain name the library's set. */
function glyphOf(
  value: string,
  set: IconSet | undefined,
  projects: readonly Project[],
): { readonly set: IconSet; readonly name: string } | null {
  const at = value.indexOf(':');
  if (at < 0) return set === undefined ? null : { set, name: value };
  const id = value.slice(0, at);
  for (const p of projects) {
    const icons = p.iconPacks?.find((pack) => pack.id === id)?.icons;
    if (icons) return { set: icons, name: value.slice(at + 1) };
  }
  return null;
}

function IconLook({ value, iconSet, projects }: ValueLookProps) {
  const text = textOf(value);
  const glyph = glyphOf(text, iconSet, projects);
  return (
    <span class="value-look value-look-row">
      {glyph && <IconGlyph set={glyph.set} name={glyph.name} />}
      {text}
    </span>
  );
}

function PersonLook({ value }: ValueLookProps) {
  const people = usePeople();
  const emails = (Array.isArray(value) ? value : [value]).filter(
    (e): e is string => typeof e === 'string',
  );
  return (
    <span class="value-look value-look-row">
      {emails.map((email) => (
        <MentionChip key={email} person={people.faceOf(email)} />
      ))}
    </span>
  );
}

function findTag(
  projects: readonly Project[],
  set: string,
  id: JsonValue,
): Tag | undefined {
  for (const p of projects) {
    const tag = tagsOfSet(p, set).find((x) => x.id === id);
    if (tag) return tag;
  }
  return undefined;
}

function TagsLook({
  field,
  value,
  projects,
}: ValueLookProps & { field: FieldOf<'tagSet'> }) {
  const ids = Array.isArray(value) ? value : [];
  return (
    <span class="value-look value-look-row">
      {ids.map((id, i) => {
        const tag = findTag(projects, field.set, id);
        return (
          <span
            key={i}
            class={classes('tag-chip', !tag && 'tag-chip-unknown')}
            style={tag ? { '--tag-color': tag.color } : undefined}
          >
            <span class="tag-chip-name">
              {tag?.name ?? t('review.merge.value.unknownTag')}
            </span>
          </span>
        );
      })}
    </span>
  );
}

/** The target's name of a reference, from the first project where it resolves. */
function targetName(
  value: JsonValue | undefined,
  projects: readonly Project[],
): string | null {
  const ref = parseRefValue(value);
  if (!ref) return null;
  const found = projects.find((p) => resolveRef(p, ref));
  return found ? refPathLabel(found, ref, labelTexts()) : null;
}

function RefLook({ value, projects }: ValueLookProps) {
  const name = targetName(value, projects);
  return (
    <span class="value-look value-look-row">
      <Icon name={name === null ? 'warning' : 'arrowRight'} />
      {name ?? t('ref.broken')}
    </span>
  );
}

function ObjectLook({
  field,
  value,
  sides,
  ...rest
}: ValueLookProps & { field: FieldOf<'object'> }) {
  return (
    <span class="value-look value-look-object">
      {field.fields.map((inner) => {
        const own = subfield(value, inner.key);
        if (isEmpty(inner, own)) return null;
        return (
          <span key={inner.key} class="value-look-subfield">
            <span class="value-look-key">{`${fieldLabel(inner)}: `}</span>
            <ValueLook
              {...rest}
              field={inner}
              value={own}
              {...(sides && { sides: sides.map((s) => subfield(s, inner.key)) })}
            />
          </span>
        );
      })}
    </span>
  );
}

/** The look by the field's type; text, number, option, name and pair are plain text. */
function typedLook(field: SpecField, props: ValueLookProps): ComponentChildren {
  switch (field.type) {
    case 'date':
      return <span class="value-look">{dateText(textOf(props.value))}</span>;
    case 'color':
      return <ColorLook {...props} />;
    case 'icon':
      return <IconLook {...props} />;
    case 'person':
      return <PersonLook {...props} />;
    case 'tagSet':
      return <TagsLook {...props} field={field} />;
    case 'ref':
      return <RefLook {...props} />;
    case 'table':
      return (
        <span class="value-look">
          {displayTexts().rows(tableRows(props.value).length)}
        </span>
      );
    case 'object':
      return <ObjectLook {...props} field={field} />;
    default:
      return <TextLook {...props} />;
  }
}

export function ValueLook(props: ValueLookProps) {
  const { field, value } = props;
  if (isEmpty(field, value))
    return <span class="value-look muted">{t('review.merge.value.empty')}</span>;
  return <>{field === null ? <TextLook {...props} /> : typedLook(field, props)}</>;
}
