export interface ReferenceLibrarySource {
  /** Id of the reference: the `id` of its specialization. */
  readonly id: string;
  readonly kind: 'official' | 'example';
  /** Folder (the package) or file of the repository, relative to its root. */
  readonly source: string;
  /** One English sentence of what the library demonstrates. */
  readonly shows: string;
  /** Whether `setup.sh --libraries` can install it into a workspace. */
  readonly installable: boolean;
}

export interface ReferenceArchiveFile {
  readonly path: string;
  readonly encoding: 'utf8' | 'base64';
  readonly data: string;
}

/** The JSON inside the gzip archive. */
export interface ReferenceArchive {
  readonly formatVersion: 1;
  readonly libraries: Readonly<Record<string, readonly ReferenceArchiveFile[]>>;
}

export declare const REFERENCE_LIBRARIES: readonly ReferenceLibrarySource[];
/** The files of every source (absolute paths), for a bundler's `watchFiles`. */
export declare function referenceSourceFiles(root: string): string[];
/** The gzip bytes of the archive; `root` is the repository root. */
export declare function buildReferenceArchive(root: string): Uint8Array;
