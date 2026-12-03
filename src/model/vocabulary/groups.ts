import type { AccessibilityRole } from '../specAccessibility';

export type VocabularyKind = 'role' | 'emphasis' | 'field' | 'token';

/** A group of terms. A term is one or more words separated by a space, already folded and singular. */
export type VocabularyGroup = {
  readonly kind: VocabularyKind;
  readonly id: string;
  readonly terms: readonly string[];
};

const g = (kind: VocabularyKind, id: string, ...terms: string[]): VocabularyGroup => ({
  kind,
  id,
  terms,
});

type RoleGroupId = Exclude<AccessibilityRole, 'none'>;
const role = (id: RoleGroupId, ...terms: string[]): VocabularyGroup =>
  g('role', id, ...terms);

/**
 * The neutral vocabulary (stage #3585, decision 18). Names no library, design system, design tool
 * or platform. Later stages add terms to these groups and groups of new kinds, not a new shape.
 */
export const VOCABULARY: readonly VocabularyGroup[] = [
  role('button', 'button', 'btn', 'action', 'cta', 'call to action'),
  role('link', 'link', 'hyperlink'),
  role('checkbox', 'checkbox', 'check box'),
  role('radio', 'radio', 'radio button'),
  role('switch', 'switch', 'toggle'),
  role('slider', 'slider', 'seek bar'),
  role('textbox', 'text field', 'text input', 'text box', 'text area', 'input', 'field'),
  role('searchbox', 'search', 'search field', 'search bar', 'search box', 'search input'),
  role('tab', 'tab'),
  role('menuitem', 'menu item'),
  role('option', 'option', 'dropdown item', 'select item'),
  role(
    'image',
    'image',
    'img',
    'picture',
    'photo',
    'avatar',
    'illustration',
    'thumbnail',
  ),
  role('heading', 'heading', 'headline', 'title'),
  role('dialog', 'dialog', 'modal', 'popup'),
  role(
    'navigation',
    'navigation',
    'nav',
    'navigation bar',
    'nav bar',
    'tab bar',
    'navigation rail',
    'drawer',
    'sidebar',
  ),
  role(
    'progressbar',
    'progress',
    'progress bar',
    'progress indicator',
    'spinner',
    'loader',
  ),
  g(
    'emphasis',
    'high',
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
  ),
  g(
    'emphasis',
    'medium',
    'secondary',
    'tonal',
    'outlined',
    'outline',
    'bordered',
    'elevated',
    'medium',
    'default',
    'normal',
  ),
  g(
    'emphasis',
    'low',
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
  ),
  g(
    'field',
    'emphasis',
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
  ),
  g(
    'token',
    'spacing',
    'space',
    'spacing',
    'spacer',
    'gap',
    'gutter',
    'padding',
    'margin',
    'inset',
  ),
  g(
    'token',
    'type',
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
  ),
];
