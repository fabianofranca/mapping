import { resolvePath } from './components/library';
import { iconNodes, parseIconsText, type IconSet } from './components/icons';
import { nameFields } from './libraryIcons';
import { isRecord } from './isRecord';
import type { Spec, SpecAnnotationType, SpecField } from './spec';
import { isLibraryIconName } from './specStyles';

// How usable a library is for an agent (decision 33 of #4002): counts and a hint per line, never an error or a warning.
// Pure; `validate_library` hands over the spec and a reader of the package's files.

/** The icon names listed in a line before "and N more". */
export const READINESS_ICON_SAMPLE = 5;

export interface ReadinessLine {
  readonly topic: 'usage' | 'design' | 'patterns' | 'iconFields' | 'relationArrows';
  readonly summary: string;
  readonly hint: string;
  readonly count?: number;
  readonly of?: number;
  readonly byWindowClass?: Readonly<Record<string, number>>;
  readonly first?: readonly { type: string; field: string; value: string }[];
}

type Read = (path: string) => string | undefined;

interface IconGap {
  readonly type: string;
  readonly field: string;
  readonly value: string;
}

function iconSet(spec: Spec, specPath: string, read: Read): IconSet | undefined {
  if (spec.icons === undefined) return undefined;
  const text = read(resolvePath(specPath, spec.icons));
  if (text === undefined) return undefined;
  const parsed = parseIconsText(text);
  return parsed.ok ? parsed.set : undefined;
}

/** The values a field offers to an icon name: an `enum`'s options or a `string`'s suggestions. */
function offered(field: SpecField): readonly string[] {
  if (field.type === 'enum') return field.options ?? [];
  if (field.type === 'string') return field.suggestions ?? [];
  return [];
}

/** The keys of the fields that an `icon` node of the component reads for its `name`. */
function iconReadKeys(text: string | undefined): ReadonlySet<string> {
  if (text === undefined) return new Set();
  try {
    const json: unknown = JSON.parse(text);
    return new Set(
      iconNodes(isRecord(json) ? json.template : undefined).flatMap((node) =>
        nameFields(node.name),
      ),
    );
  } catch {
    return new Set();
  }
}

function typeGaps(
  type: SpecAnnotationType,
  keys: ReadonlySet<string>,
  set: IconSet,
): IconGap[] {
  return type.fields
    .filter((field) => keys.has(field.key))
    .flatMap((field) =>
      offered(field)
        .filter((value) => isLibraryIconName(value) && !Object.hasOwn(set.icons, value))
        .map((value) => ({ type: type.id, field: field.key, value })),
    );
}

/** The `string` suggestions and `enum` options that an `icon` node's `name` reads and the set does not have. */
function iconGaps(spec: Spec, specPath: string, read: Read): IconGap[] {
  const set = iconSet(spec, specPath, read);
  if (set === undefined) return [];
  return spec.layers
    .flatMap((layer) => layer.annotationTypes)
    .filter((type) => type.component !== undefined)
    .flatMap((type) =>
      typeGaps(type, iconReadKeys(read(resolvePath(specPath, type.component!))), set),
    );
}

function patternsLine(spec: Spec): ReadinessLine {
  const patterns = spec.patterns ?? [];
  const byWindowClass: Record<string, number> = {};
  for (const pattern of patterns) {
    for (const cls of Object.keys(pattern.appliesIn ?? {})) {
      byWindowClass[cls] = (byWindowClass[cls] ?? 0) + 1;
    }
  }
  const classes = Object.entries(byWindowClass)
    .map(([cls, n]) => `${cls} ${n}`)
    .join(', ');
  return {
    topic: 'patterns',
    count: patterns.length,
    byWindowClass,
    summary:
      patterns.length === 0
        ? 'no screen patterns'
        : `${patterns.length} screen pattern(s)${classes === '' ? '' : `; by window class: ${classes}`}`,
    hint: 'patterns (and `appliesIn` per window class) are how list_patterns ranks screens; see "Screen patterns" in docs/SPEC-FORMAT.md',
  };
}

/** The readiness lines of a library: what an agent can use it for, with no error and no effect on `valid`. */
export function libraryReadiness(
  spec: Spec,
  specPath: string,
  read: Read,
): ReadinessLine[] {
  const types = spec.layers.flatMap((layer) => layer.annotationTypes);
  const components = types.filter((type) => type.component !== undefined);
  const withUsage = components.filter((type) => type.usage !== undefined).length;
  const gaps = iconGaps(spec, specPath, read);
  const relations = types.filter((type) => type.appliesTo?.includes('arrow'));
  const drawing = relations.filter((type) => type.arrows !== undefined).length;
  return [
    {
      topic: 'usage',
      count: withUsage,
      of: components.length,
      summary: `${withUsage} of ${components.length} component type(s) say when to use them (usage)`,
      hint: 'add `usage` (when, whenNot, alternatives) to each type with a component; see "usage" in docs/SPEC-FORMAT.md',
    },
    {
      topic: 'design',
      count: spec.design === undefined ? 0 : 1,
      summary:
        spec.design === undefined
          ? 'no design section'
          : 'the design section is declared',
      hint: 'a `design` section gives the design rules the audit reads; see "design" in docs/SPEC-FORMAT.md',
    },
    patternsLine(spec),
    {
      topic: 'iconFields',
      count: gaps.length,
      first: gaps.slice(0, READINESS_ICON_SAMPLE),
      summary: `${gaps.length} string suggestion(s) or enum option(s) read by an icon node are outside the icon set`,
      hint: 'add the icon to the set or remove the value; see "icons" in docs/SPEC-FORMAT.md',
    },
    {
      topic: 'relationArrows',
      count: drawing,
      of: relations.length,
      summary: `${drawing} of ${relations.length} relation type(s) declare how their arrows are drawn (arrows)`,
      hint: 'relation types draw arrows with `arrows`; see "arrows" in docs/SPEC-FORMAT.md',
    },
  ];
}
