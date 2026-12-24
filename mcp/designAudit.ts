import {
  PLAN_DESIGN_CHECKS,
  changedContainers,
  containerNews,
  inPlanOrder,
  type ContainerNews,
  DESIGN_CHECKS,
  auditContainer,
  declaredDrawingAxes,
  designRule,
  draftDesign,
  effectiveContainerClasses,
  effectiveDensity,
  libraryOf,
  projectIndex,
  ruleState,
  mirrorSource,
  setContainerDrawingMode,
  unitsOf,
  type DesignAudit,
  type DesignValueKey,
  type DrawingModeMap,
  type ComponentDrawings,
  type ModeDrawings,
  type Project,
} from '../src/model';
import { STOCK_PREFIX } from '../src/model/design/audit/stock';
import { MUST_SHOULD_SENTENCE } from '../src/model/design/guideText';
import { checkpoint } from './cancel';
import {
  drawingModeToPin,
  effectiveModeMap,
  type DrawingModeInput,
} from './drawingModeInput';
import { containerDrawings, projectDrawings } from './drawings';
import { ToolError } from './errors';
import type { Refs } from './items';
import {
  countsView,
  designView,
  findingView,
  skipView,
  type DesignContext,
  type MarkingNames,
  type NewFinding,
} from './designAuditViews';
import type { BatchAudits } from './drawingProof';
import { drawingKeyOfLoaded, type LoadedProject } from './projects';
import {
  hasPreview,
  openContainerSide,
  previewFields,
  type Previewed,
  type PreviewArgs,
} from './renderPreview';
import type { Roots } from './paths';

// `audit_container` (stage #3587, DA5, decisions 18, 19 and 24): the design audit of one container, as it is on
// disk or as it would be after a batch, an open proposal or a batch over a proposal. Read-only. The checks live in
// `src/model/design/audit/`; this file builds what they read (the drawings of the effective mode and of the others
// the contrast check judges), runs them and shapes the answer in `designAuditViews.ts`.

type Json = Record<string, unknown>;

export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;

export interface AuditContainerArgs extends PreviewArgs {
  readonly drawingMode?: DrawingModeInput | undefined;
  readonly checks?: readonly string[] | undefined;
  readonly limit?: number | undefined;
}

/** What `audit_container` reads on disk: the container the reference names, with the refs of its project. */
export interface OnDiskContainer {
  readonly refs: Refs;
  readonly id: string;
}

const invalid = (message: string, details: Record<string, unknown> = {}) =>
  new ToolError('invalid-arguments', message, details);

const CHECK_CODES: readonly string[] = DESIGN_CHECKS.map((c) => c.code);

/** The arguments that need no project: a list of known check codes and a `limit` from 1 to 200. */
function checkedArguments(args: AuditContainerArgs): { limit: number } {
  const unknown = (args.checks ?? []).filter((code) => !CHECK_CODES.includes(code));
  if (unknown.length > 0) {
    throw invalid(`unknown check: ${unknown.join(', ')}`, {
      unknown,
      checks: [...CHECK_CODES],
    });
  }
  const limit = args.limit ?? DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw invalid(`\`limit\` is a whole number from 1 to ${MAX_LIMIT}`);
  }
  return { limit };
}

/** The other modes of decision 19: each other entry of each declared axis, the rest left as in `effective`. */
function otherModes(
  project: Project,
  effective: Readonly<Record<string, string>>,
): DrawingModeMap[] {
  const out: DrawingModeMap[] = [];
  for (const [axis, entries] of declaredDrawingAxes(project)) {
    for (const entry of entries) {
      if (entry !== effective[axis]) out.push({ ...effective, [axis]: entry });
    }
  }
  return out;
}

/** The loaded project read in `mode` for this container (its pin overrides the project's), or as it is without one. */
function loadedIn(
  loaded: LoadedProject,
  containerId: string,
  mode: DrawingModeMap,
): LoadedProject {
  if (Object.keys(mode).length === 0) return loaded;
  return {
    ...loaded,
    // A mirror follows its original: the mode is read by setting it there.
    project: setContainerDrawingMode(
      loaded.project,
      mirrorSource(loaded.project, containerId)?.id ?? containerId,
      mode,
    ),
  };
}

/** The result of an audit, memoized by project state (decision 24): the plan and a later read do not repeat it. */
const MEMO_ENTRIES = 16;
interface MemoEntry {
  readonly audit: DesignAudit;
  readonly modes: readonly DrawingModeMap[];
}
const memo = new Map<string, MemoEntry>();

interface Run {
  readonly audit: DesignAudit;
  /** The modes the audit read, each a map over every declared axis. */
  readonly modes: readonly Readonly<Record<string, string>>[];
  /** The mode that applies to the container (the one the finding `{}` stands for). */
  readonly effective: Readonly<Record<string, string>>;
}

/** The mode the audit reads: the effective one of the container, with the argument's pinned axes on top. */
function modeOf(
  project: Project,
  containerId: string,
  args: AuditContainerArgs,
): { effective: Readonly<Record<string, string>>; pinned: boolean } {
  const base = effectiveModeMap(project, containerId);
  if (args.drawingMode === undefined) return { effective: base, pinned: false };
  return {
    effective: { ...base, ...drawingModeToPin(project, args.drawingMode) },
    pinned: true,
  };
}

/** The key of one audit in the memo; `undefined` when the project state has none (a preview). */
function memoKeyOf(
  stateKey: string | undefined,
  containerId: string,
  mode: { effective: Readonly<Record<string, string>>; pinned: boolean },
  args: AuditContainerArgs,
): string | undefined {
  if (stateKey === undefined) return undefined;
  return [
    stateKey,
    containerId,
    JSON.stringify(mode.effective),
    mode.pinned ? 'pinned' : '',
    args.checks === undefined ? '*' : [...args.checks].sort().join(','),
  ].join('|');
}

/** The checks that read the other drawing modes, each with the rule it enforces (decision 19 of #3587, 15 of #3637). */
const MODE_CHECKS: readonly { readonly check: string; readonly rule: string }[] = [
  { check: 'contrast-low', rule: 'color.text-contrast' },
  { check: 'contrast-parts-low', rule: 'color.non-text-contrast' },
];

/** Does the container's library keep the rule on? A rule turned off or not audited never reads another mode. */
function ruleActive(project: Project, containerId: string, id: string): boolean {
  const rule = designRule(id);
  return (
    rule === undefined ||
    ruleState(libraryOf(project, containerId), rule).state === 'active'
  );
}

/** Is a mode-reading check asked (all checks, or it by code) with its rule on? */
function wantsModes(
  project: Project,
  containerId: string,
  args: AuditContainerArgs,
): boolean {
  return MODE_CHECKS.some(
    (m) =>
      (args.checks === undefined || args.checks.includes(m.check)) &&
      ruleActive(project, containerId, m.rule),
  );
}

/** The drawings of the other modes the contrast checks read (none with a pinned mode or without such a check). */
async function otherDrawings(
  loaded: LoadedProject,
  containerId: string,
  mode: { effective: Readonly<Record<string, string>>; pinned: boolean },
  args: AuditContainerArgs,
  signal: AbortSignal | undefined,
): Promise<ModeDrawings[]> {
  if (mode.pinned || !wantsModes(loaded.project, containerId, args)) return [];
  const out: ModeDrawings[] = [];
  for (const other of otherModes(loaded.project, mode.effective)) {
    await checkpoint(signal);
    out.push({
      mode: other,
      drawings: containerDrawings(loadedIn(loaded, containerId, other), containerId),
    });
  }
  return out;
}

/** Draws a stock project (`stockProject`) as the loaded project it belongs to would: its catalog, fonts and modes. */
function stockDrawerOf(
  loaded: LoadedProject,
  containerId: string,
): (stock: Project, mode?: DrawingModeMap) => ComponentDrawings {
  return (stock, mode) => {
    const drawn = { ...loaded, project: stock };
    if (mode === undefined) return projectDrawings(drawn);
    // The copy lives in its own container (`stock:<id>`): the other mode is set on that one.
    return projectDrawings(loadedIn(drawn, `${STOCK_PREFIX}${containerId}`, mode));
  };
}

function remember(key: string | undefined, entry: MemoEntry): void {
  if (key === undefined) return;
  memo.delete(key);
  memo.set(key, entry);
  if (memo.size > MEMO_ENTRIES) memo.delete(memo.keys().next().value!);
}

async function runAudit(
  loaded: LoadedProject,
  containerId: string,
  args: AuditContainerArgs,
  stateKey: string | undefined,
  signal: AbortSignal | undefined,
): Promise<Run> {
  const mode = modeOf(loaded.project, containerId, args);
  const key = memoKeyOf(stateKey, containerId, mode, args);
  const hit = key === undefined ? undefined : memo.get(key);
  if (hit !== undefined) {
    return {
      audit: hit.audit,
      modes: [mode.effective, ...hit.modes],
      effective: mode.effective,
    };
  }
  // Without a pinned mode the project already draws in the container's effective mode: reuse its memoized drawings.
  const main = mode.pinned ? loadedIn(loaded, containerId, mode.effective) : loaded;
  const modes = await otherDrawings(loaded, containerId, mode, args, signal);
  await checkpoint(signal);
  const audit = auditContainer(main.project, containerId, {
    drawings: projectDrawings(main),
    catalog: loaded.catalog,
    drawStock: stockDrawerOf(main, containerId),
    ...(modes.length === 0 ? {} : { modes }),
    ...(args.checks === undefined ? {} : { checks: args.checks }),
  });
  const others = modes.map((m) => m.mode);
  remember(key, { audit, modes: others });
  return { audit, modes: [mode.effective, ...others], effective: mode.effective };
}

/** The four values of the library and where each came from (`source`); every one `default` without a library. */
function libraryView(refs: Refs, spec: string | null): Json {
  const keys: readonly DesignValueKey[] = [
    'spacing.scale',
    'spacing.screenMargin',
    'typography.roles',
    'actions.primary',
  ];
  const applied = refs.project.specializations.find((s) => s.id === spec);
  if (spec === null || applied?.spec == null) {
    return { spec, basis: Object.fromEntries(keys.map((k) => [k, 'default'])) };
  }
  const { sources } = draftDesign(applied.spec, refs.loaded.catalog.get(spec)?.byType);
  return { spec, basis: Object.fromEntries(keys.map((k) => [k, sources[k]])) };
}

/** The markings a preview creates and the alias the batch gave them. */
function namesOf(preview: Previewed): MarkingNames {
  const known = projectIndex(preview.before).markings;
  const created = new Set<string>();
  for (const id of projectIndex(preview.refs.project).markings.keys()) {
    if (!known.has(id)) created.add(id);
  }
  const alias = new Map<string, string>();
  for (const [name, target] of preview.aliases) {
    if (target.kind === 'm' && 'id' in target) alias.set(target.id, name);
  }
  return { created, alias };
}

/** The key of a project state on disk (`undefined` for a state that is not keyed, such as a preview). */
function stateKeyOf(loaded: LoadedProject): string | undefined {
  const key = drawingKeyOfLoaded(loaded);
  return key === undefined ? undefined : `${loaded.location.dir}|${key}`;
}

const oneDecimal = (n: number): number => Number(n.toFixed(1));

/** The answer of `audit_container` for a container of `refs`, from the audit `run`. */
function answer(
  refs: Refs,
  containerId: string,
  run: Run,
  limit: number,
  names: MarkingNames | undefined,
): Json {
  const container = projectIndex(refs.project).containers.get(containerId)!;
  const density = effectiveDensity(refs.project, containerId);
  const { findings, skipped, library } = run.audit;
  const shown = findings.slice(0, limit);
  return {
    ref: refs.ref('i', containerId),
    name: refs.imageLabel(containerId),
    size: {
      width: oneDecimal(unitsOf(container.width, density)),
      height: oneDecimal(unitsOf(container.height, density)),
    },
    density,
    classes: effectiveContainerClasses(refs.project, containerId),
    library: libraryView(refs, library.spec),
    drawingModes: run.modes,
    counts: countsView(findings),
    findings: shown.map((f) => findingView(refs, names, run.effective, f)),
    more: findings.length - shown.length,
    skipped: skipped.map(skipView),
    hint: MUST_SHOULD_SENTENCE,
  };
}

/**
 * `audit_container`. `onDisk` finds the container of a reference in the project on disk (the same refusals as
 * `render_container`); with a `proposal`, `operations` or `operationsFile` the container is the one of the previewed
 * project, cited by reference or `$alias`, and the answer carries `alias`, `provisional` and `preview` as the render does.
 */
export async function auditContainerTool(
  roots: Roots,
  now: () => number,
  args: AuditContainerArgs,
  onDisk: (ref: string, project: string | undefined) => Promise<OnDiskContainer>,
  signal?: AbortSignal,
): Promise<Json> {
  const { limit } = checkedArguments(args);
  if (!hasPreview(args)) {
    const { refs, id } = await onDisk(args.ref, args.project);
    const run = await runAudit(refs.loaded, id, args, stateKeyOf(refs.loaded), signal);
    return answer(refs, id, run, limit, undefined);
  }
  const { preview, target, container } = await openContainerSide(
    roots,
    now,
    args,
    signal,
  );
  const run = await runAudit(preview.refs.loaded, container.id, args, undefined, signal);
  return {
    ...answer(preview.refs, container.id, run, limit, namesOf(preview)),
    ...previewFields(preview, target, 'i'),
    ...(preview.warning === undefined ? {} : { warning: preview.warning }),
  };
}

// The design audit of a batch (stage #3587, DA6, decisions 20, 21 and 24): `plan_changes`, `propose_changes` and
// `revise_proposal` show the new findings of the containers the batch changed under the top-level key `design`. The
// audit reads the drawings the batch already built (`BatchAudits`), in the effective mode only, and runs the nine checks of
// the stage: the accessibility ones stay in their own places (decision 17). It never blocks anything.

/**
 * The audits of one project state, by container (decision 24): the before-audit of a container runs once per batch. Keyed
 * by the drawings the audit read, which a project's drawings cache gives per project, catalog and fonts, so an audit is
 * never reused for other drawings.
 */
const planMemo = new WeakMap<ComponentDrawings, Map<string, DesignAudit>>();

/** The audit of `containerId` in `project`, over the drawings the batch built for it; memoized per drawings object. */
function planAudit(
  project: Project,
  containerId: string,
  drawings: ComponentDrawings,
  loaded: LoadedProject,
  modes: readonly ModeDrawings[] = [],
): DesignAudit {
  let byContainer = planMemo.get(drawings);
  if (byContainer === undefined) {
    byContainer = new Map();
    planMemo.set(drawings, byContainer);
  }
  const hit = byContainer.get(containerId);
  if (hit !== undefined) return hit;
  const audit = auditContainer(project, containerId, {
    drawings,
    catalog: loaded.catalog,
    checks: PLAN_DESIGN_CHECKS,
    drawStock: stockDrawerOf({ ...loaded, project }, containerId),
    ...(modes.length === 0 ? {} : { modes }),
  });
  byContainer.set(containerId, audit);
  return audit;
}

const NO_ARGS: AuditContainerArgs = { ref: '' };

/** The new findings of one container: those of the audit after the batch whose key the audit before did not have. */
async function newsOf(
  refs: Refs,
  before: Project,
  audits: BatchAudits,
  containerId: string,
  signal: AbortSignal | undefined,
): Promise<ContainerNews> {
  // The contrast checks read the other drawing modes too, as `audit_container` does (CL1, P4): the two agree.
  const modesIn = async (project: Project): Promise<ModeDrawings[]> => {
    // A container the batch created is not in the project before it: nothing to read there.
    if (!projectIndex(project).containers.has(containerId)) return [];
    const loaded = { ...refs.loaded, project };
    return await otherDrawings(
      loaded,
      containerId,
      modeOf(project, containerId, NO_ARGS),
      NO_ARGS,
      signal,
    );
  };
  const after = planAudit(
    refs.project,
    containerId,
    audits.drawingsAfter,
    refs.loaded,
    await modesIn(refs.project),
  );
  const beforeModes = after.findings.length === 0 ? [] : await modesIn(before);
  return containerNews(before, containerId, after, () =>
    planAudit(before, containerId, audits.drawingsBefore, refs.loaded, beforeModes),
  );
}

/**
 * The plan's `design` key (decision 20), or `undefined` when the batch introduced no finding: each container the batch
 * changed is audited after it, and only for a container with a finding the project before the batch is audited too. A
 * finding whose key the container already had counts in `existing` and is not listed. A batch that touches no
 * component instance audits nothing. `checkpoint(signal)` runs between containers (decision 24).
 */
export async function batchDesign(
  refs: Refs,
  before: Project,
  audits: BatchAudits,
  signal?: AbortSignal,
  context: DesignContext = {},
): Promise<Json | undefined> {
  const fresh: NewFinding[] = [];
  const containers: string[] = [];
  let existing = 0;
  let skipped = 0;
  for (const containerId of changedContainers(before, refs.project, audits.changed)) {
    await checkpoint(signal);
    const news = await newsOf(refs, before, audits, containerId, signal);
    existing += news.existing;
    skipped += news.skipped;
    if (news.fresh.length === 0) continue;
    containers.push(refs.ref('i', containerId));
    const effective = effectiveModeMap(refs.project, containerId);
    for (const finding of news.fresh) fresh.push({ containerId, effective, finding });
  }
  if (fresh.length === 0) return undefined;
  return designView(refs, inPlanOrder(fresh), { existing, containers, skipped }, context);
}
