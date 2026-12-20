import type { z } from 'zod';
import {
  interpretsParamTargets,
  paramTarget,
  FORMAT_PLACEHOLDER,
  HEX_PLACEHOLDER,
} from './codeParams';
import { addSpecIssue, specMsg } from './specIssueCode';

// Validation of the `code` keys of `formatVersion` 16 (stage #1079) that survive the signature sheets (delivery #5492, D2):
// `calls` and `formats`, with `params` by path or positional. Below 16 each is an error at its path. `signature`, `ignore`
// and `fieldModels` still parse (the format of the keys belongs to zod in `spec.ts`); from `noSheetsFrom` they are
// `only allowed up to formatVersion N-1`, and below it nothing reads them.

type Path = (string | number)[];
type Add = (path: Path, message: string | ReturnType<typeof specMsg>) => void;

interface RawCode {
  signature?: string | undefined;
  ignore?: string[] | undefined;
  calls?: Record<string, string> | undefined;
  formats?: Record<string, string> | undefined;
  params?: Record<string, string | null> | undefined;
  slots?: Record<string, string | null> | undefined;
  variants?: { cases: Record<string, RawCode> } | undefined;
}

interface RawType {
  id: string;
  fields: readonly { key: string; type?: string }[];
  code?: Record<string, RawCode> | undefined;
  sources?: readonly { signature?: string | undefined }[] | undefined;
}

interface RawSpec {
  formatVersion: number;
  fieldModels?: unknown;
  layers: readonly { annotationTypes: readonly RawType[] }[];
}

const NEW_CODE_KEYS = ['signature', 'ignore', 'calls', 'formats'] as const;
const SHEET_CODE_KEYS = ['signature', 'ignore'] as const;
/** Each entry of `code` and each case of `variants`, with the path and the entry that contains it (the base). */
function eachCode(
  type: RawType,
  tp: Path,
  visit: (code: RawCode, path: Path, base: RawCode | null) => void,
): void {
  for (const [platform, entry] of Object.entries(type.code ?? {})) {
    const at = [...tp, 'code', platform];
    visit(entry, at, null);
    for (const [value, kase] of Object.entries(entry.variants?.cases ?? {})) {
      visit(kase, [...at, 'variants', 'cases', value], entry);
    }
  }
}

/** Before 16: each new key is an error at the exact path. */
function gateOlder(spec: RawSpec, add: Add): void {
  const only16 = (path: Path) => add(path, specMsg('spec.onlyFormat', { version: '16' }));
  if (spec.fieldModels !== undefined) only16(['fieldModels']);
  spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      const tp: Path = ['layers', li, 'annotationTypes', ti];
      eachCode(type, tp, (code, path) => {
        for (const key of NEW_CODE_KEYS)
          if (code[key] !== undefined) only16([...path, key]);
      });
      (type.sources ?? []).forEach((source, si) => {
        if (source.signature !== undefined) only16([...tp, 'sources', si, 'signature']);
      });
    });
  });
}

/**
 * A `formats` template of a field. It needs `{value}` or, on a `color` field, `{hex}` (`hexFrom`: the first version
 * that reads it); `{hex}` on another type is `spec.formatHexNotColor`, and below `hexFrom` it is `only allowed with
 * formatVersion N`.
 */
function checkCodeFormat(
  format: string,
  type: string | undefined,
  path: Path,
  hex: { readonly from: number; readonly formatVersion: number },
  add: Add,
): void {
  const hasValue = format.includes(FORMAT_PLACEHOLDER);
  if (format.includes(HEX_PLACEHOLDER)) {
    // Below `hexFrom` a template that also has `{value}` stays valid and reads `{hex}` as plain text, as before.
    if (hex.formatVersion < hex.from && hasValue) return;
    if (hex.formatVersion < hex.from) {
      return add(path, specMsg('spec.onlyFormat', { version: String(hex.from) }));
    }
    if (type !== 'color') {
      return add(
        path,
        specMsg('spec.formatHexNotColor', { placeholder: HEX_PLACEHOLDER }),
      );
    }
    return;
  }
  if (hasValue) return;
  const placeholder =
    type === 'color' && hex.formatVersion >= hex.from
      ? `${FORMAT_PLACEHOLDER} or ${HEX_PLACEHOLDER}`
      : FORMAT_PLACEHOLDER;
  add(path, specMsg('spec.formatNeedsPlaceholder', { placeholder }));
}

/** `ignore`, `formats` and the `params` paths of a `code` entry (or of a case). */
function checkCodeEntry(
  code: RawCode,
  path: Path,
  base: RawCode | null,
  fieldTypes: ReadonlyMap<string, string | undefined>,
  hex: { readonly from: number; readonly formatVersion: number },
  add: Add,
): void {
  for (const [key, format] of Object.entries(code.formats ?? {})) {
    if (!fieldTypes.has(key))
      add([...path, 'formats', key], specMsg('spec.notTypeField', { key }));
    else
      checkCodeFormat(format, fieldTypes.get(key), [...path, 'formats', key], hex, add);
  }
  const calls = { ...base?.calls, ...code.calls };
  for (const [key, value] of Object.entries(code.params ?? {})) {
    if (value === null) continue;
    const target = paramTarget(value);
    if (target.kind === 'path' && !Object.hasOwn(calls, target.call)) {
      add(
        [...path, 'params', key],
        specMsg('spec.callNotDeclared', { call: target.call }),
      );
    }
  }
}

/** From `noSheetsFrom`: the sheet keys are `only allowed up to formatVersion N-1`, at their path. */
function gateSheets(spec: RawSpec, noSheetsFrom: number, add: Add): void {
  const upTo = (path: Path) =>
    add(path, specMsg('spec.onlyUpToFormat', { version: String(noSheetsFrom - 1) }));
  if (spec.fieldModels !== undefined) upTo(['fieldModels']);
  spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      const tp: Path = ['layers', li, 'annotationTypes', ti];
      eachCode(type, tp, (code, path) => {
        for (const key of SHEET_CODE_KEYS)
          if (code[key] !== undefined) upTo([...path, key]);
      });
      (type.sources ?? []).forEach((source, si) => {
        if (source.signature !== undefined) upTo([...tp, 'sources', si, 'signature']);
      });
    });
  });
}

/**
 * A case's `null` in `params` or `slots` removes the inherited entry (`noSheetsFrom`): below the version it is
 * `only allowed with formatVersion N`, and from it the base must declare the key. A `null` in the base is a zod error.
 */
export function checkCaseNulls(
  spec: RawSpec,
  ctx: z.RefinementCtx,
  noSheetsFrom: number,
): void {
  const add: Add = (path, message) => addSpecIssue(ctx, path, message);
  spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      eachCode(type, ['layers', li, 'annotationTypes', ti], (code, path, base) => {
        if (base === null) return;
        for (const key of ['params', 'slots'] as const) {
          for (const [name, value] of Object.entries(code[key] ?? {})) {
            if (value !== null) continue;
            const problem =
              spec.formatVersion < noSheetsFrom
                ? specMsg('spec.onlyFormat', { version: String(noSheetsFrom) })
                : Object.hasOwn(base[key] ?? {}, name)
                  ? null
                  : specMsg('spec.nullNeedsBaseKey');
            if (problem !== null) add([...path, key, name], problem);
          }
        }
      });
    });
  });
}

/** The `code` keys that survive the sheets and the version gates of the sheet keys and of the case `null`. */
export function checkSignatureKeys(
  spec: RawSpec,
  ctx: z.RefinementCtx,
  versions: { readonly hexFrom: number; readonly noSheetsFrom: number },
): void {
  const add: Add = (path, message) => addSpecIssue(ctx, path, message);
  if (!interpretsParamTargets(spec.formatVersion)) return gateOlder(spec, add);
  if (spec.formatVersion >= versions.noSheetsFrom)
    gateSheets(spec, versions.noSheetsFrom, add);
  spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      const tp: Path = ['layers', li, 'annotationTypes', ti];
      const types = new Map(type.fields.map((f) => [f.key, f.type] as const));
      const hex = { from: versions.hexFrom, formatVersion: spec.formatVersion };
      eachCode(type, tp, (code, path, base) =>
        checkCodeEntry(code, path, base, types, hex, add),
      );
    });
  });
}
