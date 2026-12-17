import type { ComponentDrawings } from '../../componentDrawings';
import type { ComponentCatalog } from '../../componentCatalog';
import type { DrawingModeMap as DrawingMode } from '../../types';
import type { ModelMessage } from '../../modelMessage';
import { templateMessage, type ModelMessageTemplateCode } from '../../messages';
import type { DesignSeverity } from '../rules';
import type { Project } from '../../types';

// The contract of the design audit (stage #3587, decisions 1, 2 and 6): what a finding and a skip are,
// what the audit takes and gives. Pure, no browser API. Every check and both MCP tools read these types.

/** Where the gaps of a set came from (decision 7): the library's slot layout, or the rectangles themselves. */
export type FindingOrigin = 'slot' | 'placed';

/** Which library value or change a finding rests on (decision 5). */
export interface FindingChange {
  readonly spec: string;
  readonly reason: string;
}

/** One measured problem of a screen, tied to one rule of the design guide. */
export interface DesignFinding {
  /** The code of the check (`DESIGN_CHECKS`). */
  readonly check: string;
  /** The rule id of #3585 the check enforces. */
  readonly rule: string;
  /** The rule's severity: a library cannot change it. */
  readonly severity: DesignSeverity;
  /** The marking ids the finding is about, in drawing order; empty for the whole container. */
  readonly markings: readonly string[];
  /** The annotation the finding is about, when it is about one. */
  readonly annotation?: string;
  /** What was measured; the keys are fixed by each check. */
  readonly measured: Readonly<Record<string, unknown>>;
  /** What the rule asks for; the keys are fixed by each check. */
  readonly expected: Readonly<Record<string, unknown>>;
  /** The `source` word of the library value the check read (`declared`, `tokens`, `components`, `types`, `default`). */
  readonly basis?: string;
  /** The library changed a parameter this finding reads (decision 5). */
  readonly changed?: FindingChange;
  /** The drawing modes the finding holds in, when it depends on the mode (the contrast check, decision 19). */
  readonly drawingModes?: readonly DrawingMode[];
  /** Spacing and alignment only: where the gaps of the set came from. */
  readonly origin?: FindingOrigin;
  /** One English sentence with the numbers: `messageText.text`. */
  readonly message: string;
  /** The same sentence as a model message (code, params, English text; decision 4 of #3637). */
  readonly messageText: ModelMessage;
  /** How to fix it, in one sentence: `hintText.text`. */
  readonly hint: string;
  /** The same hint as a model message. */
  readonly hintText: ModelMessage;
  /**
   * The part of the key that tells two findings of the same check on the same markings apart (the `side`, the
   * `edge`, the `axis` or the list of sizes, as each check says). Not shown to the agent.
   */
  readonly discriminator?: string;
}

export const SKIP_REASONS = [
  'unknown-input',
  'off',
  'not-audited',
  'backdrop-unknown',
  'no-instances',
] as const;
export type SkipReason = (typeof SKIP_REASONS)[number];

/** A check that did not run, or ran on less than everything, with the reason (decision 6). */
export interface DesignSkip {
  readonly check: string;
  readonly rule: string;
  readonly reason: SkipReason;
  /** `unknown-input`: the library values that are `unknown`. */
  readonly inputs?: readonly string[];
  /** `off` and `not-audited`: the library that asked for it. */
  readonly spec?: string;
  /** `off` and `not-audited`: the library's own reason. */
  readonly libraryReason?: string;
  /** `backdrop-unknown`: how many texts the check could not read. */
  readonly count?: number;
  /** The English text: `messageText.text`. */
  readonly message: string;
  /** The same text as a model message. */
  readonly messageText: ModelMessage;
}

/** The library the audit picked for a container (decision 5): `spec` is its id, `null` with none. */
export interface AuditLibrary {
  readonly spec: string | null;
  /** The library's own findings, once per type (decisions 5 and 30 of #4002); absent or empty without any. */
  readonly entries?: readonly LibraryEntry[];
}

/** What the default drawing of one type brings to every screen that uses it, reported once for the type. */
export interface LibraryEntry {
  readonly spec: string;
  /** The type id inside the specialization. */
  readonly type: string;
  readonly name: string;
  /** How many instances of the screen carry what is reported. */
  readonly instances: number;
  /** The findings of the default drawing (no marking), with their severity. */
  readonly findings: readonly DesignFinding[];
  /** The text sizes only the default drawing brings, which `typography.max-sizes` does not count. */
  readonly sizes: readonly number[];
  /** Says what `sizes` are, when there are some. */
  readonly sizesText?: ModelMessage;
}

export interface DesignAudit {
  readonly findings: readonly DesignFinding[];
  readonly skipped: readonly DesignSkip[];
  readonly library: AuditLibrary;
}

/** The drawings of the container read in one other drawing mode (the contrast check, decision 19). */
export interface ModeDrawings {
  readonly mode: DrawingMode;
  readonly drawings: ComponentDrawings;
}

/** What `auditContainer` takes besides the project and the container (decision 1). */
export interface DesignAuditContext {
  /** The component drawings of the project, as `accessibilityAudit` takes them; a marking without one is not audited. */
  readonly drawings: ComponentDrawings;
  /**
   * The component catalog the drawings came from: the slot layouts (`componentSlots`) decide whether the gaps of a
   * set came from the library (`origin: 'slot'`). Without it every set is `placed`.
   */
  readonly catalog?: ComponentCatalog;
  /** The other drawing modes of decision 19: each one's drawings. Without it, only the effective mode is read. */
  readonly modes?: readonly ModeDrawings[];
  /** Narrows the run to these check codes; absent runs every check. */
  readonly checks?: readonly string[];
  /**
   * Draws the stock project (`stockProject`: the container with each audited type once, with its default values) so the
   * audit can tell the library's own findings from the screen's. Without it nothing is set apart.
   */
  readonly drawStock?: (project: Project) => ComponentDrawings;
}

/** The key of decision 6: two findings with the same key are the same finding. */
export function findingKey(finding: DesignFinding): string {
  const ids = [...finding.markings].sort();
  return [finding.check, finding.rule, ids.join(','), finding.discriminator ?? ''].join(
    '|',
  );
}

type Params = Readonly<Record<string, string | number>>;

/** The message, hint and their model messages of a finding, from two catalog codes (decision 4 of #3637). */
export function findingTexts(
  message: readonly [ModelMessageTemplateCode, Params],
  hint: readonly [ModelMessageTemplateCode, Params],
): Pick<DesignFinding, 'message' | 'messageText' | 'hint' | 'hintText'> {
  const messageText = templateMessage(...message);
  const hintText = templateMessage(...hint);
  return { message: messageText.text, messageText, hint: hintText.text, hintText };
}

/** The text of a skip, from a catalog code. */
export function skipTexts(
  code: ModelMessageTemplateCode,
  params: Params = {},
): Pick<DesignSkip, 'message' | 'messageText'> {
  const messageText = templateMessage(code, params);
  return { message: messageText.text, messageText };
}
