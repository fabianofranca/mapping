import { useEffect, useState } from 'preact/hooks';
import { t, type TranslationKey } from '../i18n';
import { DEFAULT_SHARED_PATH } from '../model';
import { sharedFolders, type KnownSharedFolder } from '../storage/sharedFolders';
import type { SharedFolders } from '../storage/sharedFolders';
import type { PeopleStore } from '../store/people';
import type { SharedFolder, SharedOutcome, SharedStatus } from '../store/sharedFolder';
import {
  inviteFolder,
  rememberNotNow,
  requestSharedSettings,
} from '../store/sharedInvite';
import { Banner } from './Banner';
import { Button } from './controls';

// The not-connected notice and the invite to the team's shared folder (stage #4378, SF5,
// decisions 33 and 34): one at a time, the not-connected one wins. It reads `session.shared` and
// calls its actions; it never writes to storage.

interface SharedFolderNoticeProps {
  readonly shared: SharedFolder;
  /** The session's people store: how many own profiles the invite says move. */
  readonly people: Pick<PeopleStore, 'list'>;
  /** The open project's storage kind: only a folder project has a shared folder. */
  readonly kind: string;
  readonly readOnly: boolean;
  readonly projectId: string;
  /** The folders this computer keeps; the app's by default. */
  readonly folders?: Pick<SharedFolders, 'known'>;
}

type NotConnected = Extract<SharedStatus, 'no-folder' | 'permission' | 'wrong-folder'>;

const NOTICE_KEYS: Record<NotConnected, TranslationKey> = {
  'no-folder': 'shared.notice.noFolder',
  permission: 'shared.notice.permission',
  'wrong-folder': 'shared.notice.wrongFolder',
};

const isNotConnected = (status: SharedStatus): status is NotConnected =>
  status === 'no-folder' || status === 'permission' || status === 'wrong-folder';

/** An outcome the person should hear about: not a success and not the picker being cancelled. */
const refused = (outcome: SharedOutcome) => !outcome.ok && outcome.error !== 'cancelled';

function NotConnectedNotice({
  shared,
  status,
}: {
  readonly shared: SharedFolder;
  readonly status: NotConnected;
}) {
  const [dismissed, setDismissed] = useState(false);
  const [wrong, setWrong] = useState(false);
  if (dismissed) return null;
  const act = async () => {
    setWrong(false);
    let outcome: SharedOutcome;
    try {
      outcome = await (status === 'permission' ? shared.allow() : shared.connect());
    } catch {
      return;
    }
    if (refused(outcome)) setWrong(true);
  };
  const path = shared.link.value?.path ?? DEFAULT_SHARED_PATH;
  return (
    <Banner
      tone="info"
      role="status"
      onDismiss={() => setDismissed(true)}
      action={
        <Button onClick={() => void act()}>
          {t(status === 'permission' ? 'shared.allow' : 'shared.connect')}
        </Button>
      }
    >
      {t(NOTICE_KEYS[status], { path })}
      {wrong && <span class="shared-notice-extra">{` ${t('shared.wrongPick')}`}</span>}
    </Banner>
  );
}

function InviteNotice({
  shared,
  folder,
  count,
  projectId,
  onNotNow,
}: {
  readonly shared: SharedFolder;
  readonly folder: KnownSharedFolder;
  readonly count: number;
  readonly projectId: string;
  readonly onNotNow: () => void;
}) {
  const use = async () => {
    let outcome: SharedOutcome;
    try {
      outcome = await shared.setUp(
        { status: 'known', id: folder.id },
        folder.path === '' ? DEFAULT_SHARED_PATH : folder.path,
      );
    } catch {
      outcome = { ok: false, error: 'no-folder' };
    }
    // A folder that is no longer there turns the click into the choice of Settings.
    if (refused(outcome)) requestSharedSettings();
  };
  return (
    <Banner
      tone="info"
      role="status"
      action={
        <>
          <Button variant="primary" onClick={() => void use()}>
            {t('shared.invite.use')}
          </Button>
          <Button
            onClick={() => {
              rememberNotNow(projectId);
              onNotNow();
            }}
          >
            {t('shared.invite.notNow')}
          </Button>
        </>
      }
    >
      {t('shared.invite.text', { folder: folder.name })}
      {count > 0 && (
        <span class="shared-notice-extra">{` ${t('shared.invite.profiles', { count })}`}</span>
      )}
    </Banner>
  );
}

export function SharedFolderNotice({
  shared,
  people,
  kind,
  readOnly,
  projectId,
  folders = sharedFolders,
}: SharedFolderNoticeProps) {
  const [known, setKnown] = useState<readonly KnownSharedFolder[]>([]);
  const [declined, setDeclined] = useState(false);
  const eligible = kind === 'folder' && !readOnly;
  useEffect(() => {
    if (!eligible) return;
    let live = true;
    folders
      .known()
      .then((list) => live && setKnown(list))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [eligible, folders, shared]);
  if (!eligible) return null;
  const status = shared.status.value;
  if (isNotConnected(status)) {
    return <NotConnectedNotice key={status} shared={shared} status={status} />;
  }
  if (declined) return null;
  const folder = inviteFolder({
    kind,
    readOnly,
    link: shared.link.value,
    linkErrors: shared.linkErrors.value,
    projectId,
    known,
  });
  if (!folder) return null;
  return (
    <InviteNotice
      shared={shared}
      folder={folder}
      count={people.list.value.length}
      projectId={projectId}
      onNotNow={() => setDeclined(true)}
    />
  );
}
