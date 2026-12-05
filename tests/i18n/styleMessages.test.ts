import { describe, expect, it } from 'vitest';
import { enUS } from '../../src/i18n/en-US';
import { ptBR } from '../../src/i18n/pt-BR';
import type { InvariantCode, InvariantEntity, RepairAction } from '../../src/model';

// Type styles and icon packs (v30, stage #4147): the "Project inconsistent" dialog shows
// `invariant.<code>`, `inconsistent.entity.<entity>` and `repair.<action>`; each new one needs a text in both languages.

const STYLE_CODES: Record<
  Extract<InvariantCode, `style-${string}` | `icon-pack-${string}`>,
  true
> = {
  'style-name-empty': true,
  'style-name-untrimmed': true,
  'style-duplicate-name': true,
  'style-row-id': true,
  'style-ref-value': true,
  'style-missing': true,
  'style-type-mismatch': true,
  'style-on-free': true,
  'icon-pack-id': true,
  'icon-pack-file': true,
  'icon-pack-name-empty': true,
  'icon-pack-duplicate-name': true,
};
const ENTITIES: Record<Extract<InvariantEntity, 'style' | 'icon-pack'>, true> = {
  style: true,
  'icon-pack': true,
};
const ACTIONS: Record<Extract<RepairAction, 'style-cleared' | 'fixed'>, true> = {
  'style-cleared': true,
  fixed: true,
};

const keys = [
  ...Object.keys(STYLE_CODES).map((c) => `invariant.${c}`),
  ...Object.keys(ENTITIES).map((e) => `inconsistent.entity.${e}`),
  ...Object.keys(ACTIONS).map((a) => `repair.${a}`),
];

describe('style and icon pack messages', () => {
  it.each(keys)('%s has a text in en-US and pt-BR', (key) => {
    const en = (enUS as Record<string, string>)[key];
    const pt = (ptBR as Record<string, string>)[key];
    expect(en?.trim()).toBeTruthy();
    expect(pt?.trim()).toBeTruthy();
  });
});
