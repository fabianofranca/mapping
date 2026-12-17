import { z } from 'zod';
import { operationSchema } from './operations';

// The accepted shape of a property whose value failed the operation schema (decision 26 of stage #4002): its
// type, its enum values (up to 10), its object keys or its `anyOf` alternatives, read from the operation schema
// itself. One function serves the inline batch and `operationsFile` (`mcp/operationsFile.ts`).

type JsonSchema = {
  type?: string | string[];
  const?: unknown;
  enum?: unknown[];
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  $ref?: string;
};

/** The most properties of one error that get their accepted shape. */
export const MAX_HINTED = 5;
const MAX_ENUM = 10;
const MAX_KEYS = 8;
const MAX_DEPTH = 3;

let cached: { root: JsonSchema; defs: Record<string, JsonSchema> } | undefined;

function schemaRoot(): { root: JsonSchema; defs: Record<string, JsonSchema> } {
  if (cached !== undefined) return cached;
  const json = z.toJSONSchema(operationSchema, {
    io: 'input',
    unrepresentable: 'any',
  }) as JsonSchema & { $defs?: Record<string, JsonSchema> };
  cached = { root: json, defs: json.$defs ?? {} };
  return cached;
}

function deref(schema: JsonSchema, defs: Record<string, JsonSchema>): JsonSchema {
  let current = schema;
  for (let i = 0; i < 8 && current.$ref !== undefined; i += 1) {
    const found = defs[current.$ref.replace('#/$defs/', '')];
    if (found === undefined) break;
    current = found;
  }
  return current;
}

/** The branch of a union that the data picks (the operation by its `op`), or the union itself. */
function branchFor(
  schema: JsonSchema,
  data: unknown,
  defs: Record<string, JsonSchema>,
): JsonSchema {
  const options = schema.oneOf ?? schema.anyOf;
  if (options === undefined || typeof data !== 'object' || data === null) return schema;
  const op = (data as { op?: unknown }).op;
  const picked = options
    .map((o) => deref(o, defs))
    .find((o) => o.properties?.op?.const === op);
  return picked ?? schema;
}

/** The schema at `path` of the batch, following the data to choose the branch of each union. */
function schemaAt(
  path: readonly PropertyKey[],
  data: unknown,
): { schema: JsonSchema; defs: Record<string, JsonSchema> } | undefined {
  const { root, defs } = schemaRoot();
  let schema = deref(root, defs);
  let value: unknown = data;
  for (const step of path) {
    schema = branchFor(deref(schema, defs), value, defs);
    schema = deref(schema, defs);
    if (typeof step === 'number') {
      // The list level of the batch itself has no `items` (the operation union is the root).
      const inner = Array.isArray(value) ? (value as unknown[])[step] : undefined;
      if (schema.items !== undefined) schema = schema.items;
      value = inner;
      continue;
    }
    const next = schema.properties?.[String(step)];
    if (next === undefined) return undefined;
    schema = next;
    value =
      typeof value === 'object' && value !== null ? (value as never)[step] : undefined;
  }
  return { schema: deref(schema, defs), defs };
}

function enumText(values: readonly unknown[]): string {
  const shown = values.slice(0, MAX_ENUM).map((v) => JSON.stringify(v));
  return shown.join(' | ') + (values.length > MAX_ENUM ? ' | …' : '');
}

function objectText(
  properties: Record<string, JsonSchema>,
  defs: Record<string, JsonSchema>,
  depth: number,
): string {
  if (depth >= MAX_DEPTH) return 'object';
  const keys = Object.keys(properties);
  const shown = keys
    .slice(0, MAX_KEYS)
    .map((k) => `${k}: ${typeText(properties[k]!, defs, depth + 1)}`);
  return `{ ${shown.join(', ')}${keys.length > MAX_KEYS ? ', …' : ''} }`;
}

function typeText(
  schema: JsonSchema,
  defs: Record<string, JsonSchema>,
  depth: number,
): string {
  const s = deref(schema, defs);
  if (s.const !== undefined) return JSON.stringify(s.const);
  if (s.enum !== undefined) return enumText(s.enum);
  const alternatives = s.anyOf ?? s.oneOf;
  if (alternatives !== undefined) {
    return alternatives.map((a) => typeText(a, defs, depth)).join(' | ');
  }
  if (s.properties !== undefined) return objectText(s.properties, defs, depth);
  if (s.items !== undefined) return `${typeText(s.items, defs, depth + 1)}[]`;
  const named = Array.isArray(s.type) ? s.type : [s.type ?? 'any'];
  // JSON Schema says `integer`; the message of a wrong type says "expected number", so name it for what it is (CL1, P7).
  return named.map((t) => (t === 'integer' ? 'whole number' : t)).join(' | ');
}

/** The accepted shape of the property at `path` of `data`, or `undefined` when the schema does not say. */
export function acceptedShape(
  path: readonly PropertyKey[],
  data: unknown,
): string | undefined {
  const found = schemaAt(path, data);
  if (found === undefined) return undefined;
  return typeText(found.schema, found.defs, 0);
}

/**
 * One text per failing issue, up to `MAX_HINTED`: `<path>: <zod message> (accepts: <shape>)`; an issue the schema
 * cannot describe keeps its message alone.
 */
export function issueTexts(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
  data: unknown,
): string[] {
  return issues.slice(0, MAX_HINTED).map((issue) => {
    const at = issue.path.map(String).join('.') || '(root)';
    const shape = acceptedShape(issue.path, data);
    return shape === undefined
      ? `${at}: ${issue.message}`
      : `${at}: ${issue.message} (accepts: ${shape})`;
  });
}
