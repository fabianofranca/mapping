import type { ComponentFile } from './components/componentFormat';
import { componentSlots, slotForPlacement } from './components/slots';
import type { TreeNode } from './intentTree';
import { templateMessage, type ModelMessageTemplateCode } from './messages';
import { readPatternFile, type PatternIssue, type PatternRead } from './patternFile';
import { checkExampleValues, type Spec, type SpecAnnotationType } from './spec';
import { specTypeSlots } from './specSlots';

// Level 1 of `validateLibrary` for `patterns` (`formatVersion` 32, stage #3591, SP1): each entry's `file`
// and `doc` is a cited package file. It must be in the package; one that came without its text is "not
// read"; an empty document is a warning. The cited files are marked as referenced, so they are not
// "file not referenced by the specialization". This does not open the pattern file: its content is
// read where the pattern is used. No browser APIs.

/** A file of the package, as these checks read it (the text is absent for a binary or unread file). */
export interface PatternPackageFile {
  readonly text?: string | undefined;
}

/** What is wrong with a cited file: not in the package, not read as text, or an empty document. */
export type PatternFileProblem =
  | { kind: 'missing'; path: string; target: string }
  | { kind: 'notRead'; file: string }
  | { kind: 'emptyDoc'; path: string }
  /** A problem of the shape of a pattern file, at a path inside it. */
  | { kind: 'content'; file: string; issue: PatternIssue };

export interface PatternFileReport {
  readonly problems: PatternFileProblem[];
  /** Package paths the entries cite (resolved), found or not. */
  readonly referenced: string[];
  /** What level 1 read from each pattern file the package has, by package path. */
  readonly reads: Map<string, PatternRead>;
}

/**
 * The files the `patterns` of the specialization cite. `resolve` turns a path of the specialization into
 * a package path; `files` maps a package path to its file.
 */
export function checkPatternFiles(
  spec: Pick<Spec, 'patterns'>,
  resolve: (ref: string) => string,
  files: ReadonlyMap<string, PatternPackageFile>,
): PatternFileReport {
  const problems: PatternFileProblem[] = [];
  const referenced: string[] = [];
  const reads = new Map<string, PatternRead>();
  (spec.patterns ?? []).forEach((pattern, i) => {
    const cited: [string, string, boolean][] = [
      [pattern.file, `patterns[${i}].file`, false],
    ];
    if (pattern.doc !== undefined) cited.push([pattern.doc, `patterns[${i}].doc`, true]);
    for (const [ref, path, isDoc] of cited) {
      const target = resolve(ref);
      referenced.push(target);
      const file = files.get(target);
      if (file === undefined) problems.push({ kind: 'missing', path, target });
      else if (file.text === undefined) problems.push({ kind: 'notRead', file: target });
      else if (isDoc && file.text.trim() === '')
        problems.push({ kind: 'emptyDoc', path });
      else if (!isDoc && !reads.has(target)) {
        const read = readPatternFile(file.text);
        reads.set(target, read);
        for (const found of read.problems)
          problems.push({ kind: 'content', file: target, issue: found });
      }
    }
  });
  return { problems, referenced, reads };
}

// ---------------------------------------------------------------------------------------
// Level 2: the nodes of a pattern file against the types of the specialization
// ---------------------------------------------------------------------------------------

/** What level 2 needs of the package: the specialization, its types and their valid components. */
export interface PatternNodeEnv {
  readonly spec: Spec;
  readonly types: ReadonlyMap<string, SpecAnnotationType>;
  /** The valid parsed component of a type, if it has one. */
  readonly componentOf: (typeId: string) => ComponentFile | undefined;
}

/** A problem of a node of a pattern file (`path` inside the file). */
export interface PatternNodeIssue extends PatternIssue {
  readonly severity: 'error' | 'warning';
}

type Params = Readonly<Record<string, string | number>>;

function found(
  severity: PatternNodeIssue['severity'],
  path: string,
  code: ModelMessageTemplateCode,
  params: Params,
): PatternNodeIssue {
  return { severity, path, message: templateMessage(code, params).text, code, params };
}

const error = (path: string, code: ModelMessageTemplateCode, params: Params = {}) =>
  found('error', path, code, params);

/** The path of a value problem: `values.key` and, for a table's cell, `values.key[0].column`. */
function valuesPath(node: string, segments: readonly (string | number)[]): string {
  return segments.reduce<string>(
    (path, part) => (typeof part === 'number' ? `${path}[${part}]` : `${path}.${part}`),
    `${node}.values`,
  );
}

/** The type id of a node: `screen` or `<ownId>/screen`; `null` (with the issue) for another specialization. */
function localTypeId(node: TreeNode, env: PatternNodeEnv): string | PatternNodeIssue {
  const written = node.type ?? '';
  const at = `${node.path}.type`;
  const slash = written.indexOf('/');
  if (slash < 0) return written;
  if (written.slice(0, slash) !== env.spec.id)
    return error(at, 'library.patternOtherSpec');
  return written.slice(slash + 1);
}

/** The type of a node, when it exists and has a component (else the issue). */
function nodeType(
  node: TreeNode,
  env: PatternNodeEnv,
): SpecAnnotationType | PatternNodeIssue {
  const id = localTypeId(node, env);
  if (typeof id !== 'string') return id;
  const type = env.types.get(id);
  const at = `${node.path}.type`;
  if (type === undefined)
    return error(at, 'spec.typeNotFound', { typeId: node.type ?? id });
  if (type.component === undefined)
    return error(at, 'library.componentNodeNoComponent', { typeId: id });
  return type;
}

/** The `values` of a node against the type's fields; an empty text is no value, as creation reads it. */
function valuesIssues(node: TreeNode, type: SpecAnnotationType): PatternNodeIssue[] {
  if (node.values === undefined) return [];
  const given = Object.fromEntries(
    Object.entries(node.values).filter(([, v]) => v !== ''),
  );
  const out: PatternNodeIssue[] = [];
  checkExampleValues(type.fields, given, [], (segments, message) => {
    const at = valuesPath(node.path, segments);
    if (typeof message === 'string') out.push({ severity: 'error', path: at, message });
    else out.push(error(at, message.code, message.params));
  });
  return out;
}

/** What is known of a node while its children are checked: its type and, when it has one, its slots. */
interface Placed {
  readonly typeId: string;
  readonly type: SpecAnnotationType;
}

type SpecSlots = ReturnType<typeof specTypeSlots>;

/** The warning of a slot that already holds its `max` children, once per slot. */
function fullIssue(
  child: TreeNode,
  parent: Placed,
  slot: SpecSlots[number] | undefined,
  id: string,
  taken: number,
  warned: Set<string>,
): PatternNodeIssue[] {
  if (slot?.max === undefined || taken < slot.max || warned.has(id)) return [];
  warned.add(id);
  return [
    found('warning', child.path, 'library.patternSlotFull', {
      slot: id === '' ? (slot.name ?? '') : id,
      typeId: parent.typeId,
      max: slot.max,
    }),
  ];
}

/** The warnings of one child placed in a slot of its parent (`counts` is what the slots hold so far). */
function placementIssues(
  child: TreeNode,
  childId: string,
  parent: Placed,
  slots: SpecSlots,
  counts: Map<string, number>,
  warned: Set<string>,
): PatternNodeIssue[] {
  const request = { slot: child.slot, typeId: childId, counts };
  const placed = slotForPlacement(slots, request);
  if (!placed.ok) return [];
  const slot = slots.find((s) => s.id === placed.id);
  const taken = counts.get(placed.id) ?? 0;
  counts.set(placed.id, taken + 1);
  const accepted = slot?.accepts === undefined || slot.accepts.has(childId);
  if (placed.basis === 'first' || (placed.basis === 'requested' && !accepted))
    return [
      found('warning', child.path, 'library.patternSlotNotAccepted', {
        typeId: parent.typeId,
        child: childId,
      }),
    ];
  return fullIssue(child, parent, slot, placed.id, taken, warned);
}

/** The slot and children problems of the children of one node, in order. */
function childrenIssues(
  parentNode: TreeNode,
  parent: Placed,
  children: readonly { node: TreeNode; typeId: string | undefined }[],
  env: PatternNodeEnv,
): PatternNodeIssue[] {
  const component = env.componentOf(parent.typeId);
  if (component === undefined || children.length === 0) return [];
  if (componentSlots(component).length === 0)
    return [
      error(`${parentNode.path}.children`, 'library.patternNoSlotForChildren', {
        typeId: parent.typeId,
      }),
    ];
  const slots = specTypeSlots(env.spec, parent.typeId, component);
  const counts = new Map<string, number>();
  const warned = new Set<string>();
  const out: PatternNodeIssue[] = [];
  for (const { node, typeId } of children) {
    const requested = node.slot;
    if (
      requested !== undefined &&
      !slots.some((s) => s.id !== '' && s.id === requested)
    ) {
      out.push(
        error(`${node.path}.slot`, 'library.patternNoSlot', {
          typeId: parent.typeId,
          slot: requested,
        }),
      );
    } else if (typeId !== undefined) {
      out.push(...placementIssues(node, typeId, parent, slots, counts, warned));
    }
  }
  return out;
}

/**
 * The level 2 problems of the trees of a pattern file (`read.trees`, even when the file has shape problems):
 * the type of each node, its `values`, its `slot` and the slots its parent has for it. A node whose type is
 * wrong is not checked further, nor are the slots of its children.
 */
export function checkPatternNodes(
  read: PatternRead,
  env: PatternNodeEnv,
): PatternNodeIssue[] {
  const out: PatternNodeIssue[] = [];
  for (const tree of read.trees) {
    const types = tree.nodes.map((node) =>
      node.type === null ? undefined : nodeType(node, env),
    );
    tree.nodes.forEach((node, i) => {
      const type = types[i];
      if (type !== undefined && !('severity' in type))
        out.push(...valuesIssues(node, type));
      else if (type !== undefined) out.push(type);
      if (node.parent === null && node.slot !== undefined)
        out.push(error(`${node.path}.slot`, 'library.patternRootSlot'));
    });
    tree.nodes.forEach((node, i) => {
      const own = types[i];
      if (own === undefined || 'severity' in own) return;
      const children = tree.nodes.flatMap((child, c) =>
        child.parent === i ? [{ node: child, typeId: childTypeId(types[c]) }] : [],
      );
      out.push(...childrenIssues(node, { typeId: own.id, type: own }, children, env));
    });
  }
  return out;
}

const childTypeId = (
  type: SpecAnnotationType | PatternNodeIssue | undefined,
): string | undefined => (type === undefined || 'severity' in type ? undefined : type.id);
