import type { TopicGuide } from './index';

const lines = (...l: string[]) => l.join('\n');

export const COLOR_GUIDE: TopicGuide = {
  summary:
    "Color carries contrast, meaning and identity. When text fades into its background, a control cannot be seen, or a status is told only by a hue, some people cannot read, find or understand it. When colors are typed by hand, the screen also stops following the library's themes.",
  rules: {
    'color.text-contrast': {
      why: 'Text that is too close in color to its background is hard or impossible to read for people with weak sight, and for anyone in bright light. The text needs a contrast of at least 4.5:1 against the surface it sits on. Large text is easier to read, so it needs at least 3:1; text is large from 24 units, or from 18.66 units when it is bold.',
      check:
        'For each text, read its color token and the token of the surface it sits on (the card, the screen or the button), resolving both in the same theme, because the library has a light and a dark theme. Compute the contrast ratio of the two colors. Normal text must reach 4.5:1; text of 24 units or more, or 18.66 units or more in bold, must reach 3:1. Do this for both themes and fix the pair that fails, usually by taking the paired `on-` token (such as `on-surface` on `surface`). The server checks this: `audit_container` reports it as `contrast-low`.',
      good: lines(
        'ui/card (surface-variant)',
        '  ui/text "Amara Okafor" (role body; on-surface on surface-variant, contrast 15.0:1)',
        '  ui/text "Owner" (role caption; on-surface-variant on surface-variant, contrast 7.4:1)',
      ),
      bad: lines(
        'ui/card (surface-variant)',
        '  ui/text "Amara Okafor" (role body; on-surface on surface-variant, contrast 15.0:1)',
        '  ui/text "Owner" (role caption; contrast 2.1:1 against surface-variant)',
      ),
      reference: 'WCAG 2.2 — 1.4.3 Contrast (Minimum), AA',
    },
    'color.non-text-contrast': {
      why: 'If the edge of a field or the box of a checkbox is too pale, a person with weak sight does not see where to tap or whether the control is on. The same goes for a state such as focus or checked, and for a graphic that carries meaning. These parts need at least 3:1 against what is next to them.',
      check:
        'For each control, find the part that identifies it (for example the border of a text field, the box of a checkbox, the track of a switch) and the part that shows its state (checked, selected, focused). Read its token and the token of the color next to it, in both themes, and compute the ratio. 3:1 or more passes. A control whose own text already identifies it, such as a button with a clear label, does not need a border. A field and a checkbox always need their border or box at 3:1. A library that has an `outline` token usually uses it for borders.',
      good: lines(
        'ui/column (gap small)',
        '  ui/text-field "Name" (border outline, contrast 4.8:1 against surface)',
        '  ui/checkbox "Send a welcome message" (checked on; box outline, contrast 4.8:1)',
      ),
      bad: lines(
        'ui/column (gap small)',
        '  ui/text-field "Name" (border contrast 1.4:1 against surface)',
        '  ui/checkbox "Send a welcome message" (checked on; box contrast 1.4:1)',
      ),
      reference: 'WCAG 2.2 — 1.4.11 Non-text Contrast, AA',
    },
    'color.not-only-signal': {
      why: 'People who cannot tell some colors apart, and people who use a screen in strong light, miss a meaning that only a hue carries. A choice that is marked selected only by a change of color gives them no way to tell which one is chosen. Pair the color with words, an icon or a shape.',
      check:
        'Find each place where color says something: an error, a success, a selected item, an active tab. Check that the same thing is also told by text, an icon or a shape that stays without color. Render the screen with `render_container` and imagine it in gray: the meaning must still be clear. A selected item that also shows a check mark passes.',
      good: lines(
        'ui/row (gap small)',
        '  ui/chip "Designer" (selected on; check icon and a change of color)',
        '  ui/chip "Engineer" (selected off)',
      ),
      bad: lines(
        'ui/row (gap small)',
        '  ui/chip "Designer" (selected on; change of color only, no check icon)',
        '  ui/chip "Engineer" (selected off)',
      ),
      reference: 'WCAG 2.2 — 1.4.1 Use of Color, A',
    },
    'color.semantic': {
      why: 'Red, green and amber teach people what to expect: red means something is wrong, green means success, amber means care. When a button or heading takes the error color only to look strong, people feel alarm for no reason or ignore the real alerts. The colors lose their meaning for the whole screen.',
      check:
        'List every use of the `error`, `success` and `warning` tokens on the screen. Each one must tell an error, a success or a warning, such as the tone of a banner or the message under a field. A use as a plain accent or decoration fails. Replace it with `primary` or a neutral token.',
      good: lines(
        'ui/screen (Phone 360 x 800)',
        '  ui/banner (tone error; message "Couldn\'t load the team. Check your connection and try again.")',
        '  ui/button "Invite member" (variant primary; color primary)',
      ),
      bad: lines(
        'ui/screen (Phone 360 x 800)',
        '  ui/banner (tone error; message "Couldn\'t load the team. Check your connection and try again.")',
        '  ui/button "Invite member" (variant primary; color error, only to stand out)',
      ),
    },
    'color.tokens-only': {
      why: 'A color typed by hand does not follow the theme. In the dark theme it may stay light and vanish, or clash with the surface next to it. It also breaks every time the library updates its palette, and nobody can tell which colors are meant to match.',
      check:
        'Read the color fields of each marking, when its type has them, and look at the drawing from `render_container`. Each color must name a token of the library, such as `surface`, `on-surface` or `primary`, and none may be a literal value such as a hex code. Render again in each theme of the library: everything must stay readable. Replace any literal with the closest token.',
      good: lines(
        'ui/card (color surface)',
        '  ui/text "Amara Okafor" (role body; color on-surface)',
        '  ui/icon (name person; color on-surface-variant)',
      ),
      bad: lines(
        'ui/card (color #f4f1ea)',
        '  ui/text "Amara Okafor" (role body; color #2b2b2b)',
        '  ui/icon (name person; color #8a8a8a)',
      ),
    },
  },
};
