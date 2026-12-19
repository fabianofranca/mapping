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

/** The text a `name` expression gives for `value` of the field `key`, or `undefined` when it does not depend on it. */
function drawnFor(expr: unknown, key: string, value: string): string | undefined {
  if (typeof expr === 'string') return expr;
  if (!isRecord(expr)) return undefined;
  if (expr.$field === key) return value;
  if (expr.$switch !== key) return undefined;
  const cases = isRecord(expr.cases) ? expr.cases : {};
  return drawnFor(Object.hasOwn(cases, value) ? cases[value] : expr.default, key, value);
}

/**
 * The icon name an `icon` node's `name` expression draws for `value` of the field `key` (decision 16): a `$switch`
 * on that field picks its case (else its `default`), a `$field` of that field gives the value, and any other
 * expression leaves the value itself (what the field offers is compared as it is).
 */
export function drawnIconName(name: unknown, key: string, value: string): string {
  return drawnFor(name, key, value) ?? value;
}

/** Whether every `icon` node that reads `key` draws, for `value`, a library name the set does not have. */
export function drawsOutsideSet(
  nodes: readonly IconNodeRef[],
  key: string,
  value: string,
  set: IconSet,
): boolean {
  const reading = nodes.filter((node) => nameFields(node.name).includes(key));
  return (
    reading.length > 0 &&
    reading.every((node) => outsideSet(set, drawnIconName(node.name, key, value)))
  );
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
  const out: LibraryIssue[] = [];
  type.fields.forEach((field, fi) => {
    if (field.type !== 'enum') return;
    (field.options ?? []).forEach((option, oi) => {
      // A `<pack>:<name>` option belongs to a project pack, like a literal name; a `$switch` case may map it into the set.
      if (!drawsOutsideSet(nodes, field.key, option, set)) return;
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
  readonly sources?: readonly { readonly values?: Readonly<Record<string, string>> }[];
  readonly columns?: readonly IconFieldLike[];
  readonly fields?: readonly IconFieldLike[];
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

/** The targets of an `icon` field's `sources[].values` (an icon name) outside the set (`formatVersion` 42). */
function sourceValueIssues(
  specPath: string,
  field: IconFieldLike,
  at: string,
  set: IconSet,
): LibraryIssue[] {
  if (field.type !== 'icon') return [];
  return (field.sources ?? []).flatMap((source, si) =>
    Object.entries(source.values ?? {}).flatMap(([from, name]) =>
      outsideSet(set, name)
        ? [
            libraryIssue(
              'warning',
              specPath,
              `${at}.sources[${si}].values.${from}`,
              'library.iconSourceValueMissing',
              { name, from, key: field.key },
            ),
          ]
        : [],
    ),
  );
}

interface CodeValuesLike {
  readonly values?: Readonly<Record<string, Readonly<Record<string, string | null>>>>;
}

/** The keys of the `values` of an `icon` field in a `code` section (a platform's base or a case) outside the set. */
function codeSectionIssues(
  specPath: string,
  section: {
    readonly entry: CodeValuesLike;
    readonly at: string;
    readonly platform: string;
  },
  icons: ReadonlySet<string>,
  set: IconSet,
): LibraryIssue[] {
  return Object.entries(section.entry.values ?? {}).flatMap(([key, translation]) =>
    !icons.has(key)
      ? []
      : Object.keys(translation).flatMap((name) =>
          outsideSet(set, name)
            ? [
                libraryIssue(
                  'warning',
                  specPath,
                  `${section.at}.values.${key}.${name}`,
                  'library.iconCodeValueMissing',
                  { name, key, platform: section.platform },
                ),
              ]
            : [],
        ),
  );
}

/** `code.<platform>.values` (base and `variants` cases) of the type's `icon` fields: a key outside the set warns. */
function codeValueIssues(
  specPath: string,
  type: SpecAnnotationType,
  base: string,
  set: IconSet,
): LibraryIssue[] {
  const icons = new Set(type.fields.filter((f) => f.type === 'icon').map((f) => f.key));
  if (icons.size === 0) return [];
  return Object.entries(type.code ?? {}).flatMap(([platform, entry]) => {
    const at = `${base}.code.${platform}`;
    return [
      ...codeSectionIssues(specPath, { entry, at, platform }, icons, set),
      ...Object.entries(entry.variants?.cases ?? {}).flatMap(([value, kase]) =>
        codeSectionIssues(
          specPath,
          { entry: kase, at: `${at}.variants.cases.${value}`, platform },
          icons,
          set,
        ),
      ),
    ];
  });
}

/** The inner fields of a `table` (columns) or an `object` (fields) that exist in both versions. */
function nestedEnumIconIssues(
  specPath: string,
  pair: { old: IconFieldLike | undefined; field: IconFieldLike; here: string },
  set: IconSet,
): LibraryIssue[] {
  const { old, field, here } = pair;
  if (old === undefined || old.type !== field.type) return [];
  const inner =
    field.type === 'table'
      ? { prev: old.columns, next: field.columns, name: 'columns' }
      : field.type === 'object'
        ? { prev: old.fields, next: field.fields, name: 'fields' }
        : undefined;
  if (inner === undefined) return [];
  return enumIconOptionIssues(
    specPath,
    { previous: inner.prev ?? [], next: inner.next ?? [] },
    `${here}.${inner.name}`,
    set,
  );
}

/**
 * Level 2 (formatVersion 42): an `enum` field or column of the previous version that is now an `icon` warns once per
 * old option outside the new icon set: a value stored with it falls back to the placeholder. The warning sits at the
 * new field's `type`.
 */
export function enumIconOptionIssues(
  specPath: string,
  fields: {
    readonly previous: readonly IconFieldLike[];
    readonly next: readonly IconFieldLike[];
  },
  at: string,
  set: IconSet | undefined,
): LibraryIssue[] {
  if (set === undefined) return [];
  const before = new Map(fields.previous.map((f) => [f.key, f]));
  return fields.next.flatMap((field, i) => {
    const old = before.get(field.key) as
      (IconFieldLike & { options?: string[] }) | undefined;
    const here = `${at}[${i}]`;
    const nested = nestedEnumIconIssues(specPath, { old, field, here }, set);
    if (field.type !== 'icon' || old?.type !== 'enum') return nested;
    return [
      ...nested,
      ...(old.options ?? [])
        .filter((option) => outsideSet(set, option))
        .map((option) =>
          libraryIssue(
            'warning',
            specPath,
            `${here}.type`,
            'library.iconEnumOptionMissing',
            {
              option,
              key: field.key,
            },
          ),
        ),
    ];
  });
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
    ...sourceValueIssues(specPath, field, `${base}.fields[${fi}]`, set),
    ...(field.type === 'table'
      ? field.columns.flatMap((column, ci) => [
          ...defaultIssues(specPath, column, `${base}.fields[${fi}].columns[${ci}]`, set),
          ...sourceValueIssues(
            specPath,
            column,
            `${base}.fields[${fi}].columns[${ci}]`,
            set,
          ),
        ])
      : []),
  ]);
  return [
    ...defaults,
    ...codeValueIssues(specPath, type, base, set),
    ...styleIssues(specPath, type, base, set),
  ];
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
 * Level 2 (stage #5127, decision 18): a layer's `icon` is a name of the specialization's own set. A name missing from
 * the set, or a specialization with no `icons` declared, is an error at `layers[i].icon`.
 */
export function layerIconIssues(
  specPath: string,
  layers: readonly { readonly icon?: string | undefined }[],
  set: IconSet | undefined,
  iconsPath: string | undefined,
): LibraryIssue[] {
  const nodes: IconNodeRef[] = layers.flatMap((layer, i): IconNodeRef[] =>
    layer.icon === undefined ? [] : [{ path: `layers[${i}].icon`, name: layer.icon }],
  );
  return iconLiteralIssues(specPath, nodes, set, iconsPath);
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
