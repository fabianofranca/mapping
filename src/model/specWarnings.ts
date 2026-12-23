import {
  LEGACY_SPEC_FORMAT,
  REMOVED_FIELD_TYPE,
  type IgnoredSpecField,
  type Spec,
  type SpecAnnotationType,
  type SpecCode,
  type SpecColumn,
} from './spec';
import { isAudited } from './accessibility';
import { conditionCircles, type SpecFieldGroup } from './specFieldDisplay';
import { designRule } from './design/rules';
import { designChangeEntries, ruleHasParam } from './specDesign';
import {
  isCompletionPatternError,
  matchAtEnd,
  parseCompletionPattern,
} from './completionPattern';
import { templateMessage, type ModelMessageTemplateCode } from './messages';

// Warnings of a valid specialization (stage 4): things that do not prevent the import, but
// are usually an oversight of whoever writes the file, or fields read and ignored (stage 9). Pure:
// used by `validate_specialization` (MCP), in the "generate, validate, fix" cycle of an agent
// that creates specializations, and by the app's import (only the ignored fields).

export type SpecWarningCode =
  /** Platform declared in `platforms` that no type uses in `code`. */
  | 'unused-platform'
  /** Type without `code` in a specialization that declares platforms. */
  | 'type-without-code'
  /**
   * Platform declared without `repo` in which some type has `code.<platform>.path`: the agent
   * does not know in which repository those files are (any `formatVersion`; v5 declares it).
   */
  | 'path-without-repo'
  /** The old `format` (`mapeador-spec`), still accepted on import. */
  | 'legacy-format'
  /** Field of a type that left the format (`REMOVED_FIELD_TYPE`): read and ignored. */
  | 'ignored-field'
  /** `allowedChildren` with many text ids: a `{ layer, groups }` clause covers the same. */
  | 'many-children-ids'
  /** Group of `layers[].groups` that no type of the layer uses. */
  | 'unused-group'
  /** Repository of `docRepos` that no `doc` uses. */
  | 'unused-doc-repo'
  /** `accessibility.label` on a type with no role or with `none`: the audit does not read it. */
  | 'label-without-role'
  /** `design.rules[].overrides` names a rule the design guide does not have (a newer catalog). */
  | 'design-unknown-rule'
  /** `design.rules[].params` names a parameter the rule does not have (a newer catalog). */
  | 'design-unknown-param'
  /** A `completion` rule of a `mentions` field whose `after` matches `@`: the people list takes the `@` (v39). */
  | 'mentions-completion'
  | 'condition-cycle';

export interface SpecWarning {
  readonly code: SpecWarningCode;
  /** Path in the same format as the errors (e.g. `layers[0].annotationTypes[2]`). */
  readonly path: string;
  readonly message: string;
  /** Message code in the `versions` catalog (the interface translates it); `message` is the catalog `en` text. */
  readonly messageCode: ModelMessageTemplateCode;
  /** The `{parameters}` of the `messageCode`. */
  readonly messageParams: Readonly<Record<string, string | number>>;
}

/** The warning with the catalog message (`message` is the catalog `en` text). */
function warning(
  code: SpecWarningCode,
  path: string,
  messageCode: ModelMessageTemplateCode,
  params: Readonly<Record<string, string | number>>,
): SpecWarning {
  return {
    code,
    path,
    message: templateMessage(messageCode, params).text,
    messageCode,
    messageParams: params,
  };
}

/** Warning for each field ignored on reading (`parseSpec` returns the list in `ignored`). */
export function ignoredFieldWarnings(
  ignored: readonly IgnoredSpecField[],
): SpecWarning[] {
  return ignored.map((field) =>
    warning('ignored-field', field.path, 'versions.ignoredField', {
      key: field.key,
      typeId: field.typeId,
      removed: REMOVED_FIELD_TYPE,
    }),
  );
}

/** How many text ids in a type's `allowedChildren` are enough to suggest a clause. */
const MANY_CHILD_IDS = 20;

/** `many-children-ids`: types with 20 or more text ids in `allowedChildren`. */
function manyChildIdsWarnings(spec: Spec): SpecWarning[] {
  const warnings: SpecWarning[] = [];
  spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      const ids = (type.allowedChildren ?? []).filter((c) => typeof c === 'string');
      if (ids.length < MANY_CHILD_IDS) return;
      warnings.push(
        warning(
          'many-children-ids',
          `layers[${li}].annotationTypes[${ti}].allowedChildren`,
          'versions.manyChildrenIds',
          { count: ids.length },
        ),
      );
    });
  });
  return warnings;
}

/** The texts a `mentions` trigger (`@` at the start or after a space) opens the people list on. */
const MENTION_PROBES: readonly { text: string; reach: number }[] = [
  { text: '@', reach: 0 },
  { text: ' @', reach: 1 },
  { text: '@a', reach: 0 },
  { text: ' @a', reach: 1 },
];

/** Whether the completion pattern `after` matches a text that has the `@` of a mention in the match. */
function afterMatchesMention(after: string): boolean {
  const pattern = parseCompletionPattern(after);
  if (isCompletionPatternError(pattern)) return false;
  return MENTION_PROBES.some(({ text, reach }) => {
    const found = matchAtEnd(pattern, text, { atStart: true });
    return found !== undefined && found.start <= reach;
  });
}

/**
 * `mentions-completion` (v39): a `mentions` field with a `completion` rule whose `after` matches the `@` of a
 * mention. While the mention trigger matches, the people list is the only list, so that rule is never offered.
 */
function mentionsCompletionWarnings(spec: Spec): SpecWarning[] {
  const warnings: SpecWarning[] = [];
  spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      type.fields.forEach((field, fi) => {
        if (field.type !== 'string' || field.mentions !== true) return;
        (field.completion?.rules ?? []).forEach((rule, ri) => {
          if (!afterMatchesMention(rule.after)) return;
          warnings.push(
            warning(
              'mentions-completion',
              `layers[${li}].annotationTypes[${ti}].fields[${fi}].completion.rules[${ri}].after`,
              'versions.mentionsCompletion',
              {},
            ),
          );
        });
      });
    });
  });
  return warnings;
}

/** `unused-group`: groups declared in a layer that no type of it uses. */
function unusedGroupWarnings(spec: Spec): SpecWarning[] {
  const warnings: SpecWarning[] = [];
  spec.layers.forEach((layer, li) => {
    const used = new Set(layer.annotationTypes.flatMap((type) => type.groups ?? []));
    (layer.groups ?? []).forEach((group, gi) => {
      if (used.has(group.id)) return;
      warnings.push(
        warning('unused-group', `layers[${li}].groups[${gi}]`, 'versions.unusedGroup', {
          group: group.id,
          layer: layer.id,
        }),
      );
    });
  });
  return warnings;
}

/**
 * `design-unknown-rule` and `design-unknown-param`: what depends on the catalog of rules, which grows with the MCP
 * version, so an older app or server still opens a file written for a newer one. The entry is ignored by the guidance.
 */
function designWarnings(spec: Spec): SpecWarning[] {
  const warnings: SpecWarning[] = [];
  for (const entry of designChangeEntries(spec.design)) {
    const at = `design.rules[${entry.index}]`;
    if (designRule(entry.overrides) === undefined) {
      warnings.push(
        warning('design-unknown-rule', `${at}.overrides`, 'versions.designUnknownRule', {
          id: entry.overrides,
        }),
      );
      continue;
    }
    for (const name of entry.params) {
      if (ruleHasParam(entry.overrides, name)) continue;
      warnings.push(
        warning(
          'design-unknown-param',
          `${at}.params.${name}`,
          'versions.designUnknownParam',
          {
            id: entry.overrides,
            name,
          },
        ),
      );
    }
  }
  return warnings;
}

/** `unused-doc-repo`: `docRepos` repositories that no object `doc` (of a type or of `documents`) cites. */
function unusedDocRepoWarnings(spec: Spec): SpecWarning[] {
  const used = new Set<string>();
  for (const layer of spec.layers) {
    for (const type of layer.annotationTypes) {
      if (typeof type.doc === 'object') used.add(type.doc.repo);
    }
  }
  for (const document of spec.documents ?? []) {
    if (typeof document.doc === 'object') used.add(document.doc.repo);
  }
  const warnings: SpecWarning[] = [];
  (spec.docRepos ?? []).forEach((repo, i) => {
    if (used.has(repo.id)) return;
    warnings.push(
      warning('unused-doc-repo', `docRepos[${i}]`, 'versions.unusedDocRepo', {
        repo: repo.id,
      }),
    );
  });
  return warnings;
}

/** How many `path`s the `code` entry declares: its own and that of each case of `variants`. */
function codePathCount(entry: SpecCode): number {
  const cases = Object.values(entry.variants?.cases ?? {});
  return (
    (entry.path !== undefined ? 1 : 0) + cases.filter((c) => c.path !== undefined).length
  );
}

/** `label` of a case of `accessibility.variants` whose resolved role (its own, else the base's) the audit does not read. */
function labelWithoutRoleCaseWarnings(
  type: SpecAnnotationType,
  path: string,
): SpecWarning[] {
  const a = type.accessibility;
  return Object.entries(a?.variants?.cases ?? {}).flatMap(([value, kase]) =>
    kase.label === undefined || isAudited(kase.role ?? a?.role)
      ? []
      : [
          warning(
            'label-without-role',
            `${path}.variants.cases.${value}.label`,
            'versions.labelWithoutRoleCase',
            { typeId: type.id, value },
          ),
        ],
  );
}

/**
 * The base label is read when the type has an audited role, or when some case of its `variants` gives
 * one and has no `label` of its own (a case `label` replaces the base one).
 */
function baseLabelRead(a: NonNullable<SpecAnnotationType['accessibility']>): boolean {
  return (
    isAudited(a.role) ||
    Object.values(a.variants?.cases ?? {}).some(
      (kase) => isAudited(kase.role) && kase.label === undefined,
    )
  );
}

/** `label` on a type (or on a case of its `variants`) that the audit does not read (no role, or `none`): valid, but with no effect. */
function labelWithoutRoleWarnings(spec: Spec): SpecWarning[] {
  const found: SpecWarning[] = [];
  spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      const a = type.accessibility;
      const path = `layers[${li}].annotationTypes[${ti}].accessibility`;
      if (a?.label !== undefined && !baseLabelRead(a)) {
        found.push(
          warning('label-without-role', `${path}.label`, 'versions.labelWithoutRole', {
            typeId: type.id,
          }),
        );
      }
      found.push(...labelWithoutRoleCaseWarnings(type, path));
    });
  });
  return found;
}

/** The fields of one level (the type, an object or a table) and the fields inside them. */
function levelCircles(
  fields: readonly SpecColumn[],
  groups: readonly SpecFieldGroup[] | undefined,
  path: string,
): SpecWarning[] {
  const circles = conditionCircles(fields, groups);
  const said = new Set<ReadonlySet<string>>();
  return fields.flatMap((field, i) => {
    const at = `${path}[${i}]`;
    const own: SpecWarning[] = [];
    const circle = circles.get(field.key);
    if (circle && !said.has(circle)) {
      said.add(circle);
      own.push(
        warning('condition-cycle', `${at}.visibleWhen`, 'versions.conditionCycle', {
          keys: fields.flatMap((f) => (circle.has(f.key) ? [f.key] : [])).join(', '),
        }),
      );
    }
    if (field.type === 'object') {
      own.push(...levelCircles(field.fields, undefined, `${at}.fields`));
    } else if (field.type === 'table') {
      own.push(...levelCircles(field.columns, undefined, `${at}.columns`));
    }
    return own;
  });
}

/** `condition-cycle`: one per circle of conditions, at the first field of it (decision 43 of #5789). */
function conditionCycleWarnings(spec: Spec): SpecWarning[] {
  return spec.layers.flatMap((layer, li) =>
    layer.annotationTypes.flatMap((type, ti) =>
      levelCircles(
        type.fields,
        type.fieldGroups,
        `layers[${li}].annotationTypes[${ti}].fields`,
      ),
    ),
  );
}

/** An arrow-only type is not instantiated by code (the arrow has no component): it has no `code` to declare. */
const needsCode = (type: SpecAnnotationType): boolean =>
  Object.keys(type.code ?? {}).length === 0 &&
  !(type.appliesTo?.length === 1 && type.appliesTo[0] === 'arrow');

/**
 * Warnings of the specialization (already validated), in file order (the type ones, then
 * `unused-platform` and `path-without-repo`, per platform, and finally the v11 ones:
 * `many-children-ids`, `unused-group` and `unused-doc-repo`, and the v18 `label-without-role`); `ignored` are the fields
 * ignored on reading (`parseSpec`), which come right after the old format.
 */
export function specWarnings(
  spec: Spec,
  ignored: readonly IgnoredSpecField[] = [],
): SpecWarning[] {
  const warnings: SpecWarning[] = [];
  if (spec.format === LEGACY_SPEC_FORMAT) {
    warnings.push(
      warning('legacy-format', 'format', 'versions.legacyFormat', {
        legacy: LEGACY_SPEC_FORMAT,
      }),
    );
  }

  warnings.push(...ignoredFieldWarnings(ignored));

  const platforms = spec.platforms ?? [];
  const used = new Set<string>();
  /** platform id → how many types have `code.<platform>.path`. */
  const withPath = new Map<string, number>();
  spec.layers.forEach((layer, li) => {
    layer.annotationTypes.forEach((type, ti) => {
      for (const [platform, entry] of Object.entries(type.code ?? {})) {
        used.add(platform);
        const paths = codePathCount(entry);
        if (paths > 0) withPath.set(platform, (withPath.get(platform) ?? 0) + paths);
      }
      if (platforms.length > 0 && needsCode(type)) {
        warnings.push(
          warning(
            'type-without-code',
            `layers[${li}].annotationTypes[${ti}]`,
            'versions.typeWithoutCode',
            { typeId: type.id },
          ),
        );
      }
    });
  });
  platforms.forEach((platform, i) => {
    if (used.has(platform.id)) return;
    warnings.push(
      warning('unused-platform', `platforms[${i}]`, 'versions.unusedPlatform', {
        id: platform.id,
      }),
    );
  });
  platforms.forEach((platform, i) => {
    const count = withPath.get(platform.id) ?? 0;
    if (platform.repo !== undefined || count === 0) return;
    warnings.push(
      warning('path-without-repo', `platforms[${i}]`, 'versions.pathWithoutRepo', {
        id: platform.id,
        count,
      }),
    );
  });
  warnings.push(
    ...manyChildIdsWarnings(spec),
    ...unusedGroupWarnings(spec),
    ...unusedDocRepoWarnings(spec),
    ...designWarnings(spec),
    ...labelWithoutRoleWarnings(spec),
    ...mentionsCompletionWarnings(spec),
    ...conditionCycleWarnings(spec),
  );
  return warnings;
}
