// Takes the names out of an error message before it is copied from Settings › About (stage #5758,
// decision 39): addresses, text between double quotes, and project paths and file names. When in
// doubt it replaces more, never less. Pure; the console keeps the original message.

/** Folders of the project's own layout: their names are not the person's. */
const PROJECT_FOLDERS = [
  'comments',
  'resolved',
  'people',
  'proposals',
  'specs',
  'images',
  'icons',
  'backups',
];

/** Extensions of the files a project stores. */
const EXTENSIONS =
  'json|png|jpe?g|webp|gif|bmp|avif|svg|ttf|otf|woff2?|zip|md|js|mjs|txt|csv';

/** A `file:` address may have spaces: it goes to the extension when there is one. */
const FILE_ADDRESS = new RegExp(
  `\\bfile:(?:[^"'“”<>\\n]*?\\.(?:${EXTENSIONS})(?![\\w-])|[^\\s"'“”<>]*[^\\s"'“”<>.,:;)])`,
  'gi',
);
const ADDRESS = /\b(?:https?|data|blob):[^\s"'“”<>]*[^\s"'“”<>.,:;)]/gi;
/** What `JSON.parse` copies of the file into its message: it may hold quotes of its own. */
const JSON_SNIPPET = /(?:\.\.\.)?"[\s\S]*"(?:\.\.\.)?(?= is not valid JSON)/g;
const QUOTED = /"[^"]*"|“[^”]*”/g;
/**
 * A stretch of a message between punctuation: a path or a file name stays inside it, spaces,
 * parentheses (`(2)`) and apostrophes included.
 */
const STRETCH = /(?:\([^()\n]*\)|(?<=\p{L})'(?=\p{L})|[^:;,=()[\]{}|<>"'“”\n])+/gu;
const EXTENSION = new RegExp(`\\.(?:${EXTENSIONS})(?![\\w-]|\\.\\w)`, 'gi');
const FOLDER_START = new RegExp(`(?<![^\\s(])(?:${PROJECT_FOLDERS.join('|')})[/\\\\]`);
const ID =
  /^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{8,40}|(?:merge-)?\d{8}-\d{6}-[0-9a-f]{4})$/i;

const keeps = (part: string): boolean =>
  part === '' ||
  part === '.' ||
  part === '..' ||
  PROJECT_FOLDERS.includes(part) ||
  ID.test(part);

/** The last part of a path: an id stays, and so does the extension. */
function namedFile(part: string): string {
  const extension = [...part.matchAll(EXTENSION)].at(-1);
  if (!extension || extension.index + extension[0].length !== part.length) {
    return keeps(part) ? part : '<name>';
  }
  const stem = part.slice(0, extension.index);
  return `${keeps(stem) ? stem : '<name>'}${extension[0]}`;
}

function namedPath(path: string): string {
  const parts = path.split(/([/\\])/);
  return parts
    .map((part, i) => {
      if (i === parts.length - 1) return namedFile(part);
      // Odd positions are the separators themselves.
      return i % 2 === 1 || keeps(part) ? part : '<name>';
    })
    .join('');
}

/** Where the path begins: at a project folder, when only prose comes before it. */
function pathStart(text: string): number {
  const folder = FOLDER_START.exec(text);
  if (!folder || /[/\\]/.test(text.slice(0, folder.index))) return 0;
  return folder.index;
}

/** One stretch: keeps the prose around the path or file name it holds, if any. */
function namedStretch(stretch: string): string {
  const text = stretch.trim();
  const extension = [...text.matchAll(EXTENSION)].at(-1);
  const end = extension ? extension.index + extension[0].length : text.length;
  if (!extension && !/[/\\]/.test(text)) return stretch;
  const path = text.slice(0, end);
  const start = pathStart(path);
  const rest = text.slice(end);
  const after = rest === '' ? '' : namedStretch(rest);
  const lead = stretch.slice(0, stretch.length - stretch.trimStart().length);
  const trail = stretch.slice(stretch.trimEnd().length);
  return `${lead}${path.slice(0, start)}${namedPath(path.slice(start))}${after}${trail}`;
}

export function withoutNames(text: string): string {
  return text
    .replace(JSON_SNIPPET, '"<text>"')
    .replace(FILE_ADDRESS, '<address>')
    .replace(ADDRESS, '<address>')
    .replace(QUOTED, '"<text>"')
    .replace(STRETCH, namedStretch);
}
