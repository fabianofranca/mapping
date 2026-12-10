import { describe, expect, it } from 'vitest';
import { historyEnUS, historyPtBR } from '../../src/i18n/history';

// `git merge --abort` right after the app wrote a merge can fail with "Entry '<file>' not uptodate"
// until `git status` refreshes the index stats the browser cannot write. Every text that sends the
// person to abort a merge in the terminal says `git status` first (tests/storage/gitMergeWrite.test.ts
// reproduces the failure with real git).
const KEYS = [
  'history.mergeNotice.terminal',
  'history.mergeNotice.fail.notOwn',
  'history.merge.refused.inProgress',
] as const;

describe('texts that tell the person to abort a merge in the terminal', () => {
  for (const [name, dictionary] of [
    ['en-US', historyEnUS],
    ['pt-BR', historyPtBR],
  ] as const) {
    for (const key of KEYS) {
      it(`${name} ${key} mentions git status before git merge --abort`, () => {
        const text = (dictionary as Record<string, string>)[key] ?? '';
        const status = text.indexOf('git status');
        expect(status, text).toBeGreaterThanOrEqual(0);
        expect(text.indexOf('git merge --abort'), text).toBeGreaterThan(status);
      });
    }
  }
});
