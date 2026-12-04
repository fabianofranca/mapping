/** Command-line arguments of the server: `mapping-mcp.js --root <folder> [--root <folder>…] [--scratch <folder>…]`. */

export interface CliOptions {
  /** Roots as given (relative to the working directory of the MCP client). */
  readonly roots: readonly string[];
  /** Read-only scratch folders as given (the batch's `operationsFile` and images); optional. */
  readonly scratch: readonly string[];
  readonly help: boolean;
  readonly version: boolean;
  /** Runs a built-in plugin through the QuickJS executor, prints the result and exits (a self-check). */
  readonly checkPluginRunner: boolean;
  /** Local HTTP image server (default: on; `--no-http` turns it off). */
  readonly http: boolean;
  /** The git merge driver mode (`--merge-driver %O %A %B %P`): the four values git hands over; `null` outside it. */
  readonly mergeDriver: MergeDriverArgs | null;
  /** `--install-library <id> <folder> --registry <file> [--replace]`: installs an official library and exits; `null` outside it. */
  readonly installLibrary: InstallLibraryArgs | null;
  /** `--registered-libraries <file>`: the registry file whose ids are printed; `null` outside it. */
  readonly registeredLibraries: string | null;
}

/** The installer mode (stage #2861, RL3): the library `id`, the specializations `folder`, the registry file and `--replace`. */
export interface InstallLibraryArgs {
  readonly id: string;
  readonly folder: string;
  readonly registry: string;
  readonly replace: boolean;
}

/** What git hands the merge driver: the three temporary files (`%O`, `%A`, `%B`) and the path in the work tree (`%P`). */
export interface MergeDriverArgs {
  readonly base: string;
  readonly ours: string;
  readonly theirs: string;
  readonly path: string;
}

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export const USAGE = `Usage: node mapping-mcp.js --root <folder> [--root <folder>...] [--scratch <folder>...]

Mapping MCP server (stdio). Reads and writes projects in folders inside the roots.

  --root <folder>  folder that contains projects (repeat for more than one)
  --scratch <folder>  read-only folder for the batch's temporary files (operationsFile and images); never scanned for projects (repeatable)
  --no-http        do not start the local HTTP server (127.0.0.1) that delivers the tools' images by URL
  --check-plugin-runner  run a built-in plugin in the QuickJS executor and exit (checks the embedded WebAssembly)
  --merge-driver <base> <ours> <theirs> <path>  git merge driver for mapping.json (git passes %O %A %B %P); starts no server
  --install-library <id> <folder> --registry <file> [--replace]  install an official library (kotlin, material3-compose) into <folder>/<id>/ and record it in the registry file; prints one JSON line and starts no server
  --registered-libraries <file>  print the ids recorded in the registry file, one per line; starts no server
  --version        show the version
  --help           show this help
`;

/** The folder of `--<name> <folder>` or `--<name>=<folder>`; `null` if `arg` is another option. */
function folderOption(
  name: 'root' | 'scratch',
  arg: string,
  argv: readonly string[],
  index: number,
): { value: string; next: number } | null {
  let value: string | undefined;
  let next = index;
  if (arg === `--${name}`) {
    value = argv[++next];
    if (value !== undefined && value.startsWith('--')) value = undefined;
  } else if (arg.startsWith(`--${name}=`)) {
    value = arg.slice(`--${name}=`.length);
  } else {
    return null;
  }
  if (value === undefined || value === '') {
    throw new UsageError(`--${name} needs a folder`);
  }
  return { value, next };
}

/** The four values after `--merge-driver`: git's `%O %A %B %P`, none of them an option. */
function mergeDriverValues(argv: readonly string[], index: number): MergeDriverArgs {
  const values = argv.slice(index + 1, index + 5);
  if (values.length < 4 || values.some((v) => v === '' || v.startsWith('--'))) {
    throw new UsageError('--merge-driver needs <base> <ours> <theirs> <path>');
  }
  return { base: values[0]!, ours: values[1]!, theirs: values[2]!, path: values[3]! };
}

/** What the library options read so far; `libraryModes` turns it into the two modes. */
interface LibraryState {
  install: { id: string; folder: string } | null;
  registry: string | null;
  replace: boolean;
  registered: string | null;
}

/** The `count` values after the option at `index`, none of them empty or an option. */
function optionValues(
  name: string,
  needs: string,
  argv: readonly string[],
  index: number,
  count: number,
): string[] {
  const values = argv.slice(index + 1, index + 1 + count);
  if (values.length < count || values.some((v) => v === '' || v.startsWith('--'))) {
    throw new UsageError(`${name} needs ${needs}`);
  }
  return values;
}

/** The library options (`--install-library`, `--registry`, `--replace`, `--registered-libraries`): the index after it, or `null` for another option. */
function libraryOption(
  arg: string,
  argv: readonly string[],
  index: number,
  state: LibraryState,
): number | null {
  if (arg === '--replace') {
    state.replace = true;
    return index;
  }
  if (arg === '--install-library' && state.install) {
    throw new UsageError('--install-library can be given only once');
  }
  if (arg === '--install-library') {
    const [id, folder] = optionValues(arg, '<id> <folder>', argv, index, 2);
    state.install = { id: id!, folder: folder! };
    return index + 2;
  }
  if (arg === '--registry' || arg === '--registered-libraries') {
    const [file] = optionValues(arg, '<file>', argv, index, 1);
    const given = arg === '--registry' ? state.registry : state.registered;
    if (given !== null) throw new UsageError(`${arg} can be given only once`);
    if (arg === '--registry') state.registry = file!;
    else state.registered = file!;
    return index + 1;
  }
  return null;
}

/** `--install-library` and `--registered-libraries` start no server: no root, and not both. */
function checkLibraryModes(state: LibraryState, usesServer: boolean): void {
  const { install, registered } = state;
  if ((install || registered !== null) && usesServer) {
    throw new UsageError(
      '--install-library and --registered-libraries take no --root or --scratch',
    );
  }
  if (install && registered !== null) {
    throw new UsageError(
      '--install-library and --registered-libraries cannot be used together',
    );
  }
}

/** `--registry` is required by `--install-library` and goes only with it, like `--replace`. */
function checkLibraryOptions(state: LibraryState): void {
  const { install, registry, replace } = state;
  if (install && registry === null) {
    throw new UsageError('--install-library needs --registry <file>');
  }
  if (!install && (registry !== null || replace)) {
    throw new UsageError('--registry and --replace only go with --install-library');
  }
}

/** The two library modes. */
function libraryModes(
  state: LibraryState,
  usesServer: boolean,
): {
  installLibrary: InstallLibraryArgs | null;
  registeredLibraries: string | null;
} {
  checkLibraryModes(state, usesServer);
  checkLibraryOptions(state);
  const { install, registry, replace, registered } = state;
  const installLibrary =
    install && registry !== null ? { ...install, registry, replace } : null;
  return { installLibrary, registeredLibraries: registered };
}

export function parseArgs(argv: readonly string[]): CliOptions {
  const roots: string[] = [];
  const scratch: string[] = [];
  let help = false;
  let version = false;
  let checkPluginRunner = false;
  let http = true;
  let mergeDriver: MergeDriverArgs | null = null;
  const library: LibraryState = {
    install: null,
    registry: null,
    replace: false,
    registered: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--help' || arg === '-h') help = true;
    else if (arg === '--version' || arg === '-v') version = true;
    else if (arg === '--no-http') http = false;
    else if (arg === '--check-plugin-runner') checkPluginRunner = true;
    else if (arg === '--merge-driver') {
      mergeDriver = mergeDriverValues(argv, i);
      i += 4;
    } else {
      const afterLibrary = libraryOption(arg, argv, i, library);
      if (afterLibrary !== null) {
        i = afterLibrary;
        continue;
      }
      const root = folderOption('root', arg, argv, i);
      const folder = root ?? folderOption('scratch', arg, argv, i);
      if (folder === null) throw new UsageError(`unknown argument: ${arg}`);
      (root === null ? scratch : roots).push(folder.value);
      i = folder.next;
    }
  }
  const { installLibrary, registeredLibraries } = libraryModes(
    library,
    roots.length > 0 || scratch.length > 0,
  );
  const noServer =
    help ||
    version ||
    checkPluginRunner ||
    mergeDriver !== null ||
    installLibrary !== null ||
    registeredLibraries !== null;
  if (!noServer && roots.length === 0) {
    throw new UsageError('provide at least one root with --root <folder>');
  }
  return {
    roots,
    scratch,
    help,
    version,
    checkPluginRunner,
    http,
    mergeDriver,
    installLibrary,
    registeredLibraries,
  };
}
