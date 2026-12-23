import {
  SCHEMA_VERSION,
  undeclaredBackgroundTokens,
  undeclaredContainerClasses,
  undeclaredDrawingMode,
  type Project,
} from '../model';
import { remoteImageIssues } from '../store/diagnostics';
import { allowedOrigins } from '../store/imagePermissions';
import { locale, theme } from '../store/settings';
import { BUILD_ID } from '../utils/build';
import { CHANNEL } from '../utils/channel';
import {
  formatDiagnosticsReport,
  reportedErrorCount,
  reportedErrors,
  type DiagnosticsInfo,
} from '../utils/report';
import { declaredDrawingAxes } from './drawingModes';
import type { EditorContextValue } from './EditorContext';

// The one text of "Copy" (stage #5758, decisions 35 to 38): the environment, the technical problems
// of the open project with codes and no names, and the errors. In English in both languages.

/** Environment of the report; the project data only exists inside the editor. */
function reportInfo(editor: EditorContextValue | null): DiagnosticsInfo {
  const project = editor?.store.committed.peek() ?? null;
  return {
    build: BUILD_ID,
    channel: CHANNEL,
    schema: SCHEMA_VERSION,
    remoteImageOrigins: allowedOrigins.peek().length,
    storage: editor?.open.kind ?? null,
    folder: editor?.session.folderCalls?.snapshot() ?? null,
    userAgent: navigator.userAgent,
    window: { width: window.innerWidth, height: window.innerHeight },
    language: locale.peek(),
    theme: theme.peek(),
    counts: project && {
      containers: project.containers.length,
      markings: project.markings.length,
      annotations: project.annotations.length,
    },
    pendingSave: editor ? editor.session.saveStatus.peek() !== 'saved' : null,
  };
}

/** The 8 characters of an id that Details shows beside the name. */
const code = (id: string): string => id.slice(0, 8);

function tally(values: readonly string[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts];
}

const codeCounts = (codes: readonly string[]): string =>
  tally(codes)
    .map(([name, count]) => `${name} ×${count}`)
    .join(', ');

const plural = (count: number, word: string): string =>
  `${count} ${word}${count === 1 ? '' : 's'}`;

/** `specialization 2`: its position in the project's list. */
function specPosition(project: Project): (specId: string) => string {
  const positions = new Map(project.specializations.map((s, i) => [s.id, i + 1]));
  return (specId) => `specialization ${positions.get(specId) ?? '?'}`;
}

function libraryLines(editor: EditorContextValue, project: Project): string[] {
  const position = specPosition(project);
  return [...editor.session.libraryIssues.peek()]
    .filter(([, issues]) => issues.length > 0)
    .map(([specId, issues]) => {
      const errors = issues.filter((i) => i.severity === 'error').length;
      const counts = `${plural(errors, 'error')}, ${plural(issues.length - errors, 'warning')}`;
      const codes = codeCounts(issues.map((i) => i.code ?? 'other'));
      return `- library: ${position(specId)}: ${counts} (${codes})`;
    });
}

function componentLines(editor: EditorContextValue, project: Project): string[] {
  const position = specPosition(project);
  return [...editor.derived.catalog.value.values()]
    .filter((c) => c.problemMessages.length > 0)
    .map((c) => {
      const codes = codeCounts(c.problemMessages.map((m) => m.code));
      return `- component: ${position(c.specId)}: ${codes}`;
    });
}

/** By position in the list of declared fonts: the family and the path are names. */
function fontLines(editor: EditorContextValue): string[] {
  return editor.session.components.fonts.value.flatMap(({ font, status, problem }, i) => {
    if (status === 'loaded') return [];
    const style = font.style === 'italic' ? 'italic' : 'normal';
    const which = `font ${i + 1} (weight ${font.weight}, ${style})`;
    return [`- font: ${which}: ${problem?.code ?? status}`];
  });
}

/** The drawing warnings of the open page; an overflow is one of the codes. */
function drawingLines(editor: EditorContextValue): string[] {
  const codes = new Map<string, string[]>();
  for (const { markingId, warnings } of editor.derived.componentWarnings.value) {
    codes.set(
      markingId,
      warnings.map((w) => w.code),
    );
  }
  for (const [markingId, drawing] of editor.derived.componentScenes.value) {
    if (drawing.overflow)
      codes.set(markingId, [...(codes.get(markingId) ?? []), 'overflow']);
  }
  return [...codes].map(
    ([markingId, list]) => `- drawing: marking ${code(markingId)}: ${list.join(', ')}`,
  );
}

function valueLines(project: Project): string[] {
  const modes = undeclaredDrawingMode(project, declaredDrawingAxes(project)).length;
  const containerLine = (kind: string) => (item: { readonly containerId: string }) =>
    `- ${kind}: container ${code(item.containerId)}: not declared`;
  return [
    ...(modes > 0 ? [`- drawing-mode: ${modes} not declared`] : []),
    ...undeclaredBackgroundTokens(project).map(containerLine('background-token')),
    ...undeclaredContainerClasses(project).map(containerLine('container-class')),
  ];
}

/** One line for the session's remote images, counted by reason: the address is left out. */
function remoteImageLines(): string[] {
  const reasons = tally(remoteImageIssues.peek().map((issue) => issue.reason));
  if (reasons.length === 0) return [];
  const counted = reasons.map(([reason, count]) => `${count} ${reason}`).join(', ');
  return [`- remote-image: ${counted}`];
}

/** On the home screen there is no project, so there are no project problems. */
function projectLines(editor: EditorContextValue | null): string[] {
  const project = editor?.store.project.peek();
  if (!editor || !project) return [];
  return [
    ...libraryLines(editor, project),
    ...componentLines(editor, project),
    ...fontLines(editor),
    ...drawingLines(editor),
    ...valueLines(project),
  ];
}

export function buildProblemReport(editor: EditorContextValue | null): string {
  return formatDiagnosticsReport(
    reportInfo(editor),
    reportedErrors.peek(),
    [...projectLines(editor), ...remoteImageLines()],
    reportedErrorCount.peek(),
  );
}
