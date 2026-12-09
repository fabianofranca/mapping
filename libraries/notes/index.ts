// The notes library embedded in the build (app and MCP server). The source of truth is this folder:
// the files are imported as text (`?raw`), with no copy. `tests/model/notesLibrary.test.ts`
// checks that the package is valid and that this list has every file in the folder.
import bracketComponent from './components/bracket.json?raw';
import lineComponent from './components/line.json?raw';
import frameComponent from './components/frame.json?raw';
import noteComponent from './components/note.json?raw';
import textComponent from './components/text.json?raw';
import bracketDoc from './docs/bracket.md?raw';
import lineDoc from './docs/line.md?raw';
import frameDoc from './docs/frame.md?raw';
import noteDoc from './docs/note.md?raw';
import textDoc from './docs/text.md?raw';
import notesIcons from './icons.json?raw';
import notesSpec from './notes.spec.json?raw';

/** Identifier of the specialization (`notes.spec.json`). */
export const NOTES_ID = 'notes';
/** The specialization file, at the package root. */
export const NOTES_SPEC_FILE = 'notes.spec.json';

/** The package files: path relative to the package folder → text. */
export const NOTES_FILES: ReadonlyMap<string, string> = new Map([
  [NOTES_SPEC_FILE, notesSpec],
  ['icons.json', notesIcons],
  ['components/note.json', noteComponent],
  ['docs/note.md', noteDoc],
  ['components/text.json', textComponent],
  ['docs/text.md', textDoc],
  ['components/frame.json', frameComponent],
  ['docs/frame.md', frameDoc],
  ['components/bracket.json', bracketComponent],
  ['docs/bracket.md', bracketDoc],
  ['components/line.json', lineComponent],
  ['docs/line.md', lineDoc],
]);

/** The package as `applyBundledLibrary` reads it (`src/model/bundledLibrary.ts`). */
export const NOTES_LIBRARY = {
  id: NOTES_ID,
  specFile: NOTES_SPEC_FILE,
  files: NOTES_FILES,
  // The ids the library had before version 8 renamed them (decision 28): a project that applied it under one of them
  // is renamed to `notes` before the update.
  formerIds: ['notas'] as const,
} as const;
