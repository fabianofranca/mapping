import {
  addPackIcons,
  createIconPack,
  deleteIconPack,
  removePackIcons,
  renameIconPack,
  type ModelMessage,
} from '../model';
import {
  DEFAULT_ICON_VIEWBOX,
  type IconDef,
  type IconSet,
} from '../model/components/icons';
import { svgToIcon } from '../model/components/svgIcon';
import { PROJECT_WIDE } from './history';
import type { ActionResult, ProjectStore } from './history';

// Icon pack actions (stage #4147, TS8, decisions 14 and 31): the configuration window's Icons tab. Each action is one
// history entry (`store.apply`); the rules live in `src/model/iconPacks.ts`. The SVG intake (`convertSvgFiles`) is
// pure: the window reads the files and hands over their text, `svgToIcon` converts each one.

export interface IconPackActions {
  /** Creates a pack from converted icons; returns its id (a slug of the name, unique among the packs). */
  createIconPack(name: string, icons: IconSet): ActionResult<string>;
  renameIconPack(id: string, name: string): ActionResult;
  /** Adds icons to a pack; one with a name the pack already has is replaced. */
  addIconPackIcons(id: string, icons: IconSet): ActionResult;
  /** Removes icons by name; the last one cannot go (delete the pack instead). */
  removeIconPackIcons(id: string, names: readonly string[]): ActionResult;
  deleteIconPack(id: string): ActionResult;
}

export interface IconPackActionDeps {
  readonly store: ProjectStore;
}

/** A pack id from its name: lowercase letters and digits joined by `-`, `pack` when nothing is left, unique. */
export function iconPackIdFor(name: string, taken: readonly string[]): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = slug === '' ? 'pack' : slug;
  const used = new Set(taken);
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

export function createIconPackActions({ store }: IconPackActionDeps): IconPackActions {
  return {
    createIconPack: (name, icons) => {
      const taken = (store.project.peek()?.iconPacks ?? []).map((pack) => pack.id);
      const id = iconPackIdFor(name, taken);
      const result = store.apply((p) => createIconPack(p, { id, name, icons }));
      return result.ok ? { ok: true, value: id } : result;
    },
    renameIconPack: (id, name) => store.apply((p) => renameIconPack(p, id, name)),
    addIconPackIcons: (id, icons) => store.apply((p) => addPackIcons(p, id, icons)),
    removeIconPackIcons: (id, names) =>
      store.apply((p) => removePackIcons(p, id, names), PROJECT_WIDE),
    deleteIconPack: (id) => store.apply((p) => deleteIconPack(p, id), PROJECT_WIDE),
  };
}

/** One file the window read: its name and text, or `null` text with the reason it could not be read. */
export interface SvgSource {
  readonly file: string;
  readonly text: string | null;
  readonly problem?: string;
}

/** The error of one file: the converter's messages (translated by the window) or the reason in plain text. */
export interface SvgFileError {
  readonly file: string;
  /** The converter's messages joined, in English (the MCP's text). */
  readonly message: string;
  /** The converter's messages, for the window to translate; absent for a file that could not be read or a repeated name. */
  readonly problems?: readonly ModelMessage[];
}

export interface SvgImport {
  /** The icons that converted, as one icons file; `null` when none did. */
  readonly set: IconSet | null;
  /** The icon names, in file order. */
  readonly added: readonly string[];
  readonly errors: readonly SvgFileError[];
}

type ViewBox = readonly [number, number];

/** One file converted with the pack's `viewBox` (the first icon that converts gives it when there is none yet). */
function convertOne(source: SvgSource, box: ViewBox | undefined) {
  const options = (defaultViewBox: ViewBox | undefined) => ({
    file: source.file,
    ...(defaultViewBox === undefined ? {} : { defaultViewBox }),
  });
  const text = source.text ?? '';
  const first = svgToIcon(text, options(box));
  if (!first.ok || box !== undefined) return { result: first, box };
  // The first icon fixes the box and is converted again, so it omits its own `viewBox`.
  return { result: svgToIcon(text, options(first.viewBox)), box: first.viewBox };
}

/**
 * Converts SVG files into the icons of one `mapping-icons` set, in file order. A file that fails, could not be read or
 * gives a name another file already took is an error of its own; the others still convert. `known` is the `viewBox`
 * of the pack the icons go into (a new pack takes the first icon's).
 */
export function convertSvgFiles(
  sources: readonly SvgSource[],
  known?: ViewBox,
): SvgImport {
  const icons: Record<string, IconDef> = {};
  const usedBy = new Map<string, string>();
  const errors: SvgFileError[] = [];
  let box = known;
  for (const source of sources) {
    if (source.text === null) {
      errors.push({ file: source.file, message: source.problem ?? 'could not be read' });
      continue;
    }
    const step = convertOne(source, box);
    box = step.box;
    const { result } = step;
    if (!result.ok) {
      const message = result.problems.map((problem) => problem.text).join('; ');
      errors.push({ file: source.file, message, problems: result.problems });
      continue;
    }
    const name = result.name ?? '';
    const first = usedBy.get(name);
    if (first !== undefined) {
      const message = `the name "${name}" is already used by ${first}`;
      errors.push({ file: source.file, message });
      continue;
    }
    usedBy.set(name, source.file);
    icons[name] = result.icon;
  }
  const added = Object.keys(icons);
  return {
    set: added.length === 0 ? null : { viewBox: box ?? DEFAULT_ICON_VIEWBOX, icons },
    added,
    errors,
  };
}
