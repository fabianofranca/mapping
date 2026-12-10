import { describe, expect, it } from 'vitest';
import { designEnUS, designPtBR } from '../../src/i18n/design';
import { enUS } from '../../src/i18n/en-US';
import { ptBR } from '../../src/i18n/pt-BR';
import { DESIGN_RULES } from '../../src/model/design/rules';
import { DESIGN_TOPICS } from '../../src/model/design/topics';

const placeholders = (text: string) =>
  [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('design rule and topic texts', () => {
  it('has a pt-BR sentence for every rule, the retired ones included', () => {
    const missing = DESIGN_RULES.filter(
      (r) => !(designPtBR as Record<string, string>)[`design.rule.${r.id}`]?.trim(),
    ).map((r) => r.id);
    expect(missing).toEqual([]);
  });

  it('has a pt-BR name for every topic', () => {
    const missing = DESIGN_TOPICS.filter(
      (t) => !designPtBR[`design.topic.${t.id}`]?.trim(),
    ).map((t) => t.id);
    expect(missing).toEqual([]);
  });

  it('has no pt-BR text for a rule or topic that does not exist', () => {
    const known = new Set([
      ...DESIGN_RULES.map((r) => `design.rule.${r.id}`),
      ...DESIGN_TOPICS.map((t) => `design.topic.${t.id}`),
    ]);
    expect(Object.keys(designPtBR).filter((k) => !known.has(k))).toEqual([]);
  });

  it("keeps the en-US text as the index's, word for word", () => {
    for (const r of DESIGN_RULES) {
      expect(designEnUS[`design.rule.${r.id}` as const]).toBe(r.text);
    }
    for (const t of DESIGN_TOPICS) {
      expect(designEnUS[`design.topic.${t.id}` as const]).toBe(t.name);
    }
  });

  it('uses the same {parameters} in both languages', () => {
    for (const [key, en] of Object.entries(designEnUS)) {
      expect(
        placeholders((designPtBR as Record<string, string>)[key] ?? ''),
        key,
      ).toEqual(placeholders(en));
    }
  });

  it('reaches both full dictionaries', () => {
    for (const [key, text] of Object.entries(designEnUS)) {
      expect((enUS as Record<string, string>)[key]).toBe(text);
      expect((ptBR as Record<string, string>)[key]).toBe(
        (designPtBR as Record<string, string>)[key],
      );
    }
  });
});
