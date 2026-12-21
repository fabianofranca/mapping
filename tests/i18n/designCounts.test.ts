import { afterEach, describe, expect, it } from 'vitest';
import { setLocale } from '../../src/store/settings';
import { designCountsText } from '../../src/ui/designFindingText';

// CL1.12 (stage #5492, R116.3): "1 já existiam" had a plural verb with a count of 1.
describe('review Design counts line', () => {
  afterEach(() => setLocale('pt-BR'));

  it('pt-BR: the verb and the noun agree with a count of 1 and with 2', () => {
    setLocale('pt-BR');
    expect(designCountsText(1, 1)).toBe('1 já existia · 1 verificação pulada');
    expect(designCountsText(2, 2)).toBe('2 já existiam · 2 verificações puladas');
    expect(designCountsText(0, 3)).toBe('0 já existiam · 3 verificações puladas');
  });

  it('en-US: singular at 1, plural otherwise', () => {
    setLocale('en-US');
    expect(designCountsText(1, 1)).toBe('1 already there · 1 check skipped');
    expect(designCountsText(2, 2)).toBe('2 already there · 2 checks skipped');
  });
});
