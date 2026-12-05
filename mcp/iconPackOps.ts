import {
  addPackIcons,
  createIconPack,
  deleteIconPack,
  fail,
  ModelError,
  removePackIcons,
  renameIconPack,
  requireIconPack,
  serializeIconPack,
  type Change,
  type Project,
  type ProjectIconPack,
} from '../src/model';
import { parseIconsText, type IconSet } from '../src/model/components/icons';
import { createdIconPackFile } from '../src/model/proposalStyles';
import { ToolError } from './errors';
import type { SvgConversionArgs, SvgIconsConversion } from './iconImport';
import type { Operation } from './operations';

// The three icon pack operations of the batch (stage #4147, decision 26): `create_icon_pack`, `update_icon_pack` and
// `delete_icon_pack`. A pack is named by its id (the handle: it has no alias) or, for the update and the delete, by its
// name (case-insensitive). The icons come from SVG files converted like `import_icons` (`svg`) or from a ready
// `mapping-icons` file (`file`), both read from the roots or a scratch folder. Each function is pure over the batch's
// copy of the project; the batch hands over how the inputs are read (`IconPackInput`).

/** How the batch reads the pack inputs (the server reads the roots and the scratch folders, the batch does not). */
export interface IconPackInput {
  /** The icons of an `svg` input (a `.svg` file or a folder), converted like `import_icons`. */
  readonly convertSvg: (args: SvgConversionArgs) => Promise<SvgIconsConversion>;
  /** The text of a file in the roots or a scratch folder (the batch's `readSource`). */
  readonly readText: (path: string) => Promise<string>;
}

type IconPackOp = Extract<
  Operation,
  { op: 'create_icon_pack' | 'update_icon_pack' | 'delete_icon_pack' }
>;

export interface IconPackStep {
  readonly project: Project;
  readonly description: string;
  readonly created?: readonly { readonly kind: 'iconPack'; readonly id: string }[];
  /** A file of the `svg` input that did not convert, or a filter that was dropped: the others still count. */
  readonly warnings?: readonly {
    readonly file: string;
    readonly path: string;
    readonly message: string;
    readonly severity: 'warning';
  }[];
}

/** Names of the operations this module applies. */
export const ICON_PACK_OPS: ReadonlySet<string> = new Set([
  'create_icon_pack',
  'update_icon_pack',
  'delete_icon_pack',
]);

const quoted = (name: string) => `"${name}"`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The model's pack errors with the names the MCP gives them: the detail stays in the message. */
function translated<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if (
      error instanceof ModelError &&
      (error.code === 'duplicate-id' || error.code === 'icon-pack-name-taken')
    ) {
      throw new ToolError(
        'duplicate-icon-pack',
        error.code === 'duplicate-id'
          ? `the project already has an icon pack with the id ${error.message.replace(/^duplicate-id: /, '')}`
          : `another icon pack already has the name ${error.message.replace(/^icon-pack-name-taken: /, '')} (names are compared case-insensitively)`,
        { cause: error.code },
      );
    }
    throw error;
  }
}

/** The pack a text cites: its id, or its name (case-insensitive); `unknown-icon-pack` otherwise. */
function packOf(p: Project, text: string): ProjectIconPack {
  const packs = p.iconPacks ?? [];
  const key = text.trim().toLocaleLowerCase();
  const found =
    packs.find((pack) => pack.id === text) ??
    packs.find((pack) => pack.name.trim().toLocaleLowerCase() === key);
  if (found !== undefined) return found;
  return fail('unknown-icon-pack', text);
}

/** The model's `invalid-icon-pack`, so the message of the offending input reaches the agent. */
const invalidPack = (message: string): ModelError =>
  new ModelError('invalid-icon-pack', message);

/** The icons of a ready `mapping-icons` file. */
async function readIconsFile(path: string, input: IconPackInput): Promise<IconSet> {
  const parsed = parseIconsText(await input.readText(path));
  if (!parsed.ok) {
    throw invalidPack(`the icons file ${path} is not valid: ${parsed.errors[0] ?? ''}`);
  }
  return parsed.set;
}

interface Gathered {
  readonly set: IconSet | undefined;
  readonly warnings: NonNullable<IconPackStep['warnings']>;
}

const problemWarning = (file: string, message: string) =>
  ({ file, path: '', message, severity: 'warning' }) as const;

/** The `svg` input converted: a file that did not convert is a warning, none converting is `invalid-icon-pack`. */
async function gatherSvg(
  svg: string,
  conversion: Omit<SvgConversionArgs, 'svg'>,
  input: IconPackInput,
): Promise<{ set: IconSet; warnings: Gathered['warnings'] }> {
  const converted = await input.convertSvg({ svg, ...conversion });
  const warnings = [
    ...converted.errors.map((e) => problemWarning(e.file, `not imported: ${e.message}`)),
    ...converted.warnings.map((w) => problemWarning(w.file, w.message)),
  ];
  if (Object.keys(converted.set.icons).length === 0) {
    const why = converted.errors[0];
    throw invalidPack(
      `no SVG file of ${svg} could be converted to an icon${why === undefined ? '' : ` (${why.file}: ${why.message})`}`,
    );
  }
  return { set: converted.set, warnings };
}

/** Both inputs in one set: the `file` first, the `svg` icons after it (an icon of the same name is replaced by the svg's). */
function merged(fromFile: IconSet | undefined, fromSvg: IconSet): IconSet {
  if (fromFile === undefined) return fromSvg;
  const same =
    fromFile.viewBox[0] === fromSvg.viewBox[0] &&
    fromFile.viewBox[1] === fromSvg.viewBox[1];
  const carried = Object.fromEntries(
    Object.entries(fromSvg.icons).map(([name, icon]) => [
      name,
      same || icon.viewBox !== undefined ? icon : { ...icon, viewBox: fromSvg.viewBox },
    ]),
  );
  return { ...fromFile, icons: { ...fromFile.icons, ...carried } };
}

/** The conversion options the op gives (only the ones it sets). */
function svgOptions(op: {
  readonly colors?: SvgConversionArgs['colors'] | undefined;
  readonly mirror?: boolean | undefined;
  readonly ignoreFilters?: boolean | undefined;
}): Omit<SvgConversionArgs, 'svg'> {
  return {
    ...(op.colors === undefined ? {} : { colors: op.colors }),
    ...(op.mirror === undefined ? {} : { mirror: op.mirror }),
    ...(op.ignoreFilters === undefined ? {} : { ignoreFilters: op.ignoreFilters }),
  };
}

/** The icons `create_icon_pack` gives the pack: the `file`, the `svg`, or both merged (the svg's win). */
async function createdIcons(
  op: Extract<IconPackOp, { op: 'create_icon_pack' }>,
  input: IconPackInput,
): Promise<{ icons: IconSet; warnings: NonNullable<IconPackStep['warnings']> }> {
  if (op.svg === undefined && op.file === undefined) {
    throw new ToolError(
      'invalid-arguments',
      'give `svg` (a .svg file or a folder) or `file` (a ready `mapping-icons` .json), or both',
    );
  }
  const fromFile =
    op.file === undefined ? undefined : await readIconsFile(op.file, input);
  const svg =
    op.svg === undefined ? undefined : await gatherSvg(op.svg, svgOptions(op), input);
  const icons = svg === undefined ? fromFile : merged(fromFile, svg.set);
  return { icons: icons as IconSet, warnings: svg?.warnings ?? [] };
}

async function create(
  op: Extract<IconPackOp, { op: 'create_icon_pack' }>,
  p: Project,
  input: IconPackInput,
): Promise<IconPackStep> {
  const { icons, warnings } = await createdIcons(op, input);
  const project = translated(() =>
    createIconPack(p, { id: op.id, name: op.name, icons }),
  );
  const made = requireIconPack(project, op.id);
  return {
    project,
    description: `Create the icon pack ${quoted(made.name)} (${plural(Object.keys(made.icons?.icons ?? {}).length, 'icon')})`,
    created: [{ kind: 'iconPack', id: op.id }],
    ...(warnings.length === 0 ? {} : { warnings }),
  };
}

function hasChange(op: Extract<IconPackOp, { op: 'update_icon_pack' }>): boolean {
  return op.name !== undefined || op.svg !== undefined || (op.remove?.length ?? 0) > 0;
}

async function update(
  op: Extract<IconPackOp, { op: 'update_icon_pack' }>,
  p: Project,
  input: IconPackInput,
): Promise<IconPackStep> {
  if (!hasChange(op)) {
    throw new ToolError(
      'nothing-to-change',
      'give `name`, `svg` and/or `remove` (a list of icon names)',
    );
  }
  const target = packOf(p, op.pack);
  let project = p;
  const notes: string[] = [];
  let warnings: NonNullable<IconPackStep['warnings']> = [];
  if (op.name !== undefined) {
    const name = op.name;
    project = translated(() => renameIconPack(project, target.id, name));
    notes.push(`rename to ${quoted(name.trim())}`);
  }
  if (op.svg !== undefined) {
    const added = await gatherSvg(op.svg, svgOptions(op), input);
    project = addPackIcons(project, target.id, added.set);
    warnings = added.warnings;
    notes.push(`add or replace ${plural(Object.keys(added.set.icons).length, 'icon')}`);
  }
  if (op.remove !== undefined && op.remove.length > 0) {
    project = removePackIcons(project, target.id, op.remove);
    notes.push(`remove ${plural(op.remove.length, 'icon')}`);
  }
  return {
    project,
    description: `Update the icon pack ${quoted(target.name)}: ${notes.join(', ')}`,
    ...(warnings.length === 0 ? {} : { warnings }),
  };
}

function remove(
  op: Extract<IconPackOp, { op: 'delete_icon_pack' }>,
  p: Project,
): IconPackStep {
  const target = packOf(p, op.pack);
  return {
    project: deleteIconPack(p, target.id),
    description: `Delete the icon pack ${quoted(target.name)}`,
  };
}

/** Applies one icon pack operation to the batch's project. */
export async function applyIconPackOp(
  op: IconPackOp,
  p: Project,
  input: IconPackInput | undefined,
): Promise<IconPackStep> {
  if (op.op === 'delete_icon_pack') return remove(op, p);
  if (input === undefined) {
    throw new ToolError('invalid-arguments', 'this batch cannot read icon files');
  }
  return op.op === 'create_icon_pack' ? create(op, p, input) : update(op, p, input);
}

/**
 * The files of the icon packs the proposal's changes create, by path in the proposal (`icons/<id>.json`): the
 * `mapping-icons` text of each pack's icons, as the app writes it. A pack with no content in the change has none.
 */
export function proposalIconPackFiles(
  changes: readonly Pick<Change, 'entity' | 'kind' | 'to'>[],
): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  const encoder = new TextEncoder();
  for (const change of changes) {
    const file = createdIconPackFile(change);
    const to = change.to as { icons?: unknown } | null;
    if (file === null || to === null || typeof to.icons !== 'object' || to.icons === null)
      continue;
    files.set(file, encoder.encode(serializeIconPack(to.icons as IconSet)));
  }
  return files;
}
