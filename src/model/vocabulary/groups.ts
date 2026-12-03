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
  /* @__PURE__ */ g('role', id, ...terms);

/**
 * The neutral vocabulary (stage #3585, decision 18). Names no library, design system, design tool
 * or platform. Later stages add terms to these groups and groups of new kinds, not a new shape.
 */
export const VOCABULARY: readonly VocabularyGroup[] = [
  /* @__PURE__ */ role('button', 'button', 'btn', 'action', 'cta', 'call to action'),
  /* @__PURE__ */ role('link', 'link', 'hyperlink'),
  /* @__PURE__ */ role('checkbox', 'checkbox', 'check box'),
  /* @__PURE__ */ role('radio', 'radio', 'radio button'),
  /* @__PURE__ */ role('switch', 'switch', 'toggle'),
  /* @__PURE__ */ role('slider', 'slider', 'seek bar'),
  /* @__PURE__ */ role(
    'textbox',
    'text field',
    'text input',
    'text box',
    'text area',
    'input',
    'field',
  ),
  /* @__PURE__ */ role(
    'searchbox',
    'search',
    'search field',
    'search bar',
    'search box',
    'search input',
  ),
  /* @__PURE__ */ role('tab', 'tab'),
  /* @__PURE__ */ role('menuitem', 'menu item'),
  /* @__PURE__ */ role('option', 'option', 'dropdown item', 'select item'),
  /* @__PURE__ */ role(
    'image',
    'image',
    'img',
    'picture',
    'photo',
    'avatar',
    'illustration',
    'thumbnail',
  ),
  /* @__PURE__ */ role('heading', 'heading', 'headline', 'title'),
  /* @__PURE__ */ role('dialog', 'dialog', 'modal', 'popup'),
  /* @__PURE__ */ role(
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
  /* @__PURE__ */ role(
    'progressbar',
    'progress',
    'progress bar',
    'progress indicator',
    'spinner',
    'loader',
  ),
  /* @__PURE__ */ g(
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
  /* @__PURE__ */ g(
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
  /* @__PURE__ */ g(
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
  /* @__PURE__ */ g(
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
  /* @__PURE__ */ g(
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
  /* @__PURE__ */ g(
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
