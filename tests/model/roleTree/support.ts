import { parseSpec, type SearchLibrary, type Spec } from '../../../src/model';
import type { ComponentFile } from '../../../src/model/components/componentFormat';

// Small inline libraries for the unit tests of the role tree translation (stage #3591, SP4). Every name is
// neutral and made up: none is a case of the screen-quality benchmark.

export interface TypeInput {
  readonly id: string;
  readonly name?: string;
  readonly role?: string;
  /** `usage.emphasis`: a level, or the options of a field by level. */
  readonly emphasis?: unknown;
  readonly fields?: readonly unknown[];
  /** The slots the component has, in template order; a string is the id, an object carries `accepts` and `max`. */
  readonly slots?: readonly (string | { id: string; accepts?: unknown; max?: number })[];
  readonly appliesIn?: Record<string, string[]>;
  /** The component fills both axes (a screen-like root). */
  readonly fill?: boolean;
  /** The type declares a component the library did not load: it is a candidate with no slot. */
  readonly unloaded?: boolean;
  /** The type declares no component at all: it is no candidate. */
  readonly noComponent?: boolean;
  readonly description?: string;
}

export interface LibraryInput {
  readonly id?: string;
  readonly name?: string;
  readonly types: readonly TypeInput[];
  readonly containerClasses?: unknown;
}

export const enumField = (key: string, options: readonly string[]): unknown => ({
  key,
  label: key,
  type: 'enum',
  options,
  default: options[0],
});

function componentOf(type: TypeInput): ComponentFile {
  const ids = (type.slots ?? []).map((s) => (typeof s === 'string' ? s : s.id));
  return {
    format: 'mapping-component',
    formatVersion: 4,
    id: type.id,
    name: type.name ?? type.id,
    size: { width: 100, height: 100 },
    ...(type.fill === true ? { sizing: { width: 'fill', height: 'fill' } } : {}),
    template: {
      type: 'frame',
      name: 'root',
      children: ids.map((id) => ({ type: 'slot', id })),
    },
  } as unknown as ComponentFile;
}

function typeJson(type: TypeInput): Record<string, unknown> {
  const slots = (type.slots ?? []).map((s) => (typeof s === 'string' ? { id: s } : s));
  return {
    id: type.id,
    name: type.name ?? type.id,
    ...(type.noComponent === true ? {} : { component: `${type.id}.component.json` }),
    fields: type.fields ?? [],
    ...(type.description === undefined ? {} : { description: type.description }),
    ...(type.role === undefined ? {} : { accessibility: { role: type.role } }),
    ...(type.emphasis === undefined ? {} : { usage: { emphasis: type.emphasis } }),
    ...(type.appliesIn === undefined ? {} : { appliesIn: type.appliesIn }),
    ...(slots.length === 0 ? {} : { slots }),
  };
}

export function specOf(input: LibraryInput): Spec {
  const parsed = parseSpec({
    format: 'mapping-spec',
    formatVersion: 30,
    id: input.id ?? 'lib',
    name: input.name ?? 'Lib',
    version: 1,
    ...(input.containerClasses === undefined
      ? {}
      : { containerClasses: input.containerClasses }),
    layers: [
      {
        id: 'main',
        name: 'Main',
        color: '#336699',
        annotationTypes: input.types.map(typeJson),
      },
    ],
  });
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.spec;
}

/** A library as the tool reads it: the parsed specialization and the component of each type. */
export function library(input: LibraryInput): SearchLibrary {
  return {
    spec: specOf(input),
    components: new Map(
      input.types
        .filter((t) => t.unloaded !== true && t.noComponent !== true)
        .map((t) => [t.id, componentOf(t)]),
    ),
  };
}
