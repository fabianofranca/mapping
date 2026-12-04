// Neutral vocabulary matchers (stage #3585, DG1, decision 18).
import { describe, expect, it } from 'vitest';
import { nameWords } from '../../../src/model/vocabulary/words';
import { VOCABULARY } from '../../../src/model/vocabulary/groups';
import {
  componentKindOf,
  emphasisOf,
  isEmphasisField,
  nameReading,
  readsAs,
  roleOfName,
  synonymsOf,
  tokenPurposeOf,
} from '../../../src/model/vocabulary/match';

describe('readsAs', () => {
  it('reads a role, an emphasis and a token purpose', () => {
    expect(readsAs('PrimaryActionButton', 'role')).toBe('button');
    expect(readsAs('filled', 'emphasis')).toBe('high');
    expect(readsAs('space-16', 'token')).toBe('spacing');
  });
  it('the longest term wins', () => {
    expect(roleOfName('radio button')).toBe('radio');
    expect(roleOfName('search field')).toBe('searchbox');
    expect(roleOfName('tab bar')).toBe('navigation');
  });
  it('then the term that starts later (the head noun comes last)', () => {
    expect(roleOfName('title input')).toBe('textbox');
  });
  it('breaks a tie of length by the later start', () => {
    expect(roleOfName('link button')).toBe('button');
    expect(roleOfName('button link')).toBe('link');
  });
  it('reads the joined single word', () => {
    expect(roleOfName('TextField')).toBe('textbox');
    expect(roleOfName('textfield')).toBe('textbox');
    expect(roleOfName('SearchBar')).toBe('searchbox');
    expect(roleOfName('TextFields')).toBe('textbox');
  });
  it('gives undefined for a name that reads as nothing', () => {
    expect(roleOfName('Container')).toBeUndefined();
    expect(roleOfName('')).toBeUndefined();
    expect(emphasisOf('wobbly')).toBeUndefined();
  });
});

describe('the kind helpers', () => {
  it('emphasisOf', () => {
    expect(emphasisOf('filled')).toBe('high');
    expect(emphasisOf('Outlined')).toBe('medium');
    expect(emphasisOf('ghost')).toBe('low');
  });
  it('tokenPurposeOf', () => {
    expect(tokenPurposeOf('space-16')).toBe('spacing');
    expect(tokenPurposeOf('body-large')).toBe('type');
    expect(tokenPurposeOf('color-primary')).toBeUndefined();
  });
  it('isEmphasisField', () => {
    expect(isEmphasisField('variant')).toBe(true);
    expect(isEmphasisField('buttonStyle')).toBe(true);
    expect(isEmphasisField('label')).toBe(false);
  });
  it('synonymsOf gives the one-word terms of the groups that hold the word', () => {
    const s = synonymsOf('gap');
    expect(s).toContain('spacing');
    expect(s).toContain('padding');
    expect(s.every((w) => !w.includes(' '))).toBe(true);
    expect(synonymsOf('zzz')).toEqual([]);
  });
});

describe('the emphasis term', () => {
  it('matches the field key emphasis despite the singular rule', () => {
    expect(isEmphasisField('emphasis')).toBe(true);
    expect(isEmphasisField('buttonEmphasis')).toBe(true);
    expect(synonymsOf('emphasis')).toContain('variant');
    // The synonyms are in the same folded, singular form as the words of a rule (`emphasis` is `emphasi`).
    expect(synonymsOf('variant')).toContain(nameWords('emphasis').join(' '));
  });
});

describe('the kind component (stage #3588, FC2, decision 6)', () => {
  const components = VOCABULARY.filter((group) => group.kind === 'component');

  it('has the 24 groups, in order', () => {
    expect(components.map((group) => group.id)).toEqual([
      'screen',
      'app-bar',
      'list',
      'list-item',
      'card',
      'section',
      'column',
      'row',
      'grid',
      'divider',
      'text',
      'icon',
      'chip',
      'badge',
      'banner',
      'snackbar',
      'menu',
      'tooltip',
      'empty-state',
      'skeleton',
      'accordion',
      'carousel',
      'table',
      'form',
    ]);
  });

  it('has the terms of the table', () => {
    const terms = (id: string) => components.find((group) => group.id === id)?.terms;
    expect(terms('screen')).toEqual(['screen', 'page', 'scaffold']);
    expect(terms('app-bar')).toEqual([
      'app bar',
      'top bar',
      'toolbar',
      'title bar',
      'action bar',
      'header',
    ]);
    expect(terms('list-item')).toEqual(['list item', 'list row', 'cell', 'entry']);
    expect(terms('column')).toEqual(['column', 'stack', 'vertical stack', 'vstack']);
    expect(terms('row')).toEqual(['row', 'horizontal stack', 'hstack']);
    expect(terms('divider')).toEqual(['divider', 'separator', 'rule', 'hr']);
    expect(terms('banner')).toEqual(['banner', 'alert', 'notice', 'callout']);
    expect(terms('menu')).toEqual(['menu', 'dropdown', 'select', 'picker']);
    expect(terms('empty-state')).toEqual(['empty state', 'zero state', 'blank slate']);
    expect(terms('accordion')).toEqual([
      'accordion',
      'disclosure',
      'expander',
      'collapsible',
    ]);
    expect(terms('table')).toEqual(['table', 'data table']);
    expect(terms('form')).toEqual(['form']);
  });

  it('gives the new terms of the role groups', () => {
    const terms = (id: string) =>
      VOCABULARY.find((group) => group.kind === 'role' && group.id === id)?.terms ?? [];
    expect(terms('button')).toEqual(expect.arrayContaining(['fab', 'floating action']));
    expect(terms('textbox')).toContain('text entry');
    expect(terms('tab')).toEqual(
      expect.arrayContaining(['segmented control', 'segmented button']),
    );
    expect(terms('dialog')).toEqual(expect.arrayContaining(['sheet', 'bottom sheet']));
    expect(terms('navigation')).toEqual(
      expect.arrayContaining(['bottom navigation', 'bottom bar', 'side navigation']),
    );
    expect(terms('progressbar')).toEqual(
      expect.arrayContaining(['loading', 'loading indicator', 'activity indicator']),
    );
  });

  it('keeps every term the four kinds of #3585 had', () => {
    const had: Record<string, string[]> = {
      'role:button': ['button', 'btn', 'action', 'cta', 'call to action'],
      'role:textbox': [
        'text field',
        'text input',
        'text box',
        'text area',
        'input',
        'field',
      ],
      'role:navigation': [
        'navigation',
        'nav',
        'navigation bar',
        'nav bar',
        'tab bar',
        'navigation rail',
        'drawer',
        'sidebar',
      ],
      'role:progressbar': [
        'progress',
        'progress bar',
        'progress indicator',
        'spinner',
        'loader',
      ],
      'role:dialog': ['dialog', 'modal', 'popup'],
      'role:tab': ['tab'],
      'emphasis:high': [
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
      ],
      'token:type': [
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
      ],
    };
    for (const [key, terms] of Object.entries(had)) {
      const [kind, id] = key.split(':');
      const group = VOCABULARY.find((g) => g.kind === kind && g.id === id);
      expect(group?.terms, key).toEqual(expect.arrayContaining(terms));
    }
  });

  it('repeats no term inside a kind', () => {
    for (const kind of ['role', 'component', 'emphasis', 'field', 'token']) {
      const seen = new Map<string, string>();
      for (const group of VOCABULARY.filter((g) => g.kind === kind)) {
        for (const term of group.terms) {
          const where = seen.get(term);
          // `cta` is a term of a role and of an emphasis: a different kind. Inside one kind a term lives once.
          expect(where, `${kind}: "${term}" in ${where} and ${group.id}`).toBeUndefined();
          seen.set(term, group.id);
        }
      }
    }
  });

  it('keeps the groups of the four kinds first and the shape { kind, id, terms }', () => {
    for (const group of VOCABULARY) {
      expect(Object.keys(group).sort()).toEqual(['id', 'kind', 'terms']);
    }
  });
});

describe('nameReading: one reading per name', () => {
  const kind = (text: string) => nameReading(text);
  it.each([
    ['text-field', 'role', 'textbox'],
    ['icon-button', 'role', 'button'],
    ['action-bar', 'component', 'app-bar'],
    ['title-bar', 'component', 'app-bar'],
    ['TopAppBar', 'component', 'app-bar'],
    ['list-item', 'component', 'list-item'],
    ['menu-item', 'role', 'menuitem'],
    ['dropdown-item', 'role', 'option'],
    ['tab-bar', 'role', 'navigation'],
    ['nav-item', 'role', 'navigation'],
    ['search-field', 'role', 'searchbox'],
    ['card-title', 'role', 'heading'],
    ['bottom-sheet', 'role', 'dialog'],
    ['segmented-button', 'role', 'tab'],
    ['text-entry', 'role', 'textbox'],
    ['data-table', 'component', 'table'],
    ['EmptyState', 'component', 'empty-state'],
    ['FloatingActionButton', 'role', 'button'],
  ] as const)('%s reads as the %s %s', (name, expectedKind, id) => {
    expect(kind(name)).toEqual({ kind: expectedKind, id });
  });

  it('gives nothing for a name that reads as nothing', () => {
    expect(nameReading('x1')).toBeUndefined();
    expect(nameReading('')).toBeUndefined();
    expect(nameReading('Container')).toBeUndefined();
  });

  it('reads a single term in its own kind', () => {
    expect(nameReading('tab')).toEqual({ kind: 'role', id: 'tab' });
    expect(nameReading('text')).toEqual({ kind: 'component', id: 'text' });
  });

  it('the longest term wins over the later start, and the later start over the table order', () => {
    // `text field` (2 words, role) beats `text` (1 word, component) and `field` is inside it.
    expect(nameReading('text field')).toEqual({ kind: 'role', id: 'textbox' });
    // Same length, the later one wins: `icon` (component, start 0) loses to `button` (role, start 1).
    expect(nameReading('icon button')).toEqual({ kind: 'role', id: 'button' });
    expect(nameReading('button icon')).toEqual({ kind: 'component', id: 'icon' });
  });

  it('componentKindOf is the id when the reading is a component kind', () => {
    expect(componentKindOf('EmptyState')).toBe('empty-state');
    expect(componentKindOf('data-table')).toBe('table');
    expect(componentKindOf('text-field')).toBeUndefined();
    expect(componentKindOf('x1')).toBeUndefined();
  });

  it('leaves the other readers as they were', () => {
    expect(roleOfName('action-bar')).toBe('button');
    expect(readsAs('card-title', 'role')).toBe('heading');
    expect(readsAs('card', 'component')).toBe('card');
  });
});

describe('synonymsOf and the kind component', () => {
  it('does not widen the design search with component terms', () => {
    // The kind `component` is for naming types (`nameReading`); the search of the design rules
    // (#3585) keeps the synonyms of the roles, emphasis, field and token groups only.
    expect(synonymsOf('rule')).toEqual([]);
    expect(synonymsOf('group')).toEqual([]);
    expect(synonymsOf('select')).toEqual([]);
    expect(synonymsOf('tag')).toEqual([]);
    expect(synonymsOf('list')).toEqual([]);
    // `text` is still a term of the token group `type`.
    expect(synonymsOf('text')).not.toContain('copy');
    expect(synonymsOf('text')).toContain('title');
  });
});
