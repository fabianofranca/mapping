// Neutral vocabulary, words and groups (stage #3585, DG1, decision 18).
import { describe, expect, it } from 'vitest';
import { ACCESSIBILITY_ROLES } from '../../../src/model/specAccessibility';
import { nameWords, singular } from '../../../src/model/vocabulary/words';
import { VOCABULARY } from '../../../src/model/vocabulary/groups';

describe('nameWords', () => {
  it('splits at separators, camelCase and between letters and digits', () => {
    expect(nameWords('PrimaryAction')).toEqual(['primary', 'action']);
    expect(nameWords('cta-buttons')).toEqual(['cta', 'button']);
    expect(nameWords('HTMLButton')).toEqual(['html', 'button']);
    expect(nameWords('space16')).toEqual(['space', '16']);
    expect(nameWords('space-16')).toEqual(['space', '16']);
  });
  it('folds accents and handles an empty text', () => {
    expect(nameWords('Caf\u00e9 Cr\u00e8me')).toEqual(['cafe', 'creme']);
    expect(nameWords('')).toEqual([]);
    expect(nameWords(' -_ ')).toEqual([]);
  });
  it('keeps class', () => {
    expect(nameWords('class')).toEqual(['class']);
  });
});

describe('singular', () => {
  it('drops one trailing s of a word of more than three letters', () => {
    expect(singular('buttons')).toBe('button');
    expect(singular('class')).toBe('class');
    expect(singular('bus')).toBe('bus');
    expect(singular('tabs')).toBe('tab');
    expect(singular('icons')).toBe('icon');
  });
});

describe('VOCABULARY', () => {
  it('has one role group per accessibility role except none, in order', () => {
    const roles = VOCABULARY.filter((g) => g.kind === 'role').map((g) => g.id);
    expect(roles).toEqual(ACCESSIBILITY_ROLES.filter((r) => r !== 'none'));
  });
  it('has the kinds with the listed groups', () => {
    const ids = (kind: string) =>
      VOCABULARY.filter((g) => g.kind === kind).map((g) => g.id);
    expect(ids('emphasis')).toEqual(['high', 'medium', 'low']);
    expect(ids('field')).toEqual(['emphasis']);
    expect(ids('token')).toEqual(['spacing', 'type']);
  });
  it('writes every term folded and singular, and no term repeats inside a kind', () => {
    for (const kind of ['role', 'component', 'emphasis', 'field', 'token']) {
      const seen = new Set<string>();
      for (const g of VOCABULARY.filter((x) => x.kind === kind)) {
        for (const term of g.terms) {
          // `emphasis` is the one term that `singular` would cut; the matcher normalizes both sides.
          if (term !== 'emphasis') expect(term, term).toBe(nameWords(term).join(' '));
          expect(seen.has(term), `${kind}: ${term}`).toBe(false);
          seen.add(term);
        }
      }
    }
  });
  it('pins the terms of every group', () => {
    const terms = (kind: string, id: string) =>
      VOCABULARY.find((g) => g.kind === kind && g.id === id)?.terms;
    expect(terms('role', 'button')).toEqual([
      'button',
      'btn',
      'action',
      'cta',
      'call to action',
      'fab',
      'floating action',
    ]);
    expect(terms('role', 'link')).toEqual(['link', 'hyperlink']);
    expect(terms('role', 'checkbox')).toEqual(['checkbox', 'check box']);
    expect(terms('role', 'radio')).toEqual(['radio', 'radio button']);
    expect(terms('role', 'switch')).toEqual(['switch', 'toggle']);
    expect(terms('role', 'slider')).toEqual(['slider', 'seek bar']);
    expect(terms('role', 'textbox')).toEqual([
      'text field',
      'text input',
      'text box',
      'text area',
      'input',
      'field',
      'text entry',
    ]);
    expect(terms('role', 'searchbox')).toEqual([
      'search',
      'search field',
      'search bar',
      'search box',
      'search input',
    ]);
    expect(terms('role', 'tab')).toEqual([
      'tab',
      'segmented control',
      'segmented button',
    ]);
    expect(terms('role', 'menuitem')).toEqual(['menu item']);
    expect(terms('role', 'option')).toEqual(['option', 'dropdown item', 'select item']);
    expect(terms('role', 'image')).toEqual([
      'image',
      'img',
      'picture',
      'photo',
      'avatar',
      'illustration',
      'thumbnail',
    ]);
    expect(terms('role', 'heading')).toEqual(['heading', 'headline', 'title']);
    expect(terms('role', 'dialog')).toEqual([
      'dialog',
      'modal',
      'popup',
      'sheet',
      'bottom sheet',
    ]);
    expect(terms('role', 'navigation')).toEqual([
      'navigation',
      'nav',
      'navigation bar',
      'nav bar',
      'tab bar',
      'navigation rail',
      'drawer',
      'sidebar',
      'bottom navigation',
      'bottom bar',
      'side navigation',
    ]);
    expect(terms('role', 'progressbar')).toEqual([
      'progress',
      'progress bar',
      'progress indicator',
      'spinner',
      'loader',
      'loading',
      'loading indicator',
      'activity indicator',
    ]);
    expect(terms('emphasis', 'high')).toEqual([
      'primary',
      'filled',
      'contained',
      'solid',
      'high',
      'prominent',
      'emphasized',
      'main',
      'strong',
      'cta',
    ]);
    expect(terms('emphasis', 'medium')).toEqual([
      'secondary',
      'tonal',
      'outlined',
      'outline',
      'bordered',
      'elevated',
      'medium',
      'default',
      'normal',
    ]);
    expect(terms('emphasis', 'low')).toEqual([
      'tertiary',
      'text',
      'ghost',
      'link',
      'plain',
      'subtle',
      'low',
      'minimal',
      'quiet',
      'flat',
    ]);
    expect(terms('field', 'emphasis')).toEqual([
      'variant',
      'style',
      'emphasis',
      'kind',
      'type',
      'appearance',
      'priority',
      'importance',
      'hierarchy',
      'level',
      'rank',
    ]);
    expect(terms('token', 'spacing')).toEqual([
      'space',
      'spacing',
      'spacer',
      'gap',
      'gutter',
      'padding',
      'margin',
      'inset',
    ]);
    expect(terms('token', 'type')).toEqual([
      'type',
      'typography',
      'text',
      'font',
      'display',
      'headline',
      'heading',
      'title',
      'subtitle',
      'body',
      'paragraph',
      'label',
      'caption',
      'overline',
    ]);
  });
});
