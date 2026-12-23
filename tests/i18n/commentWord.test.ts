import { describe, expect, it } from 'vitest';
import { GUIDE_MESSAGES, NAMES } from '../../scripts/guide/messages';
import { enUS } from '../../src/i18n/en-US';
import { ptBR } from '../../src/i18n/pt-BR';

// Stage #5758, D1, decision 56: the app and the guide say "comment", never "conversation".

// B2 removes the Diagnostics window, and INT removes this exemption.
const EXEMPT = new Set(['diagnostics.intro']);

const WORD = /conversation|conversa/i;

/** The strings of a value, each with its path. `{ui:key}` names a dictionary key, not a text. */
function strings(value: unknown, path: string): [string, string][] {
  if (typeof value === 'string') return [[path, value.replace(/\{ui:[^}]*\}/g, '')]];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, child]) =>
    strings(child, `${path}.${key}`),
  );
}

const offending = (entries: [string, string][]) =>
  entries.filter(([, text]) => WORD.test(text)).map(([path]) => path);

describe('the word for a comment', () => {
  it.each([
    ['en-US', enUS],
    ['pt-BR', ptBR],
  ])('has no "conversation" in the %s dictionary', (_, dictionary) => {
    const entries = Object.entries(dictionary).filter(([key]) => !EXEMPT.has(key));
    expect(offending(entries)).toEqual([]);
  });

  it('has no "conversation" in the guide\'s messages', () => {
    expect(offending(strings(GUIDE_MESSAGES, 'GUIDE_MESSAGES'))).toEqual([]);
    expect(offending(strings(NAMES, 'NAMES'))).toEqual([]);
  });
});
