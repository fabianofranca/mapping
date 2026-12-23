import { messagePath } from '../model/quotedName';
import { t } from '../i18n';
import {
  fileNameKey,
  restoreShortHash,
  type Project,
  type RestoreCommit,
  type RestoreCopy,
} from '../model';
import { FOLDER_CONCURRENCY } from '../storage/folderConcurrency';
import type { SnapshotFiles } from '../storage/git/snapshotStorage';
import { mapLimit } from '../utils/mapLimit';
import { reportError } from '../utils/report';

// What the restore of a version reads from the commit and how it names and words the proposal
// (stage #3229, GR1, decisions 4 and 5). `buildRestoreProposal` is pure and gets all of this as
// plain input; `ProposalActions.restoreVersion` calls these, so reading and wording stay out of it.

/** The images that the commit cites and the open project does not, read from the commit. */
export interface CommitImages {
  /** The bytes of each one that could be read, by its path in the commit. */
  readonly blobs: ReadonlyMap<string, Blob>;
  /** The ones that could not (a Git LFS pointer without its object, a missing blob). */
  readonly unreadable: ReadonlySet<string>;
}

/**
 * Reads the images of `snapshot` that `current` does not cite (the same path is the same file, so
 * those are not read). A read that throws counts as unreadable: one broken image never stops the
 * restore, it is listed in the description.
 */
export async function readCommitImages(
  files: Pick<SnapshotFiles, 'readFile'>,
  snapshot: Project,
  current: Project,
): Promise<CommitImages> {
  const cited = new Set<string>();
  for (const c of current.containers) if (c.file !== null) cited.add(fileNameKey(c.file));
  const wanted = new Set<string>();
  for (const c of snapshot.containers) {
    if (c.file !== null && !cited.has(fileNameKey(c.file))) wanted.add(c.file);
  }
  const blobs = new Map<string, Blob>();
  const unreadable = new Set<string>();
  await mapLimit([...wanted], FOLDER_CONCURRENCY, async (file) => {
    const blob = await files.readFile(file).catch((e: unknown) => {
      reportError('restore.readImage', e);
      return null;
    });
    if (blob === null) unreadable.add(file);
    else blobs.set(file, blob);
  });
  return { blobs, unreadable };
}

/** `restore-<7-hex>`, then `-2`, `-3`… the first that is not in `used`. */
export function freeRestoreId(hash: string, used: ReadonlySet<string>): string {
  const base = `restore-${restoreShortHash(hash)}`;
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** The proposal's title and description, in the language of the app at the time (decision 5). */
export function restoreTexts(commit: RestoreCommit): {
  readonly title: string;
  readonly describe: (unreadable: readonly string[]) => string;
} {
  return {
    title: t('history.restore.title', {
      hash: restoreShortHash(commit.hash),
      subject: commit.subject,
    }),
    describe: (unreadable) =>
      [
        commit.author === null
          ? t('history.restore.descriptionNoAuthor', {
              hash: commit.hash,
              date: commit.date,
            })
          : t('history.restore.description', {
              hash: commit.hash,
              date: commit.date,
              author: commit.author,
            }),
        ...unreadable.map((file) => t('history.restore.descriptionUnreadable', { file })),
      ].join('\n'),
  };
}

/**
 * The bytes of each copy, by the path they go to in the project: an image from `images` (already
 * read), a package file read now. `null` when one cannot be read: a proposal missing a file would
 * be refused at the apply, so nothing is created.
 */
export async function readRestoreCopies(
  files: Pick<SnapshotFiles, 'readFile'>,
  copies: readonly RestoreCopy[],
  images: ReadonlyMap<string, Blob>,
): Promise<Map<string, Blob> | null> {
  const out = new Map<string, Blob>();
  let missing: string | null = null;
  await mapLimit(copies, FOLDER_CONCURRENCY, async (copy) => {
    const blob =
      images.get(copy.from) ??
      (await files.readFile(copy.from).catch((e: unknown) => {
        reportError('restore.readFile', e);
        return null;
      }));
    if (blob === null) missing ??= copy.from;
    else out.set(copy.to, blob);
  });
  if (missing !== null) {
    reportError(
      'restore.missingFile',
      new Error(`cannot read ${messagePath(missing)} at the commit`),
    );
    return null;
  }
  return out;
}
