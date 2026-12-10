import type { IconNodeRef, IconSet } from './components/icons';
import type { LibraryIssue } from './library';
import { libraryIssue } from './libraryIssue';
import type { SpecAnnotationType } from './spec';
import { isLibraryIconName } from './specStyles';
import { isRecord } from './isRecord';

// Icon checks in the library (CF7). Pure; `library.ts` calls these functions with what it
// already read. Level 2: every LITERAL name of an `icon` node exists in the set declared in `icons`.
// Level 3: an `enum` field read by the `name` of the node whose `options` are not in the set warns; so does
// an `icon` field's `default` (or a column's) and an example style's icon value (formatVersion 31) that is not in
// the set. A `<pack>:<name>` value belongs to a project pack and is not checked against the library's set.

/** An icon name written directly (text) in the `name` expression, with its path. */
export interface NameLiteral {
  readonly path: string;
  readonly value: string;
}

function branchLiterals(branches: readonly [unknown, string][]): NameLiteral[] {
  return branches.flatMap(([expr, at]) => nameLiterals(expr, at));
}

/** The literal texts the expression can produce (`then`/`else` of `$if`, `cases`/`default` of `$switch`). */
export function nameLiterals(expr: unknown, path: string): NameLiteral[] {
  if (typeof expr === 'string') return [{ path, value: expr }];
  if (!isRecord(expr)) return [];
  if ('$if' in expr)
    return branchLiterals([
      [expr.then, `${path}.then`],
      [expr.else, `${path}.else`],
    ]);
  if ('$switch' in expr) {
    const cases = isRecord(expr.cases) ? expr.cases : {};
    return branchLiterals([
      ...Object.entries(cases).map(([k, v]): [unknown, string] => [
        v,
        `${path}.cases.${k}`,
      ]),
      [expr.default, `${path}.default`],
    ]);
  }
  return [];
}

/** The fields the expression reads to produce the name (`$field`, direct or inside `$if`/`$switch`). */
export function nameFields(expr: unknown): string[] {
  if (!isRecord(expr)) return [];
  if (typeof expr.$field === 'string') return [expr.$field];
  const nested: unknown[] = [expr.then, expr.else, expr.default];
  if (isRecord(expr.cases)) nested.push(...Object.values(expr.cases));
  return nested.flatMap(nameFields);
}

/**
 * Level 2: every literal name of an `icon` node exists in the set. Without `icons` declared in the
 * specialization the name cannot be checked and the node would only draw a placeholder: an error too.
 */
export function iconLiteralIssues(
  file: string,
  nodes: readonly IconNodeRef[],
  set: IconSet | undefined,
  iconsPath: string | undefined,
): LibraryIssue[] {
  const out: LibraryIssue[] = [];
  for (const node of nodes) {
    for (const literal of nameLiterals(node.name, node.path)) {
      // `<pack>:<name>` is an icon of a project's icon pack: the library cannot know it (stage #4147, decision 22).
      if (!isLibraryIconName(literal.value)) continue;
      if (set !== undefined && Object.hasOwn(set.icons, literal.value)) continue;
      // Declared set but unreadable: the file's error was already given at level 1.
      if (iconsPath !== undefined && set === undefined) continue;
      out.push(
        iconsPath === undefined
          ? libraryIssue('error', file, literal.path, 'library.iconUnverifiable', {
              name: literal.value,
            })
          : libraryIssue('error', file, literal.path, 'library.iconMissing', {
              name: literal.value,
              path: iconsPath,
            }),
      );
    }
  }
  return out;
}

/** Whether `value` is a library icon name (no pack prefix) that the set does not have. */
const outsideSet = (set: IconSet, value: unknown): value is string =>
  typeof value === 'string' &&
  isLibraryIconName(value) &&
  !Object.hasOwn(set.icons, value);

/** Level 3: an `enum` option read by the `name` of the `icon` node that is not in the icon set. */
export function iconOptionIssues(
  specPath: string,
  type: SpecAnnotationType,
  base: string,
  nodes: readonly IconNodeRef[],
  set: IconSet | undefined,
): LibraryIssue[] {
  if (set === undefined) return [];
  const read = new Set(nodes.flatMap((node) => nameFields(node.name)));
  const out: LibraryIssue[] = [];
  type.fields.forEach((field, fi) => {
    if (field.type !== 'enum' || !read.has(field.key)) return;
    (field.options ?? []).forEach((option, oi) => {
      // A `<pack>:<name>` option belongs to a project pack, like a literal name.
      if (!outsideSet(set, option)) return;
      out.push(
        libraryIssue(
          'warning',
          specPath,
          `${base}.fields[${fi}].options[${oi}]`,
          'library.iconOptionMissing',
          { option, key: field.key },
        ),
      );
    });
  });
  return out;
}

interface IconFieldLike {
  readonly key: string;
  readonly type: string;
  readonly default?: unknown;
  readonly columns?: readonly IconFieldLike[];
}

function defaultIssues(
  specPath: string,
  field: IconFieldLike,
  at: string,
  set: IconSet,
): LibraryIssue[] {
  if (field.type !== 'icon' || !outsideSet(set, field.default)) return [];
  return [
    libraryIssue('warning', specPath, `${at}.default`, 'library.iconDefaultMissing', {
      name: field.default,
      key: field.key,
    }),
  ];
}

/** The `icon` cells of a style's table rows (the column keys that are icons), outside the set. */
function styleRowIssues(
  specPath: string,
  column: { readonly field: IconFieldLike; readonly style: string; readonly at: string },
  rows: unknown,
  set: IconSet,
): LibraryIssue[] {
  if (!Array.isArray(rows)) return [];
  const icons = (column.field.columns ?? []).filter((c) => c.type === 'icon');
  return rows.flatMap((row, ri) =>
    icons.flatMap((icon) => {
      const value: unknown = isRecord(row) ? row[icon.key] : undefined;
      if (!outsideSet(set, value)) return [];
      return [
        libraryIssue(
          'warning',
          specPath,
          `${column.at}[${ri}].${icon.key}`,
          'library.iconStyleMissing',
          {
            name: value,
            key: icon.key,
            style: column.style,
          },
        ),
      ];
    }),
  );
}

function styleIssues(
  specPath: string,
  type: SpecAnnotationType,
  base: string,
  set: IconSet,
): LibraryIssue[] {
  const fields = new Map<string, IconFieldLike>(type.fields.map((f) => [f.key, f]));
  return (type.styles ?? []).flatMap((style, si) =>
    Object.entries(style.values).flatMap(([key, value]) => {
      const field = fields.get(key);
      const at = `${base}.styles[${si}].values.${key}`;
      if (field?.type === 'table') {
        return styleRowIssues(specPath, { field, style: style.name, at }, value, set);
      }
      if (field?.type !== 'icon' || !outsideSet(set, value)) return [];
      return [
        libraryIssue('warning', specPath, at, 'library.iconStyleMissing', {
          name: value,
          key,
          style: style.name,
        }),
      ];
    }),
  );
}

/**
 * Level 3 (formatVersion 31): the `default` of an `icon` field or column and the icon values of the type's
 * example styles that are not in the set. Without a readable set nothing can be checked.
 */
export function iconFieldIssues(
  specPath: string,
  type: SpecAnnotationType,
  base: string,
  set: IconSet | undefined,
): LibraryIssue[] {
  if (set === undefined) return [];
  const defaults = type.fields.flatMap((field, fi) => [
    ...defaultIssues(specPath, field, `${base}.fields[${fi}]`, set),
    ...(field.type === 'table'
      ? field.columns.flatMap((column, ci) =>
          defaultIssues(specPath, column, `${base}.fields[${fi}].columns[${ci}]`, set),
        )
      : []),
  ]);
  return [...defaults, ...styleIssues(specPath, type, base, set)];
}

/** The `markup` items of a template, with the path of their `format` (through frames, `repeat`s and `slot` fallbacks). */
function markupFormats(template: unknown, path = 'template'): NameLiteral[] {
  if (!isRecord(template)) return [];
  const out: NameLiteral[] = [];
  if (template.type === 'text' && Array.isArray(template.runs))
    template.runs.forEach((item: unknown, i) => {
      if (isRecord(item) && 'markup' in item && typeof item.format === 'string')
        out.push({ path: `${path}.runs[${i}].format`, value: item.format });
    });
  if (Array.isArray(template.children))
    template.children.forEach((child: unknown, i) =>
      out.push(...markupFormats(child, `${path}.children[${i}]`)),
    );
  if (template.type === 'repeat')
    out.push(...markupFormats(template.template, `${path}.template`));
  if (template.type === 'slot')
    out.push(...markupFormats(template.fallback, `${path}.fallback`));
  return out;
}

/**
 * Level 2 (#4558, decision 16): the `format` of every `markup` item of a component is one the specialization declares
 * (`inlineFormats`), so a component never draws raw text for a typo.
 */
export function markupFormatIssues(
  file: string,
  template: unknown,
  declared: ReadonlySet<string>,
): LibraryIssue[] {
  return markupFormats(template)
    .filter((item) => !declared.has(item.value))
    .map((item) =>
      libraryIssue('error', file, item.path, 'library.inlineFormatUnknown', {
        id: item.value,
      }),
    );
}

/**
 * Level 2 (#4558, decision 17): the literal `icon` of a tag of an inline format exists in the icon set, like an `icon`
 * node's name. The error sits at `inlineFormats[i].tags.<name>.icon.icon`.
 */
export function inlineFormatIconIssues(
  specPath: string,
  formats: unknown,
  set: IconSet | undefined,
  iconsPath: string | undefined,
): LibraryIssue[] {
  if (!Array.isArray(formats)) return [];
  const nodes: IconNodeRef[] = formats.flatMap((format: unknown, i) => {
    const tags = isRecord(format) && isRecord(format.tags) ? format.tags : {};
    return Object.entries(tags).flatMap(([name, tag]): IconNodeRef[] => {
      const icon = isRecord(tag) && isRecord(tag.icon) ? tag.icon : undefined;
      return icon === undefined || !('icon' in icon)
        ? []
        : [{ path: `inlineFormats[${i}].tags.${name}.icon.icon`, name: icon.icon }];
    });
  });
  return iconLiteralIssues(specPath, nodes, set, iconsPath);
}
