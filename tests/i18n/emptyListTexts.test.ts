import { describe, expect, it } from 'vitest';
import { enUS } from '../../src/i18n/en-US';
import { ptBR } from '../../src/i18n/pt-BR';

// P.1: layer visibility left (L5); the empty texts no longer say "visible layers".
const KEYS = [
  'list.empty',
  'list.noAnnotations',
  'list.emptyIncomplete',
  'arrowLinks.empty',
] as const;

describe('empty-list texts', () => {
  for (const key of KEYS) {
    it(`${key} does not mention visible layers`, () => {
      expect(enUS[key]).not.toMatch(/visible layers?/i);
      expect(ptBR[key]).not.toMatch(/camadas? vis[ií]veis?/i);
    });
  }
});
