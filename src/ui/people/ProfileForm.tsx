import { useEffect, useId, useRef, useState } from 'preact/hooks';
import {
  PERSON_COLORS,
  PERSON_NAME_MAX,
  PERSON_ROLE_MAX,
  isValidEmail,
  nameInitials,
  personColorFor,
  type Person,
  type PersonColor,
} from '../../model';
import { t, type TranslationKey } from '../../i18n';
import {
  cropPersonPhoto,
  photoObjectUrl,
  revokePhotoUrl,
  type PhotoSquare,
} from '../../storage/personPhoto';
import type { PeopleStore, PeopleStoreError, PersonOutcome } from '../../store/people';
import { Button, Choice, TextField } from '../controls';
import { useEditor } from '../EditorContext';
import { Avatar } from './Avatar';
import { PhotoCrop } from './PhotoCrop';

interface ProfileFormProps {
  /** The person being edited; without it the form creates one. */
  readonly person?: Person;
  /** Starting name and email of a new profile (for example, from the identity). */
  readonly prefill?: { readonly name: string; readonly email: string };
  readonly submitLabel: string;
  readonly onSaved: (person: Person) => void;
  readonly onCancel: () => void;
  readonly autoFocusName?: boolean;
}

interface Values {
  readonly name: string;
  readonly email: string;
  readonly role: string;
}

type FieldKey = 'name' | 'email' | 'role';
type FieldErrors = Partial<Record<FieldKey, TranslationKey>>;

/** What is wrong with the values (the messages are shown when the field is touched or on submit). */
export function validateProfile(v: Values): FieldErrors {
  const errors: { -readonly [K in FieldKey]?: TranslationKey } = {};
  const name = v.name.trim();
  if (name === '') errors.name = 'profile.error.nameRequired';
  else if (name.length > PERSON_NAME_MAX) errors.name = 'profile.error.nameTooLong';
  const email = v.email.trim();
  if (email === '' || !isValidEmail(email)) errors.email = 'profile.error.emailInvalid';
  if (v.role.trim().length > PERSON_ROLE_MAX) errors.role = 'profile.error.roleTooLong';
  return errors;
}

/** The message of a store error that is not tied to a field. */
function generalError(error: PeopleStoreError): TranslationKey {
  if (error === 'read-only') return 'profile.error.readOnly';
  if (error === 'not-connected') return 'profile.error.notConnected';
  return 'profile.error.saveFailed';
}

/** Only the fields that changed (never the email when it is the same). */
export function profilePatch(person: Person, v: Values, color: PersonColor) {
  const patch: {
    name?: string;
    email?: string;
    role?: string | null;
    color?: PersonColor;
  } = {};
  if (v.name.trim() !== person.name) patch.name = v.name.trim();
  if (v.email.trim() !== person.email) patch.email = v.email.trim();
  const role = v.role.trim() === '' ? null : v.role.trim();
  if (role !== person.role) patch.role = role;
  if (color !== person.color) patch.color = color;
  return patch;
}

/** A `blob:` URL of the chosen file, released when it changes or the form closes. */
function useFileUrl(file: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return setUrl(null);
    const made = photoObjectUrl(file);
    setUrl(made);
    return () => revokePhotoUrl(made);
  }, [file]);
  return url;
}

interface PhotoChoice {
  readonly file: Blob | null;
  readonly square: PhotoSquare | null;
  readonly removed: boolean;
}
const NO_PHOTO_CHOICE: PhotoChoice = { file: null, square: null, removed: false };

interface SaveInput {
  readonly store: PeopleStore;
  /** The profile being edited, or `null` to create one. */
  readonly existing: Person | null;
  readonly values: Values;
  readonly picked: PersonColor | null;
  readonly color: PersonColor;
  readonly photo: PhotoChoice;
}

function createFrom({ store, values, picked }: SaveInput): Promise<PersonOutcome> {
  const role = values.role.trim();
  return store.create({
    name: values.name.trim(),
    email: values.email.trim(),
    ...(role === '' ? {} : { role }),
    ...(picked === null ? {} : { color: picked }),
  });
}

async function saveFields(input: SaveInput): Promise<PersonOutcome> {
  const { store, existing, values, color } = input;
  if (!existing) return createFrom(input);
  const patch = profilePatch(existing, values, color);
  if (Object.keys(patch).length === 0) return { ok: true, person: existing };
  return store.update(existing.id, patch);
}

async function savePhoto(
  store: PeopleStore,
  person: Person,
  photo: PhotoChoice,
): Promise<PersonOutcome | null> {
  if (photo.file && photo.square) {
    return store.setPhoto(person.id, await cropPersonPhoto(photo.file, photo.square));
  }
  if (photo.removed && person.photo) return store.removePhoto(person.id);
  return null;
}

/** Fields first, then the photo; `onFields` hands over the profile as soon as it exists. */
async function saveProfile(
  input: SaveInput,
  onFields: (person: Person) => void,
): Promise<PersonOutcome> {
  const fields = await saveFields(input);
  if (!fields.ok) return fields;
  onFields(fields.person);
  const withPhoto = await savePhoto(input.store, fields.person, input.photo);
  return withPhoto ?? fields;
}

function startingValues({ person, prefill }: ProfileFormProps): Values {
  if (person) return { name: person.name, email: person.email, role: person.role ?? '' };
  return { name: prefill?.name ?? '', email: prefill?.email ?? '', role: '' };
}

/** A picked file whose crop square is not known yet (the picture is still decoding). */
function isDecoding(photo: PhotoChoice): boolean {
  return photo.file !== null && photo.square === null;
}

/** Whether a photo shows: the one chosen, or the stored one that was not removed. */
function showsPhoto(person: Person | undefined, photo: PhotoChoice): boolean {
  return photo.file !== null || (person?.photo != null && !photo.removed);
}

function useProfileState(props: ProfileFormProps) {
  const { person, onSaved } = props;
  const { session } = useEditor();
  const [values, setValues] = useState<Values>(() => startingValues(props));
  const [picked, setPicked] = useState<PersonColor | null>(person ? person.color : null);
  const [photo, setPhoto] = useState<PhotoChoice>(NO_PHOTO_CHOICE);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [taken, setTaken] = useState(false);
  const [failure, setFailure] = useState<TranslationKey | null>(null);
  // After a create whose photo failed, a retry edits that profile instead of creating another.
  const current = useRef<Person | null>(person ?? null);
  const color = picked ?? personColorFor(values.email);
  const errors = validateProfile(values);

  const report = (outcome: PersonOutcome) => {
    if (outcome.ok) onSaved(outcome.person);
    else if (outcome.error === 'person-email-taken') setTaken(true);
    else setFailure(generalError(outcome.error));
  };
  // Saving waits for the decoded picture: otherwise the photo would be dropped without a word.
  const decoding = isDecoding(photo);
  const submit = async () => {
    if (decoding) return;
    setSubmitted(true);
    setFailure(null);
    if (Object.keys(errors).length > 0) return;
    setSaving(true);
    try {
      const input = {
        store: session.people,
        existing: current.current,
        values,
        picked,
        color,
        photo,
      };
      report(await saveProfile(input, (saved) => (current.current = saved)));
    } catch {
      setFailure('profile.error.saveFailed');
    } finally {
      setSaving(false);
    }
  };
  const set = (key: FieldKey, value: string) => {
    setValues((v) => ({ ...v, [key]: value }));
    if (key === 'email') setTaken(false);
  };
  return {
    values,
    set,
    color,
    pick: setPicked,
    photo,
    setPhoto,
    photoUnreadable: () => {
      setPhoto(NO_PHOTO_CHOICE);
      setFailure('profile.error.photoUnreadable');
    },
    saving,
    decoding,
    submit,
    failure,
    taken,
    errors,
    submitted,
    existingPhotoUrl: person?.photo != null ? session.people.photoUrl(person.id) : null,
    hasPhoto: showsPhoto(person, photo),
  };
}

type FormState = ReturnType<typeof useProfileState>;

/** The message under a field and whether the field is invalid. */
function fieldMessage(f: FormState, key: FieldKey): TranslationKey | null {
  if (key === 'email' && f.taken) return 'profile.error.emailTaken';
  const message = f.errors[key];
  if (!message) return null;
  // The email and the role complain while typing; the name only after the first submit.
  const typed = key === 'name' ? f.submitted : f.values[key].trim() !== '' || f.submitted;
  return typed ? message : null;
}

function Field(props: {
  readonly form: FormState;
  readonly field: FieldKey;
  readonly label: string;
  readonly type?: 'email' | 'text';
  readonly autoComplete?: string;
  readonly autoFocus?: boolean;
}) {
  const { form, field } = props;
  const id = useId();
  const message = fieldMessage(form, field);
  return (
    <div class="profile-field">
      <TextField
        label={props.label}
        type={props.type ?? 'text'}
        value={form.values[field]}
        invalid={message !== null}
        autoComplete={props.autoComplete}
        autoFocus={props.autoFocus}
        aria-describedby={message ? id : undefined}
        onInput={(e) => form.set(field, e.currentTarget.value)}
      />
      {message && (
        <p id={id} class="field-error">
          {t(message)}
        </p>
      )}
    </div>
  );
}

function ColorPicker({ form }: { readonly form: FormState }) {
  const group = useId();
  return (
    <div class="profile-colors" role="radiogroup" aria-label={t('profile.color')}>
      {PERSON_COLORS.map((c) => (
        <Choice
          key={c}
          type="radio"
          name={group}
          checked={form.color === c}
          onChange={() => form.pick(c)}
          label={
            <span class="profile-color">
              <span class={`profile-swatch profile-swatch-${c}`} aria-hidden="true" />
              {t(`profile.color.${c}`)}
            </span>
          }
        />
      ))}
    </div>
  );
}

function PhotoField({ form }: { readonly form: FormState }) {
  const input = useRef<HTMLInputElement>(null);
  const chosenUrl = useFileUrl(form.photo.file);
  const shownUrl = chosenUrl ?? (form.photo.removed ? null : form.existingPhotoUrl);
  const choose = (el: HTMLInputElement) => {
    const file = el.files?.[0] ?? null;
    el.value = '';
    if (file) form.setPhoto({ file, square: null, removed: false });
  };
  return (
    <div class="profile-photo">
      <div class="profile-photo-row">
        <Avatar
          name={form.values.name}
          initials={nameInitials(form.values.name)}
          color={form.color}
          photoUrl={shownUrl}
          size="lg"
        />
        <Button size="sm" onClick={() => input.current?.click()}>
          {t('profile.choosePhoto')}
        </Button>
        {form.hasPhoto && (
          <Button
            size="sm"
            onClick={() => form.setPhoto({ file: null, square: null, removed: true })}
          >
            {t('profile.removePhoto')}
          </Button>
        )}
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => choose(e.currentTarget)}
        />
      </div>
      {form.photo.file && (
        <PhotoCrop
          photo={form.photo.file}
          onChange={(square) =>
            form.setPhoto({ file: form.photo.file, square, removed: false })
          }
          onError={form.photoUnreadable}
        />
      )}
    </div>
  );
}

/**
 * The profile form (stage #4146, decisions 5 and 6): photo with a square crop, name, email, role
 * and color. It creates the profile, or edits `person`; the photo is stored after the fields. The
 * color follows the typed email until one is picked.
 */
export function ProfileForm(props: ProfileFormProps) {
  const form = useProfileState(props);
  return (
    <form
      class="profile-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void form.submit();
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        props.onCancel();
      }}
    >
      <PhotoField form={form} />
      <Field
        form={form}
        field="name"
        label={t('profile.name')}
        autoComplete="name"
        autoFocus={props.autoFocusName}
      />
      <Field
        form={form}
        field="email"
        type="email"
        label={t('profile.email')}
        autoComplete="email"
      />
      <Field form={form} field="role" label={t('profile.role')} />
      <ColorPicker form={form} />
      {form.failure && (
        <p class="field-error" role="alert">
          {t(form.failure)}
        </p>
      )}
      <div class="profile-actions">
        <Button variant="primary" type="submit" disabled={form.saving || form.decoding}>
          {props.submitLabel}
        </Button>
        <Button onClick={props.onCancel}>{t('common.cancel')}</Button>
      </div>
    </form>
  );
}
