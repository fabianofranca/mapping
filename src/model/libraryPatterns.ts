import type { Spec } from './spec';

// Level 1 of `validateLibrary` for `patterns` (`formatVersion` 32, stage #3591, SP1): each entry's `file`
// and `doc` is a cited package file. It must be in the package; one that came without its text is "not
// read"; an empty document is a warning. The cited files are marked as referenced, so they are not
// "file not referenced by the specialization". This does not open the pattern file: its content is
// read where the pattern is used. No browser APIs.

/** A file of the package, as these checks read it (the text is absent for a binary or unread file). */
export interface PatternPackageFile {
  readonly text?: string | undefined;
}

/** What is wrong with a cited file: not in the package, not read as text, or an empty document. */
export type PatternFileProblem =
  | { kind: 'missing'; path: string; target: string }
  | { kind: 'notRead'; file: string }
  | { kind: 'emptyDoc'; path: string };

export interface PatternFileReport {
  readonly problems: PatternFileProblem[];
  /** Package paths the entries cite (resolved), found or not. */
  readonly referenced: string[];
}

/**
 * The files the `patterns` of the specialization cite. `resolve` turns a path of the specialization into
 * a package path; `files` maps a package path to its file.
 */
export function checkPatternFiles(
  spec: Pick<Spec, 'patterns'>,
  resolve: (ref: string) => string,
  files: ReadonlyMap<string, PatternPackageFile>,
): PatternFileReport {
  const problems: PatternFileProblem[] = [];
  const referenced: string[] = [];
  (spec.patterns ?? []).forEach((pattern, i) => {
    const cited: [string, string, boolean][] = [
      [pattern.file, `patterns[${i}].file`, false],
    ];
    if (pattern.doc !== undefined) cited.push([pattern.doc, `patterns[${i}].doc`, true]);
    for (const [ref, path, isDoc] of cited) {
      const target = resolve(ref);
      referenced.push(target);
      const file = files.get(target);
      if (file === undefined) problems.push({ kind: 'missing', path, target });
      else if (file.text === undefined) problems.push({ kind: 'notRead', file: target });
      else if (isDoc && file.text.trim() === '')
        problems.push({ kind: 'emptyDoc', path });
    }
  });
  return { problems, referenced };
}
