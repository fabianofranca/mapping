import { NAMED_VALUES_VERSION } from '../src/model/specTokens';
import {
  importTokens,
  type CurrentTokens,
  type ImportDocument,
  type ImportFailure,
  type NameMode,
} from '../src/model/dtcg/importTokens';
import { exportTokens } from '../src/model/dtcg/exportTokens';
import { openPackage, type ComponentArgs } from './componentTools';
import { ToolError } from './errors';
import { packageByPath, readDtcgFile } from './library';
import { mergeOrdered } from './mergeOrdered';
import type { Roots } from './paths';

type Json = Record<string, unknown>;

// `plan_tokens_import` (stage #3088, decisions 8, 9 and 17): from DTCG documents (`.json` files inside the
// roots or inline) and the library package, the specialization's `tokens` with the documents merged in,
// the whole specialization ready to write, and the report. Read-only: it writes nothing (whoever writes is
// the agent). The server reads only JSON files; the conversion is `src/model/dtcg/importTokens.ts`.

/** One document of the call. */
export interface TokenDocumentArg {
  readonly file?: string | undefined;
  readonly content?: unknown;
  readonly axis?: string | undefined;
  readonly entry?: string | undefined;
}

export interface PlanTokensImportArgs {
  readonly path: string;
  readonly documents: readonly TokenDocumentArg[];
  readonly names?: NameMode | undefined;
}

const MAX_DOCUMENTS = 20;

const VERSION_HINT = `raise formatVersion to ${NAMED_VALUES_VERSION}; a library of 15 to 22 moves without other changes`;

const invalidArguments = (message: string): ToolError =>
  new ToolError('invalid-arguments', message);

/** The call's shape (the counts and the pairs); what the documents hold is the importer's to check. */
function checkArguments(documents: readonly TokenDocumentArg[]): void {
  if (documents.length === 0) throw invalidArguments('pass at least one document');
  if (documents.length > MAX_DOCUMENTS) {
    throw invalidArguments(
      `pass at most ${MAX_DOCUMENTS} documents, not ${documents.length}`,
    );
  }
  documents.forEach((document, index) => {
    const at = `documents[${index}]`;
    if ((document.file === undefined) === (document.content === undefined)) {
      throw invalidArguments(
        `${at}: pass exactly one of file (a .json inside the roots) and content`,
      );
    }
    if ((document.axis === undefined) !== (document.entry === undefined)) {
      throw invalidArguments(`${at}: pass axis and entry together, or neither`);
    }
  });
}

function parseDocument(text: string, label: string, file: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new ToolError('dtcg-invalid', `${label} is not valid JSON: ${reason}`, {
      path: file,
      document: label,
    });
  }
}

/** The documents of the call, with the files read (a `.json` inside the roots) and each one labeled. */
async function readDocuments(
  roots: Roots,
  documents: readonly TokenDocumentArg[],
): Promise<ImportDocument[]> {
  const out: ImportDocument[] = [];
  for (const [index, document] of documents.entries()) {
    const label = document.file ?? `documents[${index}]`;
    const content =
      document.file === undefined
        ? document.content
        : parseDocument(await readDtcgFile(roots, document.file), label, document.file);
    out.push({
      label,
      content,
      ...(document.axis === undefined ? {} : { axis: document.axis }),
      ...(document.entry === undefined ? {} : { entry: document.entry }),
    });
  }
  return out;
}

/** The importer's failure as the server's error: `dtcg-invalid` carries the path of the first problem. */
function failure(result: ImportFailure): ToolError {
  const where = result.path === undefined ? {} : { path: result.path };
  const document = result.document === undefined ? {} : { document: result.document };
  return new ToolError(result.code, result.message, {
    ...where,
    ...document,
    hint:
      result.code === 'dtcg-invalid'
        ? 'fix the document at the given path (each document is a DTCG object: tokens with `$value`, groups of them) and call again'
        : 'fix the arguments and call again',
  });
}

/** The file's own JSON with only `tokens` replaced: every other key stays as written, in its place. */
function withTokens(raw: Json, tokens: unknown): Json {
  return { ...raw, tokens: mergeOrdered(raw.tokens, tokens) };
}

const HINT =
  "nothing was written. Write the `spec` to the package's specialization file (only `tokens` changed) and run validate_library on the folder; read `report.dropped` and `report.renamed` first, because they are what the import left out or renamed.";

export async function planTokensImportTool(
  roots: Roots,
  args: PlanTokensImportArgs,
): Promise<Json> {
  checkArguments(args.documents);
  const documents = await readDocuments(roots, args.documents);
  const pkg = await packageByPath(roots, args.path);
  if (pkg.spec.formatVersion < NAMED_VALUES_VERSION) {
    throw new ToolError(
      'invalid-spec',
      `named values need formatVersion ${NAMED_VALUES_VERSION}, and this specialization is ${pkg.spec.formatVersion}`,
      { path: args.path, hint: VERSION_HINT },
    );
  }
  const rawText = await pkg.read(pkg.specPath);
  if (rawText === null) {
    throw new ToolError('path-not-found', `specialization file not found: ${args.path}`);
  }
  const raw = JSON.parse(rawText) as Json;
  const current = raw.tokens as CurrentTokens | undefined;
  const result = importTokens(current, documents, { names: args.names ?? 'leaf' });
  if (!result.ok) throw failure(result);
  return {
    path: args.path,
    tokens: result.tokens,
    spec: withTokens(raw, result.tokens),
    report: result.report,
    problems: [],
    hint: HINT,
  };
}

// `export_tokens` (stage #3088, FD3, decision 20): the library's tokens as DTCG documents, one per entry of an
// axis (or one at a selection). Read-only: it writes nothing (whoever writes the files is the agent). The
// conversion is `src/model/dtcg/exportTokens.ts`.

export interface ExportTokensArgs extends ComponentArgs {
  readonly axis?: string | undefined;
  readonly selection?: Readonly<Record<string, string>> | undefined;
}

const EXPORT_HINT =
  'nothing was written. Save each `files[].document` as JSON in a file named `files[].name`; read `report.resolved` and `report.leftOut` first, because they are what the documents hold in another form or do not hold.';

export async function exportTokensTool(
  roots: Roots,
  args: ExportTokensArgs,
): Promise<Json> {
  const { source } = await openPackage(roots, args);
  const result = exportTokens(source.spec.id, source.spec.tokens, {
    axis: args.axis,
    selection: args.selection,
  });
  if (!result.ok) {
    throw new ToolError(result.code, result.message, {
      hint: 'use an axis and entries the library declares (get_specialization lists them) and call again',
    });
  }
  const old = source.spec.formatVersion < NAMED_VALUES_VERSION;
  const notes = old
    ? [
        ...result.report.notes,
        `the library is at formatVersion ${source.spec.formatVersion}: the files are exported, but plan_tokens_import needs ${NAMED_VALUES_VERSION} to read them back`,
      ]
    : result.report.notes;
  return {
    spec: source.spec.id,
    files: result.files,
    report: { ...result.report, notes },
    hint: EXPORT_HINT,
  };
}
