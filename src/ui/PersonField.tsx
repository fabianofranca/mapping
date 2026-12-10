import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n';
import { normalizeEmail, type JsonValue } from '../model';
import { IconButton, TextField } from './controls';
import { MentionChip } from './MentionChip';
import {
  filterPersonOptions,
  typedEmailOffer,
  type PersonOption,
} from './people/personOptions';
import { usePeople } from './people/usePeople';
import { Popover } from './Popover';

// The editor of a `person` field (stage #4149, MN4, decision 15): the chosen people as chips (photo, current name, a
// remove button) and an "Add person" button that opens a picker: the directory's profiles, then "From
// conversations", each with Avatar, name and email, a filter and a "Use <email>" row for an email that nobody has.
// Single: a pick replaces the value; `multiple`: a pick appends and people already in it are disabled. Each change is
// one `onSet` (one undo entry). An email the project does not know shows as the email.

interface PersonFieldProps {
  readonly id?: string | undefined;
  /** Accessible name of the group. */
  readonly label: string;
  readonly value: JsonValue | undefined;
  readonly multiple: boolean;
  readonly readOnly: boolean;
  readonly invalid?: boolean;
  /** Saves the value: an email, a list of emails, or `null` to clear. */
  readonly onSet: (value: JsonValue) => unknown;
}

/** The emails a stored value holds: one, a list, or none. */
function emailsOf(value: JsonValue | undefined): readonly string[] {
  const list = Array.isArray(value) ? value : [value];
  return list.filter((e): e is string => typeof e === 'string' && e.trim() !== '');
}

export function PersonField({
  id,
  label,
  value,
  multiple,
  readOnly,
  invalid = false,
  onSet,
}: PersonFieldProps) {
  const people = usePeople();
  const emails = emailsOf(value);
  const remove = (email: string) => {
    const left = emails.filter((e) => normalizeEmail(e) !== normalizeEmail(email));
    onSet(left.length === 0 ? null : multiple ? left : (left[0] ?? null));
  };
  const pick = (email: string) => onSet(multiple ? [...emails, email] : email);
  return (
    <div
      class={invalid ? 'person-field is-invalid' : 'person-field'}
      role="group"
      id={id}
      aria-label={label}
    >
      {emails.map((email) => {
        const person = people.faceOf(email);
        return (
          <MentionChip key={normalizeEmail(email)} person={person}>
            {!readOnly && (
              <IconButton
                icon="close"
                size="sm"
                label={t('person.remove', { name: person.name })}
                onClick={() => remove(email)}
              />
            )}
          </MentionChip>
        );
      })}
      {!readOnly && (
        <Popover
          class="person-add"
          panelClass="person-picker"
          label={t('person.picker')}
          trigger={({ toggle, open }) => (
            <IconButton
              icon="plus"
              size="sm"
              label={t('person.add')}
              aria-haspopup="dialog"
              aria-expanded={open}
              onClick={toggle}
            />
          )}
        >
          {(close) => (
            <PersonPicker
              options={people.options}
              chosen={multiple ? emails : []}
              onPick={(email) => {
                pick(email);
                close();
              }}
            />
          )}
        </Popover>
      )}
    </div>
  );
}

interface PickerProps {
  readonly options: readonly PersonOption[];
  /** The people already in a `multiple` field: listed, but not pickable. */
  readonly chosen: readonly string[];
  readonly onPick: (email: string) => void;
}

function PersonPicker({ options, chosen, onPick }: PickerProps) {
  const [term, setTerm] = useState('');
  const filter = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => filter.current?.focus(), []);
  const taken = new Set(chosen.map(normalizeEmail));
  const found = filterPersonOptions(options, term);
  const typed = typedEmailOffer(options, term);
  const offer = typed !== null && taken.has(normalizeEmail(typed)) ? null : typed;
  const firstFree = found.find((o) => !taken.has(normalizeEmail(o.email)));
  const profiles = found.filter((o) => o.profile);
  const authors = found.filter((o) => !o.profile);
  const row = (o: PersonOption) => (
    <PersonRow
      key={o.email}
      person={o}
      disabled={taken.has(normalizeEmail(o.email))}
      onPick={() => onPick(o.email)}
    />
  );
  return (
    <div class="person-picker-body">
      <TextField
        size="sm"
        // Enter in the filter picks the first match; on a row it activates that row (the button's own click).
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.isComposing) return;
          const email = firstFree?.email ?? offer;
          if (email === null || email === undefined) return;
          e.preventDefault();
          onPick(email);
        }}
        aria-label={t('person.filter')}
        value={term}
        onInput={(e) => setTerm(e.currentTarget.value)}
        inputRef={filter}
      />
      <div role="listbox" aria-label={t('person.picker')} class="person-list">
        {offer !== null && (
          /* Exception to Button: list option (role="option") (docs/DESIGN-SYSTEM.md, "Loose buttons") */
          <button
            type="button"
            role="option"
            aria-selected="false"
            class="person-row person-row-use"
            onClick={() => onPick(offer)}
          >
            {t('person.use', { email: offer })}
          </button>
        )}
        {profiles.map(row)}
        {authors.length > 0 && (
          <div class="person-group" role="presentation">
            {t('who.fromConversations')}
          </div>
        )}
        {authors.map(row)}
        {found.length === 0 && offer === null && (
          <p class="person-empty muted">{t('person.empty')}</p>
        )}
      </div>
    </div>
  );
}

function PersonRow({
  person,
  disabled,
  onPick,
}: {
  readonly person: PersonOption;
  readonly disabled: boolean;
  readonly onPick: () => void;
}) {
  return (
    /* Exception to Button: list option (role="option") (docs/DESIGN-SYSTEM.md, "Loose buttons") */
    <button
      type="button"
      role="option"
      aria-selected="false"
      class="person-row"
      disabled={disabled}
      onClick={onPick}
    >
      <MentionChip person={person} />
      <span class="person-row-email muted">{person.email}</span>
    </button>
  );
}
