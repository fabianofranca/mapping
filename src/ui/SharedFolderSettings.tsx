import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { t, type TranslationKey } from '../i18n';
import { DEFAULT_SHARED_PATH, isValidSharedPath, normalizeSharedPath } from '../model';
import type { PickSharedFolderResult } from '../storage/sharedFolders';
import type { PeopleStore } from '../store/people';
import type {
  MovePreview,
  SetUpChoice,
  SharedError,
  SharedFolder,
  SharedOutcome,
} from '../store/sharedFolder';
import { Dialog } from './Dialog';
import { Button, TextField } from './controls';

// Settings › Shared folder (stage #4378, SF4, decisions 31 and 32): the project's declaration of a
// folder shared by several projects. It reads `session.shared` and calls its actions; it never
// writes to storage.

interface SharedFolderSettingsProps {
  readonly shared: SharedFolder;
  /** The session's people store: the number of profiles of the connected folder. */
  readonly people: Pick<PeopleStore, 'list'>;
  /** Settings opened at this section (decision 32): scrolls to it and focuses its heading. */
  readonly focusHeading?: boolean;
}

/** A line the section shows under its controls: what happened, or why an action did not. */
interface Note {
  readonly key: TranslationKey;
  readonly params?: Record<string, string | number>;
  readonly tone: 'info' | 'error';
}

type Chosen = Extract<PickSharedFolderResult, { status: 'shared' | 'empty' }>;

interface Picked {
  readonly choice: Chosen;
  readonly preview: MovePreview;
}

const info = (key: TranslationKey, params?: Record<string, string | number>): Note => ({
  key,
  tone: 'info',
  ...(params ? { params } : {}),
});
const problem = (
  key: TranslationKey,
  params?: Record<string, string | number>,
): Note => ({
  key,
  tone: 'error',
  ...(params ? { params } : {}),
});

const ERROR_KEYS: Partial<Record<SharedError, TranslationKey>> = {
  'move-failed': 'shared.error.moveFailed',
  'link-failed': 'shared.error.linkFailed',
  'marker-failed': 'shared.error.markerFailed',
  permission: 'shared.error.permission',
  'invalid-path': 'shared.pathInvalid',
  'wrong-folder': 'shared.wrongPick',
};

// An error with no text of its own: the section says the generic "Could not complete this".
const FAILED: SharedOutcome = { ok: false, error: 'read-only' };

/** An action that never rejects: a thrown error becomes a failed outcome the section reports. */
const safely = async (action: () => Promise<SharedOutcome>): Promise<SharedOutcome> => {
  try {
    return await action();
  } catch {
    return FAILED;
  }
};

/** The note of an outcome: `null` when it succeeded or the person cancelled the picker. */
function outcomeNote(outcome: SharedOutcome): Note | null {
  if (outcome.ok || outcome.error === 'cancelled') return null;
  return problem(ERROR_KEYS[outcome.error] ?? 'shared.error.failed');
}

/** The refusal of a folder the person picked, `null` when it can be used. */
function refusalOf(result: PickSharedFolderResult): Note | null {
  switch (result.status) {
    case 'project':
      return problem('shared.refuse.project');
    case 'inside-project':
      return problem('shared.refuse.insideProject');
    case 'invalid-marker':
      return problem('shared.refuse.invalidMarker', { errors: result.errors.join('; ') });
    default:
      return null;
  }
}

function NoteLine({ note }: { readonly note: Note | null }) {
  if (!note) return null;
  return (
    <p
      class={
        note.tone === 'error' ? 'shared-note shared-note-error' : 'shared-note muted'
      }
      role={note.tone === 'error' ? 'alert' : 'status'}
    >
      {t(note.key, note.params)}
    </p>
  );
}

/** The path field with its message; `invalid` follows the rule of `shared.json`. */
function PathField({
  value,
  onInput,
}: {
  readonly value: string;
  readonly onInput: (value: string) => void;
}) {
  const invalid = !isValidSharedPath(value);
  return (
    <>
      <TextField
        label={t('shared.path')}
        value={value}
        invalid={invalid}
        autoComplete="off"
        spellcheck={false}
        onInput={(e) => onInput(e.currentTarget.value)}
      />
      {invalid && <p class="field-error">{t('shared.pathInvalid')}</p>}
    </>
  );
}

function MoveSummary({ preview }: { readonly preview: MovePreview }) {
  // The dropped profiles are counted by their own line, as removed.
  const moved = preview.copy + preview.update;
  return (
    <>
      {moved > 0 && <p>{t('shared.moveSummary', { count: moved })}</p>}
      {preview.update > 0 && (
        <p class="muted">{t('shared.moveUpdates', { updated: preview.update })}</p>
      )}
      {preview.drop > 0 && (
        <p class="muted">{t('shared.moveDrops', { dropped: preview.drop })}</p>
      )}
    </>
  );
}

interface ConfirmationProps {
  readonly picked: Picked;
  readonly busy: boolean;
  readonly onUse: (path: string) => void;
  readonly onCancel: () => void;
}

/** The inline confirmation: the folder, the path, what moves, then Use this folder or Cancel. */
function Confirmation({ picked, busy, onUse, onCancel }: ConfirmationProps) {
  const [path, setPath] = useState(picked.preview.path ?? DEFAULT_SHARED_PATH);
  return (
    <div class="shared-confirm">
      <p>
        <strong>{t('shared.chosenFolder', { folder: picked.preview.folderName })}</strong>
      </p>
      {picked.choice.status === 'empty' && (
        <p class="muted">{t('shared.becomesShared')}</p>
      )}
      <PathField value={path} onInput={setPath} />
      <MoveSummary preview={picked.preview} />
      <div class="shared-actions">
        <Button
          variant="primary"
          disabled={busy || !isValidSharedPath(path)}
          onClick={() => onUse(path)}
        >
          {t('shared.use')}
        </Button>
        <Button onClick={onCancel}>{t('common.cancel')}</Button>
      </div>
    </div>
  );
}

/** No declaration (or an invalid one): choose a folder, confirm, set it up. */
function SetUp({
  shared,
  invalidErrors,
  setNote,
}: {
  readonly shared: SharedFolder;
  readonly invalidErrors: readonly string[];
  readonly setNote: (note: Note | null) => void;
}) {
  const [picked, setPicked] = useState<Picked | null>(null);
  const [busy, setBusy] = useState(false);
  const [choosing, setChoosing] = useState(false);

  // The picker opens in the click itself (user activation), before anything is awaited.
  const choose = async () => {
    setNote(null);
    setChoosing(true);
    try {
      const result = await shared.pick();
      const refusal = refusalOf(result);
      if (refusal) return setNote(refusal);
      if (result.status !== 'shared' && result.status !== 'empty') return;
      const preview = await shared.preview(result);
      if (!preview) return setNote(problem('shared.error.failed'));
      setPicked({ choice: result, preview });
    } catch {
      setNote(problem('shared.error.failed'));
    } finally {
      setChoosing(false);
    }
  };

  const use = async (choice: SetUpChoice, path: string) => {
    setBusy(true);
    const outcome = await safely(() => shared.setUp(choice, path));
    setBusy(false);
    if (!outcome.ok) return setNote(outcomeNote(outcome));
    setPicked(null);
    // Nothing to move (an empty project): the section just switches to its in-use form.
    setNote(outcome.moved ? info('shared.moved', { count: outcome.moved }) : null);
  };

  return (
    <>
      {invalidErrors.length > 0 ? (
        <p class="shared-note shared-note-error" role="alert">
          {t('shared.invalid', { errors: invalidErrors.join('; ') })}
        </p>
      ) : (
        <p class="muted">{t('shared.intro')}</p>
      )}
      {picked ? (
        <Confirmation
          picked={picked}
          busy={busy}
          onUse={(path) => void use(picked.choice, path)}
          onCancel={() => setPicked(null)}
        />
      ) : shared.supported() ? (
        <p>
          <Button disabled={choosing} onClick={() => void choose()}>
            {t('shared.choose')}
          </Button>
        </p>
      ) : (
        <p class="muted">{t('shared.unsupported')}</p>
      )}
    </>
  );
}

const STATUS_TEXT = {
  'no-folder': 'shared.noFolder',
  permission: 'shared.permission',
  'wrong-folder': 'shared.wrongFolder',
} as const;

/** The status line and the action that fixes it. */
function StatusLine({
  shared,
  people,
  onResult,
}: {
  readonly shared: SharedFolder;
  readonly people: Pick<PeopleStore, 'list'>;
  readonly onResult: (note: Note | null) => void;
}) {
  const status = shared.status.value;
  const act = async (action: () => Promise<SharedOutcome>) =>
    onResult(outcomeNote(await safely(action)));
  if (status === 'connected') {
    return (
      <p>
        {t('shared.connected', {
          folder: shared.folderName.value ?? '',
          count: people.list.value.length,
        })}
      </p>
    );
  }
  if (status !== 'no-folder' && status !== 'permission' && status !== 'wrong-folder')
    return null;
  return (
    <>
      <p>{t(STATUS_TEXT[status])}</p>
      {status === 'permission' ? (
        <p>
          {/* The permission request starts in the click, as `allow()` needs. */}
          <Button onClick={() => void act(() => shared.allow())}>
            {t('shared.allow')}
          </Button>
        </p>
      ) : shared.supported() ? (
        <p>
          <Button onClick={() => void act(() => shared.connect())}>
            {t('shared.connect')}
          </Button>
        </p>
      ) : (
        <p class="muted">{t('shared.unsupported')}</p>
      )}
    </>
  );
}

/** The path of the declaration, edited and saved apart from the rest. */
function PathEditor({
  shared,
  onResult,
}: {
  readonly shared: SharedFolder;
  readonly onResult: (note: Note | null) => void;
}) {
  const saved = shared.link.value?.path ?? '';
  const [path, setPath] = useState(saved);
  const save = async () => {
    const outcome = await safely(() => shared.setPath(path));
    onResult(outcome.ok ? info('shared.pathSaved') : outcomeNote(outcome));
  };
  return (
    <>
      <PathField value={path} onInput={setPath} />
      <p>
        <Button
          // `setPath` normalizes (drops a trailing slash): a change it would undo is no change.
          disabled={!isValidSharedPath(path) || normalizeSharedPath(path) === saved}
          onClick={() => void save()}
        >
          {t('shared.savePath')}
        </Button>
      </p>
    </>
  );
}

function StopDialog({
  onCancel,
  onConfirm,
}: {
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}) {
  return (
    <Dialog
      title={t('shared.stopTitle')}
      alert
      onCancel={onCancel}
      actions={
        <>
          <Button onClick={onCancel}>{t('common.cancel')}</Button>
          <Button variant="danger" onClick={onConfirm}>
            {t('shared.stopConfirm')}
          </Button>
        </>
      }
    >
      <p>{t('shared.stopBody')}</p>
    </Dialog>
  );
}

/** With a declaration: the path, the status and its action, the leftovers and stop using. */
function InUse({
  shared,
  people,
  setNote,
}: {
  readonly shared: SharedFolder;
  readonly people: Pick<PeopleStore, 'list'>;
  readonly setNote: (note: Note | null) => void;
}) {
  const [stopping, setStopping] = useState(false);
  const leftover = shared.status.value === 'connected' ? shared.ownCount.value : 0;

  const moveOwn = async () => {
    const outcome = await safely(() => shared.moveOwn());
    if (!outcome.ok) return setNote(outcomeNote(outcome));
    setNote(outcome.moved ? info('shared.moved', { count: outcome.moved }) : null);
  };
  const stop = async () => {
    setStopping(false);
    setNote(outcomeNote(await safely(() => shared.stopUsing())));
  };

  return (
    <>
      <PathEditor
        key={shared.link.value?.path ?? ''}
        shared={shared}
        onResult={setNote}
      />
      <StatusLine shared={shared} people={people} onResult={setNote} />
      {leftover > 0 && (
        <>
          <p>{t('shared.leftover', { count: leftover })}</p>
          <p>
            <Button onClick={() => void moveOwn()}>{t('shared.moveOwn')}</Button>
          </p>
        </>
      )}
      <p>
        <Button onClick={() => setStopping(true)}>{t('shared.stop')}</Button>
      </p>
      {stopping && (
        <StopDialog onCancel={() => setStopping(false)} onConfirm={() => void stop()} />
      )}
    </>
  );
}

/** The Shared folder section of Settings; its root carries `data-shared-status`. */
export function SharedFolderSettings({
  shared,
  people,
  focusHeading = false,
}: SharedFolderSettingsProps) {
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!focusHeading) return;
    heading.current?.focus();
    heading.current?.scrollIntoView?.({ block: 'start' });
  }, [focusHeading]);
  // The note lives here: setting up switches the section to its in-use form, and the line survives.
  const [note, setNote] = useState<Note | null>(null);
  const status = shared.status.value;
  const setUp = status === 'none' || status === 'invalid';
  return (
    <section
      class="repos shared-folder"
      aria-labelledby={titleId}
      data-shared-status={status}
    >
      <h3 id={titleId} ref={heading} class="repos-title" tabIndex={-1}>
        {t('shared.title')}
      </h3>
      {setUp ? (
        <SetUp
          shared={shared}
          invalidErrors={shared.linkErrors.value}
          setNote={setNote}
        />
      ) : (
        <InUse shared={shared} people={people} setNote={setNote} />
      )}
      <NoteLine note={note} />
    </section>
  );
}
