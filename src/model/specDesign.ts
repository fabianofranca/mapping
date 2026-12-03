import type { z } from 'zod';
import {
  knownTokenKinds,
  type NamedTokenKind,
  type SpecTokens,
} from './components/tokens';
import { designRule } from './design/rules';
import { DESIGN_TOPIC_IDS } from './design/topics';
import { addSpecIssue, specMsg, type SpecMsg } from './specIssueCode';
import { groupMembers } from './specSuggestions';

// The `design` section at the root of the specialization and `topics` on a library document
// (`formatVersion` 29, stage #3585, DG2): the library's design rules, in the shape the format checks and
// keeps as written (the `{ "$tokens" }` and `{ "$token" }` references are not resolved here). Both are
// outside the version contract. The shapes and the cross checks (tokens, class sets, types, fields and
// options, rule ids and topics) live here; `spec.ts` only gives the keys and the calls. The warnings that
// depend on the catalog of rules (`design-unknown-rule`, `design-unknown-param`) are `specWarnings`'s.
// No browser APIs: reusable by the MCP server.

/** First `formatVersion` of `design` and of `topics` on a library document. */
export const DESIGN_VERSION = 29;
/** Longest `text` of an own rule and `reason` of a change, in characters. */
export const MAX_DESIGN_TEXT = 500;

/** A number, or a number token by name. */
export type SpecDesignNumber = number | { $token: string };
/** A token group, or an explicit list: how the scale and the roles are given. */
export type SpecDesignGroup = { $tokens: string };

export interface SpecDesignScreenMargin {
  by: string;
  values: Record<string, SpecDesignNumber>;
}

export interface SpecDesignAction {
  type: string;
  where?: Record<string, string | string[]>;
}

/** A rule of the library itself (`lib.<name>`). */
export interface SpecDesignOwnRule {
  id: string;
  topic: string;
  text: string;
  severity?: 'must' | 'should';
  why?: string;
}

/** A change to a generic rule: its parameters, its on/off or its check. */
export interface SpecDesignChange {
  overrides: string;
  reason: string;
  off?: true;
  params?: Record<string, number>;
  check?: false;
}

export type SpecDesignRule = SpecDesignOwnRule | SpecDesignChange;

/** The section as written in the file. */
export interface SpecDesign {
  spacing?: {
    scale?: SpecDesignGroup | SpecDesignNumber[];
    screenMargin?: SpecDesignNumber | SpecDesignScreenMargin;
  };
  typography?: { roles?: SpecDesignGroup | string[] };
  actions?: { primary?: SpecDesignAction[] };
  rules?: SpecDesignRule[];
}

type Path = (string | number)[];
type Obj = Readonly<Record<string, unknown>>;
type Add = (path: Path, message: string | SpecMsg) => void;

const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const DESIGN_KEYS = new Set(['spacing', 'typography', 'actions', 'rules']);
const SPACING_KEYS = new Set(['scale', 'screenMargin']);
const MARGIN_KEYS = new Set(['by', 'values']);
const ACTION_KEYS = new Set(['type', 'where']);
const OWN_KEYS = new Set(['id', 'topic', 'text', 'severity', 'why']);
const CHANGE_KEYS = new Set(['overrides', 'reason', 'off', 'params', 'check']);
const OWN_ID = /^lib\.[a-z0-9][a-z0-9-]*$/;

/** What the cross checks read from the rest of the specialization. */
interface Env {
  readonly add: Add;
  readonly tokens: unknown;
  /** Name → kind of each token (`undefined` when the tokens are malformed: `checkTokens` reports them). */
  readonly kinds: ReadonlyMap<string, NamedTokenKind> | undefined;
  /** Class set id → the ids of its classes. */
  readonly sets: ReadonlyMap<string, ReadonlySet<string>>;
  /** Type id → enum field key → options (the top-level fields only). */
  readonly types: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>;
}

/** The specialization as `checkDesign` reads it. */
export interface DesignHost {
  readonly formatVersion: number;
  readonly design?: unknown;
  readonly tokens?: unknown;
  readonly containerClasses?: unknown;
  readonly layers: readonly {
    readonly annotationTypes: readonly {
      readonly id: string;
      readonly fields: readonly {
        readonly key: string;
        readonly type: string;
        readonly options?: readonly string[] | undefined;
      }[];
    }[];
  }[];
}

const onlyCurrent = (): SpecMsg =>
  specMsg('spec.onlyFormat', { version: String(DESIGN_VERSION) });

function tokenKinds(tokens: unknown): ReadonlyMap<string, NamedTokenKind> | undefined {
  try {
    return knownTokenKinds(tokens as SpecTokens | undefined);
  } catch {
    return undefined;
  }
}

function classSets(raw: unknown): ReadonlyMap<string, ReadonlySet<string>> {
  const out = new Map<string, ReadonlySet<string>>();
  if (!Array.isArray(raw)) return out;
  for (const set of raw) {
    if (!isObject(set) || typeof set.id !== 'string' || !Array.isArray(set.classes))
      continue;
    const ids = set.classes.flatMap((c: unknown) =>
      isObject(c) && typeof c.id === 'string' ? [c.id] : [],
    );
    out.set(set.id, new Set(ids));
  }
  return out;
}

function typeFields(layers: DesignHost['layers']): Env['types'] {
  const out = new Map<string, ReadonlyMap<string, readonly string[]>>();
  for (const layer of layers) {
    for (const type of layer.annotationTypes) {
      const enums = new Map<string, readonly string[]>();
      for (const field of type.fields) {
        if (field.type === 'enum') enums.set(field.key, field.options ?? []);
      }
      out.set(type.id, enums);
    }
  }
  return out;
}

const shape = (add: Add, path: Path, expected: string): void =>
  add(path, specMsg('spec.designShape', { expected }));

/** Unknown keys of an object, each at its own path. */
function checkKeys(entry: Obj, allowed: ReadonlySet<string>, path: Path, env: Env): void {
  for (const key of Object.keys(entry)) {
    if (!allowed.has(key)) {
      env.add([...path, key], specMsg('spec.designKeyUnknown', { key }));
    }
  }
}

/** `value` is an object (reports `must be an object` otherwise); an empty one is `cannot be empty`. */
function objectAt(value: unknown, path: Path, env: Env): Obj | undefined {
  if (!isObject(value)) {
    env.add(path, specMsg('spec.mustBeObject'));
    return undefined;
  }
  if (Object.keys(value).length === 0) {
    env.add(path, specMsg('spec.notEmpty'));
    return undefined;
  }
  return value;
}

/** Text of 1 to `MAX_DESIGN_TEXT` characters at `path`; `undefined` means `required`. */
function checkText(value: unknown, path: Path, env: Env): void {
  if (value === undefined) env.add(path, specMsg('spec.required'));
  else if (typeof value !== 'string') env.add(path, specMsg('spec.mustBeText'));
  else if (value === '') env.add(path, specMsg('spec.notEmpty'));
  else if (value.length > MAX_DESIGN_TEXT) {
    env.add(path, specMsg('spec.designTextMax', { max: MAX_DESIGN_TEXT }));
  }
}

// ---- Tokens --------------------------------------------------------------------------------------

/** A number token by name (a role is a number token or a composite with a number `size`). */
function tokenProblem(name: string, env: Env, role: boolean): SpecMsg | undefined {
  const { kinds } = env;
  if (kinds === undefined) return undefined;
  const kind = kinds.get(name);
  if (kind === undefined) return specMsg('spec.tokenMissing', { name });
  if (role) {
    const isRole =
      kind === 'number' ||
      (kind === 'composite' && kinds.get(`${name}.size`) === 'number');
    return isRole ? undefined : specMsg('spec.designNotRole', { name });
  }
  if (kind === 'number') return undefined;
  if (kind === 'color') return specMsg('spec.tokenColorNotNumber', { name });
  if (kind === 'family') return specMsg('spec.tokenFamilyNotNumber', { name });
  return specMsg('spec.tokenCompositeNotNumber', { name });
}

function checkTokenName(name: unknown, path: Path, env: Env, role: boolean): void {
  if (typeof name !== 'string') return shape(env.add, path, 'a token name');
  const problem = tokenProblem(name, env, role);
  if (problem !== undefined) env.add(path, problem);
}

/** `{ "$tokens": "<group>" }`: the group has tokens and each one is a number (or a type role). */
function checkGroup(ref: Obj, path: Path, env: Env, role: boolean): void {
  checkKeys(ref, new Set(['$tokens']), path, env);
  const group = ref.$tokens;
  if (typeof group !== 'string') return shape(env.add, path, '{ "$tokens": "<group>" }');
  if (env.kinds === undefined) return;
  const members = groupMembers(group, env.tokens);
  if (members.length === 0) {
    env.add(path, specMsg('spec.designGroupEmpty', { group }));
    return;
  }
  for (const name of members) {
    if (tokenProblem(name, env, role) === undefined) continue;
    env.add(
      path,
      specMsg(role ? 'spec.designGroupNotRole' : 'spec.designGroupNotNumber', {
        name,
        group,
      }),
    );
  }
}

/** A number (0 or more, or greater than 0) or `{ "$token": "<name>" }` at `path`. */
function checkNumber(value: unknown, path: Path, env: Env, positive: boolean): void {
  if (typeof value === 'number') {
    const ok = Number.isFinite(value) && (positive ? value > 0 : value >= 0);
    if (!ok) {
      env.add(
        path,
        specMsg(
          positive ? 'spec.containerClassBelowInvalid' : 'spec.designMustBeNonNegative',
        ),
      );
    }
  } else if (isObject(value) && '$token' in value) {
    checkKeys(value, new Set(['$token']), path, env);
    checkTokenName(value.$token, path, env, false);
  } else {
    shape(env.add, path, 'a number or { "$token": "<name>" }');
  }
}

// ---- spacing, typography, actions -------------------------------------------------------------------

function checkScale(value: unknown, path: Path, env: Env): void {
  if (Array.isArray(value)) {
    if (value.length < 2) env.add(path, specMsg('spec.designListMin', { min: 2 }));
    value.forEach((item, i) => checkNumber(item, [...path, i], env, true));
  } else if (isObject(value) && '$tokens' in value) {
    checkGroup(value, path, env, false);
  } else {
    shape(env.add, path, '{ "$tokens": "<group>" } or a list of numbers and tokens');
  }
}

function checkMarginValues(by: string, values: unknown, path: Path, env: Env): void {
  const entries = objectAt(values, path, env);
  if (entries === undefined) return;
  const known = env.sets.get(by);
  for (const [name, value] of Object.entries(entries)) {
    if (known !== undefined && !known.has(name)) {
      env.add(
        [...path, name],
        specMsg('spec.designClassUndeclared', { set: by, class: name }),
      );
    } else {
      checkNumber(value, [...path, name], env, false);
    }
  }
}

function checkMapMargin(margin: Obj, path: Path, env: Env): void {
  checkKeys(margin, MARGIN_KEYS, path, env);
  const by = margin.by;
  if (by === undefined) env.add([...path, 'by'], specMsg('spec.required'));
  else if (typeof by !== 'string') env.add([...path, 'by'], specMsg('spec.mustBeText'));
  else if (!env.sets.has(by)) {
    env.add([...path, 'by'], specMsg('spec.designClassSetUndeclared', { set: by }));
  }
  if (margin.values === undefined) env.add([...path, 'values'], specMsg('spec.required'));
  else if (typeof by === 'string')
    checkMarginValues(by, margin.values, [...path, 'values'], env);
}

function checkMargin(value: unknown, path: Path, env: Env): void {
  if (isObject(value) && ('by' in value || 'values' in value))
    checkMapMargin(value, path, env);
  else checkNumber(value, path, env, false);
}

function checkSpacing(value: unknown, env: Env): void {
  const path: Path = ['design', 'spacing'];
  const spacing = objectAt(value, path, env);
  if (spacing === undefined) return;
  checkKeys(spacing, SPACING_KEYS, path, env);
  if (spacing.scale !== undefined) checkScale(spacing.scale, [...path, 'scale'], env);
  if (spacing.screenMargin !== undefined) {
    checkMargin(spacing.screenMargin, [...path, 'screenMargin'], env);
  }
}

function checkRoles(value: unknown, path: Path, env: Env): void {
  if (Array.isArray(value)) {
    if (value.length === 0) env.add(path, specMsg('spec.notEmpty'));
    value.forEach((name, i) => checkTokenName(name, [...path, i], env, true));
  } else if (isObject(value) && '$tokens' in value) {
    checkGroup(value, path, env, true);
  } else {
    shape(env.add, path, '{ "$tokens": "<group>" } or a list of token names');
  }
}

function checkTypography(value: unknown, env: Env): void {
  const path: Path = ['design', 'typography'];
  const typography = objectAt(value, path, env);
  if (typography === undefined) return;
  checkKeys(typography, new Set(['roles']), path, env);
  if (typography.roles !== undefined)
    checkRoles(typography.roles, [...path, 'roles'], env);
}

function checkWhereKey(
  type: string,
  key: string,
  value: unknown,
  path: Path,
  env: Env,
): void {
  const options = env.types.get(type)?.get(key);
  if (options === undefined) {
    env.add(path, specMsg('spec.designFieldNotEnum', { type, key }));
    return;
  }
  const list = Array.isArray(value) ? value : [value];
  if (Array.isArray(value) && value.length === 0) env.add(path, specMsg('spec.notEmpty'));
  list.forEach((option, i) => {
    const at = Array.isArray(value) ? [...path, i] : path;
    if (typeof option !== 'string') shape(env.add, at, 'an option or a list of options');
    else if (!options.includes(option)) {
      env.add(at, specMsg('spec.designOptionMissing', { key, option }));
    }
  });
}

function checkAction(action: unknown, path: Path, env: Env): void {
  if (!isObject(action)) return env.add(path, specMsg('spec.mustBeObject'));
  checkKeys(action, ACTION_KEYS, path, env);
  const type = action.type;
  if (typeof type !== 'string') {
    env.add(
      [...path, 'type'],
      specMsg(type === undefined ? 'spec.required' : 'spec.mustBeText'),
    );
    return;
  }
  const known = env.types.has(type);
  if (!known) env.add([...path, 'type'], specMsg('spec.designTypeMissing', { type }));
  if (action.where === undefined) return;
  const where = objectAt(action.where, [...path, 'where'], env);
  if (where === undefined || !known) return;
  for (const [key, value] of Object.entries(where)) {
    checkWhereKey(type, key, value, [...path, 'where', key], env);
  }
}

function checkActions(value: unknown, env: Env): void {
  const path: Path = ['design', 'actions'];
  const actions = objectAt(value, path, env);
  if (actions === undefined) return;
  checkKeys(actions, new Set(['primary']), path, env);
  const primary = actions.primary;
  if (primary === undefined) return;
  if (!Array.isArray(primary))
    return shape(env.add, [...path, 'primary'], 'a list of types');
  if (primary.length === 0) env.add([...path, 'primary'], specMsg('spec.notEmpty'));
  primary.forEach((action, i) => checkAction(action, [...path, 'primary', i], env));
}

// ---- rules -------------------------------------------------------------------------------------------

function checkTopic(value: unknown, path: Path, env: Env): void {
  if (value === undefined) env.add(path, specMsg('spec.required'));
  else if (typeof value !== 'string') env.add(path, specMsg('spec.mustBeText'));
  else if (!(DESIGN_TOPIC_IDS as readonly string[]).includes(value)) {
    env.add(path, specMsg('spec.designTopicUnknown', { topic: value }));
  }
}

function checkOwnId(id: unknown, path: Path, seen: Set<string>, env: Env): void {
  if (typeof id !== 'string') {
    env.add(path, specMsg(id === undefined ? 'spec.required' : 'spec.mustBeText'));
  } else if (!OWN_ID.test(id)) {
    env.add(path, specMsg('spec.designRuleIdInvalid'));
  } else if (seen.has(id)) {
    env.add(path, specMsg('spec.idRepeated', { id }));
  } else {
    seen.add(id);
  }
}

function checkOwnRule(rule: Obj, path: Path, seen: Set<string>, env: Env): void {
  checkKeys(rule, OWN_KEYS, path, env);
  checkOwnId(rule.id, [...path, 'id'], seen, env);
  checkTopic(rule.topic, [...path, 'topic'], env);
  checkText(rule.text, [...path, 'text'], env);
  if (
    rule.severity !== undefined &&
    rule.severity !== 'must' &&
    rule.severity !== 'should'
  ) {
    env.add([...path, 'severity'], specMsg('spec.designSeverity'));
  }
  if (rule.why !== undefined && typeof rule.why !== 'string') {
    env.add([...path, 'why'], specMsg('spec.mustBeText'));
  }
}

function checkParams(params: unknown, path: Path, env: Env): void {
  const entries = objectAt(params, path, env);
  if (entries === undefined) return;
  for (const [name, value] of Object.entries(entries)) {
    const ok = typeof value === 'number' && Number.isFinite(value) && value >= 0;
    if (!ok) env.add([...path, name], specMsg('spec.designMustBeNonNegative'));
  }
}

/** `off` is only `true` and `check` is only `false`. */
function checkSwitches(change: Obj, path: Path, env: Env): void {
  if (change.off !== undefined && change.off !== true) {
    env.add([...path, 'off'], specMsg('spec.mustBeTrue'));
  }
  if (change.check !== undefined && change.check !== false) {
    env.add([...path, 'check'], specMsg('spec.designMustBeFalse'));
  }
}

/** A change does something (`off`, `params` or `check`), and `off` excludes the other two. */
function checkChangeBody(change: Obj, path: Path, env: Env): void {
  const { off, params, check } = change;
  checkSwitches(change, path, env);
  if (params !== undefined) checkParams(params, [...path, 'params'], env);
  const others = params !== undefined || check !== undefined;
  if (off === undefined && !others) env.add(path, specMsg('spec.designChangeNeeds'));
  else if (off !== undefined && others) env.add(path, specMsg('spec.designOffExcludes'));
}

function checkChange(change: Obj, path: Path, changed: Set<string>, env: Env): void {
  checkKeys(change, CHANGE_KEYS, path, env);
  const id = change.overrides;
  if (typeof id !== 'string' || id === '') {
    const code =
      id === undefined
        ? 'spec.required'
        : id === ''
          ? 'spec.notEmpty'
          : 'spec.mustBeText';
    env.add([...path, 'overrides'], specMsg(code));
  } else if (changed.has(id)) {
    env.add([...path, 'overrides'], specMsg('spec.designRuleChanged', { id }));
  } else {
    changed.add(id);
  }
  checkText(change.reason, [...path, 'reason'], env);
  checkChangeBody(change, path, env);
}

function checkRules(value: unknown, env: Env): void {
  const path: Path = ['design', 'rules'];
  if (!Array.isArray(value)) return shape(env.add, path, 'a list of rules');
  if (value.length === 0) env.add(path, specMsg('spec.notEmpty'));
  const ownIds = new Set<string>();
  const changed = new Set<string>();
  value.forEach((entry, i) => {
    const at = [...path, i];
    if (!isObject(entry)) return env.add(at, specMsg('spec.mustBeObject'));
    if ('overrides' in entry) checkChange(entry, at, changed, env);
    else checkOwnRule(entry, at, ownIds, env);
  });
}

// ---- Entry points -------------------------------------------------------------------------------------

/**
 * `design` at the root (`formatVersion` 29 only): the shapes, then the cross checks against the tokens, the
 * class sets, the types, their enum fields and the topics. A file below 29 gets `only allowed with
 * formatVersion 29` at `design`.
 */
export function checkDesign(spec: DesignHost, ctx: z.RefinementCtx): void {
  if (spec.design === undefined) return;
  const add: Add = (path, message) => addSpecIssue(ctx, path, message);
  if (spec.formatVersion < DESIGN_VERSION) return add(['design'], onlyCurrent());
  const env: Env = {
    add,
    tokens: spec.tokens,
    kinds: tokenKinds(spec.tokens),
    sets: classSets(spec.containerClasses),
    types: typeFields(spec.layers),
  };
  const design = objectAt(spec.design, ['design'], env);
  if (design === undefined) return;
  checkKeys(design, DESIGN_KEYS, ['design'], env);
  if (design.spacing !== undefined) checkSpacing(design.spacing, env);
  if (design.typography !== undefined) checkTypography(design.typography, env);
  if (design.actions !== undefined) checkActions(design.actions, env);
  if (design.rules !== undefined) checkRules(design.rules, env);
}

/**
 * `topics` of the library documents (`formatVersion` 29 only): a list of distinct topic ids of the twelve.
 * Below 29, each `topics` is `only allowed with formatVersion 29` at its own path.
 */
export function checkDocumentTopics(
  spec: {
    readonly formatVersion: number;
    readonly documents?:
      readonly { readonly topics?: readonly string[] | undefined }[] | undefined;
  },
  ctx: z.RefinementCtx,
): void {
  const add: Add = (path, message) => addSpecIssue(ctx, path, message);
  (spec.documents ?? []).forEach((document, di) => {
    const topics = document.topics;
    if (topics === undefined) return;
    const path: Path = ['documents', di, 'topics'];
    if (spec.formatVersion < DESIGN_VERSION) return add(path, onlyCurrent());
    const seen = new Set<string>();
    topics.forEach((topic, ti) => {
      if (!(DESIGN_TOPIC_IDS as readonly string[]).includes(topic)) {
        add([...path, ti], specMsg('spec.designTopicUnknown', { topic }));
      } else if (seen.has(topic)) {
        add([...path, ti], specMsg('spec.designTopicRepeated', { topic }));
      }
      seen.add(topic);
    });
  });
}

/** A change entry of `design.rules`, read for the warnings (the file is already valid). */
export interface DesignChangeEntry {
  readonly index: number;
  readonly overrides: string;
  readonly params: readonly string[];
}

/** The changes of a valid `design`, in file order. */
export function designChangeEntries(design: SpecDesign | undefined): DesignChangeEntry[] {
  const out: DesignChangeEntry[] = [];
  (design?.rules ?? []).forEach((entry, index) => {
    if (!('overrides' in entry)) return;
    out.push({
      index,
      overrides: entry.overrides,
      params: Object.keys(entry.params ?? {}),
    });
  });
  return out;
}

/** Does the rule's catalog entry have this parameter? (Retired rules still answer.) */
export function ruleHasParam(id: string, name: string): boolean {
  const rule = designRule(id);
  return rule !== undefined && Object.hasOwn(rule.params, name);
}
