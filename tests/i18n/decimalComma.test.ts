import { afterEach, describe, expect, it } from 'vitest';
import { t } from '../../src/i18n';
import { locale } from '../../src/store/settings';

// Fix phase CL1 of #4002, F3: the pt-BR message of `spacing.proximity` used one decimal convention in its sentence
// ("1,5") and another in its numbers ("0.63", "1.5").
const params = { outside: 8, inside: 12.5, ratio: 0.63, minRatio: 1.5 };

afterEach(() => {
  locale.value = 'en-US';
});

describe('decimal numbers in a pt-BR message', () => {
  it('take the decimal comma, whole ones stay as they are', () => {
    locale.value = 'pt-BR';
    const text = t('model.design.spacing-proximity.horizontal', params);
    expect(text).toContain('0,63 vezes');
    expect(text).toContain('12,5 unidades');
    expect(text).toContain('dos 1,5 que');
    expect(text).toContain('(8 unidades)');
    expect(text).not.toMatch(/\d\.\d/);
  });

  it('keep the point in English', () => {
    locale.value = 'en-US';
    expect(t('model.design.spacing-proximity.horizontal', params)).toContain(
      '0.63 times',
    );
  });
});
