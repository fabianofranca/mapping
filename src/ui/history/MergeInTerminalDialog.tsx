import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { t, type TranslationKey } from '../../i18n';
import type {
  MergeCandidate,
  MergeTerminalPlan,
  TerminalReason,
} from '../../store/gitMerge';
import { writeClipboardText } from '../../utils/clipboard';
import { Button } from '../controls';
import { Dialog } from '../Dialog';

// Merge in the terminal (stage #4763, GW4, decision 23): the reasons the app cannot prepare this
// merge, and the four steps with their commands, each one copyable. Nothing is written anywhere.
// `data-merge-terminal` is on the root, `data-merge-copy` on each Copy button.

const PLAIN = /^[A-Za-z0-9._/][A-Za-z0-9._/-]*$/;

/** A shell word: single-quoted when it has characters outside `[A-Za-z0-9._/-]` or starts with a dash. */
export function shellWord(word: string): string {
  return PLAIN.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`;
}

/** What `git merge` takes: `<remote>/<name>` for a remote-tracking branch, else the name. */
export function mergeArg(candidate: MergeCandidate): string {
  return candidate.remote === null
    ? candidate.name
    : `${candidate.remote}/${candidate.name}`;
}

/** The paths of the conflicts outside the project folder, once each. */
function outsidePaths(reasons: readonly TerminalReason[]): string[] {
  const paths = new Set<string>();
  for (const reason of reasons) {
    if (reason.kind === 'conflict' && !reason.inside) paths.add(reason.path);
  }
  return [...paths];
}

/** The three commands of the steps. */
export function mergeCommands(plan: MergeTerminalPlan): {
  readonly merge: string;
  readonly add: string;
  readonly commit: string;
} {
  const targets = [plan.projectFolder, ...outsidePaths(plan.reasons)];
  return {
    merge: `git merge ${shellWord(mergeArg(plan.candidate))}`,
    add: `git add ${targets.map(shellWord).join(' ')}`,
    commit: 'git commit',
  };
}

/** One reason, in one line. */
export function terminalReasonText(reason: TerminalReason): string {
  switch (reason.kind) {
    case 'no-base':
    case 'criss-cross':
    case 'shallow':
      return t(`history.mergeTerminal.reason.${reason.kind}` as TranslationKey);
    case 'different-projects':
      return t('history.mergeTerminal.reason.differentProjects');
    case 'project-removed':
      return t('history.mergeTerminal.reason.projectRemoved');
    case 'unreadable-project':
      return t('history.mergeTerminal.reason.unreadable', {
        side: t(`history.mergeTerminal.side.${reason.side}` as TranslationKey),
      });
    case 'conflict':
      return t('history.mergeTerminal.reason.conflict', {
        path: reason.path,
        kind: t(`history.mergeTerminal.kind.${reason.conflict}` as TranslationKey),
        where: t(
          reason.inside
            ? 'history.mergeTerminal.where.inside'
            : 'history.mergeTerminal.where.outside',
        ),
      });
  }
}

function CopyButton({ command }: { readonly command: string }) {
  const [state, setState] = useState<'idle' | 'ok' | 'failed'>('idle');
  const copy = (): void => {
    void writeClipboardText(command).then(
      (ok) => setState(ok ? 'ok' : 'failed'),
      () => setState('failed'),
    );
  };
  const label =
    state === 'ok'
      ? t('history.mergeTerminal.copied')
      : state === 'failed'
        ? t('history.mergeTerminal.copyFailed')
        : t('history.mergeTerminal.copy');
  return (
    <Button
      size="sm"
      data-merge-copy
      aria-label={t('history.mergeTerminal.copyLabel', { command })}
      onClick={copy}
    >
      {label}
    </Button>
  );
}

export function Command({ command }: { readonly command: string }) {
  return (
    <div class="merge-command">
      <pre class="merge-code">{command}</pre>
      <CopyButton command={command} />
    </div>
  );
}

function Step({
  title,
  children,
}: {
  readonly title: string;
  readonly children?: ComponentChildren;
}) {
  return (
    <li class="merge-step">
      <strong>{title}</strong>
      {children}
    </li>
  );
}

export function MergeInTerminalDialog({
  plan,
  onClose,
}: {
  readonly plan: MergeTerminalPlan;
  readonly onClose: () => void;
}) {
  const commands = mergeCommands(plan);
  return (
    <Dialog
      title={t('history.mergeTerminal.title', { branch: mergeArg(plan.candidate) })}
      size="md"
      onCancel={onClose}
      actions={<Button onClick={onClose}>{t('common.close')}</Button>}
    >
      <div class="merge-terminal" data-merge-terminal>
        <p>{t('history.mergeTerminal.intro')}</p>
        <ul class="merge-reasons">
          {plan.reasons.map((reason, i) => (
            <li key={i}>{terminalReasonText(reason)}</li>
          ))}
        </ul>
        <ol class="merge-steps">
          <Step title={t('history.mergeTerminal.step1')}>
            <Command command={commands.merge} />
          </Step>
          <Step title={t('history.mergeTerminal.step2')} />
          <Step title={t('history.mergeTerminal.step3')}>
            <p class="muted perspective-hint">
              {t(
                plan.driverSet
                  ? 'history.mergeTerminal.step3.driver'
                  : 'history.mergeTerminal.step3.plain',
              )}
            </p>
          </Step>
          <Step title={t('history.mergeTerminal.step4')}>
            <Command command={commands.add} />
            <Command command={commands.commit} />
          </Step>
        </ol>
      </div>
    </Dialog>
  );
}
