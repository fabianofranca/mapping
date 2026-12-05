import {
  parseSpec,
  type DesignComponent,
  type DesignComponents,
  type Spec,
} from '../../../src/model';

// Small inline libraries for the unit tests of `resolveDesign` and `draftDesign` (stage #3585, DG3).
// Every name here is neutral and made up (decision 7): none is a case of the screen-quality benchmark.

export interface TypeInput {
  readonly id: string;
  readonly name?: string;
  readonly role?: string;
  readonly usage?: unknown;
  readonly fields?: readonly unknown[];
}

export interface LibraryInput {
  readonly tokens?: unknown;
  readonly types?: readonly TypeInput[];
  readonly design?: unknown;
  readonly formatVersion?: number;
  readonly containerClasses?: unknown;
}

/** An enum field of a type. */
export const enumField = (key: string, options: readonly string[]): unknown => ({
  key,
  label: key,
  type: 'enum',
  options,
  default: options[0],
});

/** The raw JSON of a small specialization (format 29 unless told otherwise). */
export function specJson(input: LibraryInput = {}): Record<string, unknown> {
  const types = input.types ?? [{ id: 'item' }];
  return {
    format: 'mapping-spec',
    formatVersion: input.formatVersion ?? 29,
    id: 'lib',
    name: 'Lib',
    version: 1,
    ...(input.tokens === undefined ? {} : { tokens: input.tokens }),
    ...(input.design === undefined ? {} : { design: input.design }),
    ...(input.containerClasses === undefined
      ? {}
      : { containerClasses: input.containerClasses }),
    layers: [
      {
        id: 'parts',
        name: 'Parts',
        color: '#3D7A5F',
        annotationTypes: types.map((type) => ({
          id: type.id,
          name: type.name ?? type.id,
          ...(type.role === undefined ? {} : { accessibility: { role: type.role } }),
          ...(type.usage === undefined ? {} : { usage: type.usage }),
          fields: type.fields ?? [],
        })),
      },
    ],
  };
}

/** The parsed specialization; a file that does not parse is a mistake in the test. */
export function specOf(input: LibraryInput = {}): Spec {
  const parsed = parseSpec(specJson(input));
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

/** A token with a value and, optionally, a `$group` and notices. */
export function token(
  value: unknown,
  group?: string,
  notice?: 'deprecated' | 'removed',
): unknown {
  return {
    $value: value,
    ...(group === undefined ? {} : { $group: group }),
    ...(notice === undefined ? {} : { $notices: [{ kind: notice, message: 'old' }] }),
  };
}

/** The tokens of a small library: name → value. */
export const tokensOf = (values: Record<string, unknown>): unknown => ({ values });

export type ComponentInput = { readonly template: unknown; readonly sizing?: unknown };

/** The components of a library, by type id (only the parts the inference reads). */
export function componentsOf(entries: Record<string, ComponentInput>): DesignComponents {
  return new Map(
    Object.entries(entries).map(([id, c]) => [
      id,
      { template: c.template, sizing: c.sizing } as unknown as DesignComponent,
    ]),
  );
}

/** A frame with a layout and children. */
export const frame = (
  layout: unknown,
  ...children: unknown[]
): Record<string, unknown> => ({
  type: 'frame',
  name: 'frame',
  layout,
  children,
});

/** A text node of a font size. */
export const text = (size: unknown): Record<string, unknown> => ({
  type: 'text',
  name: 'text',
  font: { size },
});

/** The slot of a template. */
export const slot: Record<string, unknown> = {
  type: 'slot',
  id: 'content',
  name: 'content',
};

export const FILL = { width: 'fill', height: 'fill' } as const;
