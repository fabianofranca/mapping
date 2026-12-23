import { quotedName } from './quotedName';
import {
  ICONS_FORMAT,
  ICONS_FORMAT_VERSION,
  parseIconsFile,
  type IconSet,
} from './components/icons';
import { fail } from './errors';
import { fold } from './fold';
import { isRecord } from './isRecord';
import { ICON_PACK_ID_RE, iconPackFile } from './styleInvariants';
import type { Project, ProjectIconPack } from './types';

// Icon packs (v30, stage #4147, decisions 2 and 14): the operations and the text of the pack files. A pack is a
// `mapping-icons` file `icons/<id>.json` that the project cites (`iconPacks`); its content lives in memory like a
// specialization's `spec` (`ProjectIconPack.icons`, `null` when the file is missing or invalid). A pack created here
// always has at least one icon, so the file the session writes is always a valid `mapping-icons` file. Every function
// is pure and immutable and returns a new project, so one call is one undo entry.

/** A project with `iconPacks` replaced; an empty list is not kept (the key is absent when there are none). */
export function setIconPacks(p: Project, packs: readonly ProjectIconPack[]): Project {
  if (packs.length > 0) return { ...p, iconPacks: packs };
  const { iconPacks: _packs, ...rest } = p;
  void _packs;
  return rest;
}

/** The pack `id`; fails with `unknown-icon-pack`. */
export function requireIconPack(p: Project, id: string): ProjectIconPack {
  return p.iconPacks?.find((pack) => pack.id === id) ?? fail('unknown-icon-pack', id);
}

/** The set as it is written: the header first, then the `viewBox` and the icons; the header of the input is kept. */
function withHeader(set: IconSet): IconSet {
  const input: unknown = set;
  // Not an object: left as it is for `parseIconsFile` to refuse (`invalid-icon-pack`).
  if (!isRecord(input)) return set;
  const { format: _format, formatVersion: _version, ...rest } = input;
  void _format;
  void _version;
  const version =
    typeof input.formatVersion === 'number' ? input.formatVersion : ICONS_FORMAT_VERSION;
  return {
    format: ICONS_FORMAT,
    formatVersion: version,
    ...rest,
  } as unknown as IconSet;
}

/** The set validated as a `mapping-icons` file; fails with `invalid-icon-pack` (the first error in the message). */
function checkedSet(set: IconSet): IconSet {
  const header = withHeader(set);
  const result = parseIconsFile(header);
  if (!result.ok) fail('invalid-icon-pack', result.errors[0]);
  return header;
}

/** The name trimmed; fails when empty (`icon-pack-name-empty`) or used by another pack (`icon-pack-name-taken`). */
function checkedName(p: Project, name: string, selfId?: string): string {
  const text = name.trim();
  if (text === '') fail('icon-pack-name-empty', name);
  const key = fold(text);
  if (
    (p.iconPacks ?? []).some(
      (pack) => pack.id !== selfId && fold(pack.name.trim()) === key,
    )
  ) {
    fail('icon-pack-name-taken', text);
  }
  return text;
}

/** What `createIconPack` needs: the id (the file is `icons/<id>.json`), the name and the icons. */
export interface NewIconPackArgs {
  readonly id: string;
  readonly name: string;
  readonly icons: IconSet;
}

/**
 * Creates an icon pack. Fails with `invalid-icon-pack` (an id outside `^[a-z0-9][a-z0-9-]*$`, or `icons` that is not a
 * valid `mapping-icons` file with at least one icon), `duplicate-id`, `icon-pack-name-empty` and `icon-pack-name-taken`.
 */
export function createIconPack(p: Project, args: NewIconPackArgs): Project {
  if (!ICON_PACK_ID_RE.test(args.id)) fail('invalid-icon-pack', args.id);
  if ((p.iconPacks ?? []).some((pack) => pack.id === args.id))
    fail('duplicate-id', args.id);
  const name = checkedName(p, args.name);
  const pack: ProjectIconPack = {
    id: args.id,
    name,
    file: iconPackFile(args.id),
    icons: checkedSet(args.icons),
  };
  return setIconPacks(p, [...(p.iconPacks ?? []), pack]);
}

function replacePack(p: Project, next: ProjectIconPack): Project {
  return setIconPacks(
    p,
    (p.iconPacks ?? []).map((pack) => (pack.id === next.id ? next : pack)),
  );
}

/** Renames a pack. Fails with `unknown-icon-pack`, `icon-pack-name-empty` and `icon-pack-name-taken`. */
export function renameIconPack(p: Project, id: string, name: string): Project {
  const pack = requireIconPack(p, id);
  const text = checkedName(p, name, id);
  return text === pack.name ? p : replacePack(p, { ...pack, name: text });
}

/**
 * Adds icons (parsed from a `mapping-icons` file) to a pack; an icon with a name the pack already has is replaced.
 * The pack keeps its own `viewBox`; an added icon that has none of its own gets the added set's `viewBox` when it
 * differs. A pack whose file was missing or invalid starts from the added set. Fails with `unknown-icon-pack` and
 * `invalid-icon-pack`.
 */
export function addPackIcons(p: Project, id: string, added: IconSet): Project {
  const pack = requireIconPack(p, id);
  const incoming = checkedSet(added);
  const base = pack.icons;
  if (base === null) return replacePack(p, { ...pack, icons: incoming });
  const sameBox =
    base.viewBox[0] === incoming.viewBox[0] && base.viewBox[1] === incoming.viewBox[1];
  const carried = Object.fromEntries(
    Object.entries(incoming.icons).map(([name, def]) => [
      name,
      sameBox || def.viewBox !== undefined ? def : { ...def, viewBox: incoming.viewBox },
    ]),
  );
  const merged: IconSet = { ...base, icons: { ...base.icons, ...carried } };
  return replacePack(p, { ...pack, icons: checkedSet(merged) });
}

/**
 * Removes icons from a pack by name. Fails with `unknown-icon-pack`, `unknown-pack-icon` (a name the pack does not
 * have) and `invalid-icon-pack` (it would leave the pack with no icon: delete the pack instead).
 */
export function removePackIcons(
  p: Project,
  id: string,
  names: readonly string[],
): Project {
  const pack = requireIconPack(p, id);
  const set = pack.icons;
  const have = set?.icons ?? {};
  for (const name of names)
    if (!Object.hasOwn(have, name)) fail('unknown-pack-icon', name);
  if (set === null || names.length === 0) return p;
  const gone = new Set(names);
  const left = Object.fromEntries(
    Object.entries(set.icons).filter(([name]) => !gone.has(name)),
  );
  if (Object.keys(left).length === 0)
    fail('invalid-icon-pack', 'a pack keeps at least one icon');
  return replacePack(p, { ...pack, icons: { ...set, icons: left } });
}

/** Deletes a pack; fails with `unknown-icon-pack`. The file is removed by the session after the `mapping.json`. */
export function deleteIconPack(p: Project, id: string): Project {
  requireIconPack(p, id);
  return setIconPacks(
    p,
    (p.iconPacks ?? []).filter((pack) => pack.id !== id),
  );
}

/** Text of a pack file: the `mapping-icons` JSON with 2-space indentation. */
export function serializeIconPack(set: IconSet): string {
  return `${JSON.stringify(set, null, 2)}\n`;
}

/** The project's pack files (path → text), to write or export; a pack with no content has none. */
export function iconPackFiles(p: Project): Map<string, string> {
  const files = new Map<string, string>();
  for (const pack of p.iconPacks ?? []) {
    if (pack.icons !== null) files.set(pack.file, serializeIconPack(pack.icons));
  }
  return files;
}

/** `icons/` paths cited by a not-yet-validated `mapping.json`, so the storage can read them before `deserialize`. */
export function referencedIconPackFiles(text: string): string[] {
  try {
    return referencedIconPackFilesOf(JSON.parse(text));
  } catch {
    // It only finds out which pack files to read; invalid JSON is handled in `deserialize`.
    return [];
  }
}

/** Like `referencedIconPackFiles`, for whoever already parsed the JSON. */
export function referencedIconPackFilesOf(raw: unknown): string[] {
  const list: unknown = isRecord(raw) ? raw.iconPacks : null;
  if (!Array.isArray(list)) return [];
  return list.flatMap((pack: unknown) =>
    isRecord(pack) && typeof pack.file === 'string' ? [pack.file] : [],
  );
}

/** What reading one pack file gave: the text, or `null` when the file is missing. */
export type IconPackTexts = ReadonlyMap<string, string>;

/**
 * The project with the icons of each pack filled in from the text of its file. A missing file, invalid JSON or an
 * invalid `mapping-icons` file leaves the pack with `icons: null`; `onProblem` is told which pack and why.
 */
export function withPackIcons(
  p: Project,
  texts: IconPackTexts,
  onProblem?: (pack: ProjectIconPack, reason: string) => void,
): Project {
  if (p.iconPacks === undefined) return p;
  return {
    ...p,
    iconPacks: p.iconPacks.map((pack) => {
      const text = texts.get(pack.file);
      if (text === undefined) {
        onProblem?.(pack, 'missing');
        return { ...pack, icons: null };
      }
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch (error) {
        onProblem?.(pack, error instanceof Error ? error.message : String(error));
        return { ...pack, icons: null };
      }
      // The reason goes to the Diagnostics: the names of the file are marked as names.
      const result = parseIconsFile(json, quotedName);
      if (!result.ok) {
        onProblem?.(pack, result.errors[0] ?? 'invalid');
        return { ...pack, icons: null };
      }
      return { ...pack, icons: result.set };
    }),
  };
}
