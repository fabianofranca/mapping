import { beforeEach, describe, expect, it } from 'vitest';
import { MODEL_MESSAGE_TEMPLATES, type DesignFinding } from '../../src/model';
import { locale } from '../../src/store/settings';
import {
  basisWord,
  citesRule,
  findingHint,
  findingMessage,
  ruleSentence,
  severityWord,
} from '../../src/ui/designFindingText';

// pt-BR kept: the test checks the pt-BR words of a design finding (the basis word)
// The text of a design finding in the interface language (stage #3637, A4): the message and hint of every check come
// from the model messages the finding carries, and the words around them from the interface dictionaries.

const codes = Object.keys(MODEL_MESSAGE_TEMPLATES).filter((c) => c.startsWith('design.'));
// Every `{name}` of a template gets a value, so a leftover brace means a name that no param carries.
const fill = (code: string) => {
  const text = MODEL_MESSAGE_TEMPLATES[code as keyof typeof MODEL_MESSAGE_TEMPLATES];
  const params: Record<string, string> = {};
  for (const [, name] of String(text).matchAll(/\{(\w+)\}/g)) params[name!] = 'X';
  return { code, params, text: String(text) };
};
const finding = (code: string) =>
  ({ messageText: fill(code), hintText: fill(code) }) as unknown as DesignFinding;

beforeEach(() => {
  locale.value = 'en-US';
});

describe('design finding text', () => {
  it('has design message templates to read', () => {
    expect(codes.length).toBeGreaterThan(10);
  });

  it('writes each check message and hint in both languages, with no brace left', () => {
    for (const code of codes) {
      locale.value = 'en-US';
      const en = findingMessage(finding(code));
      locale.value = 'pt-BR';
      const pt = findingMessage(finding(code));
      expect(en, code).not.toMatch(/[{}]/);
      expect(pt, code).not.toMatch(/[{}]/);
      expect(pt, code).not.toBe('');
      expect(findingHint(finding(code)), code).toBe(pt);
    }
  });

  it('gives the rule sentence, the basis and the severity in the interface language', () => {
    expect(ruleSentence('spacing.scale')).toMatch(/scale/i);
    expect(ruleSentence('no.such-rule')).toBe('no.such-rule');
    expect(basisWord('tokens')).toBe('from tokens');
    expect(severityWord('must')).toBe('must');
    locale.value = 'pt-BR';
    expect(ruleSentence('spacing.scale')).not.toMatch(/scale/i);
    expect(basisWord('tokens')).toBe('dos tokens');
    expect(severityWord('should')).toBe('recomendada');
  });

  it('cites a rule only as a whole word', () => {
    expect(citesRule('Kept spacing.scale.', 'spacing.scale')).toBe(true);
    expect(citesRule('see (spacing.scale)', 'spacing.scale')).toBe(true);
    expect(citesRule('spacing.scale-extra', 'spacing.scale')).toBe(false);
    expect(citesRule('my.spacing.scale', 'spacing.scale')).toBe(false);
    expect(citesRule('spacing.scale.more', 'spacing.scale')).toBe(false);
    expect(citesRule('spacingXscale', 'spacing.scale')).toBe(false);
  });
});
