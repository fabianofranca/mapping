import type { TopicGuide } from './index';

export const ACCESSIBILITY_GUIDE: TopicGuide = {
  summary:
    'Accessibility decides whether a screen works for people who use a screen reader, a keyboard, a switch or a larger text size. Two failures lock people out the most: content that is read or focused in an order that differs from what the eye sees, and controls that have no name to announce. Both are invisible to the person who built the screen with a mouse and a clear view of it.',
  rules: {
    'accessibility.reading-order': {
      why: 'A screen reader and the keyboard move through the screen in the order of the markings, not by what the eye sees. If "Invite member" comes before the list it belongs to, or the focus jumps from the footer back to the title, a person who cannot see the screen builds a wrong picture of it. They may also lose their place and give up.',
      check:
        'Read the markings of each slot in order as `get_container` lists them and compare it with their position on the screen from top to bottom and start to end. Each marking must come after the one above it and, on a row, after the one at its start. In a right-to-left container the visual start is the right. A marking out of sequence fails; fix it by reordering the markings in the slot, not by moving the rect.',
      good: [
        'ui/screen',
        '  ui/app-bar "Team" (slot top)',
        '  ui/column (gap medium; slot content)',
        '    ui/search-field "Search members" (first)',
        '    ui/list (second)',
        '    ui/button "Invite member" (primary; third)',
        '  ui/nav-bar (slot bottom; active "Team")',
      ].join('\n'),
      bad: [
        'ui/screen',
        '  ui/app-bar "Team" (slot top)',
        '  ui/column (gap medium; slot content)',
        '    ui/button "Invite member" (primary; first in order; its rect is placed below the list)',
        '    ui/search-field "Search members" (second in order; its rect is placed at the top)',
        '    ui/list (third in order; its rect is placed between the two)',
        '  ui/nav-bar (slot bottom; active "Team")',
      ].join('\n'),
      reference: 'WCAG 2.2 — 1.3.2 Meaningful Sequence, A, and 2.4.3 Focus Order, A',
    },
    'accessibility.accessible-name': {
      why: 'A person who uses a screen reader hears only the name of a control. An icon button without a name is announced as "button", so they cannot tell search from invite or close. A meaningful image with no name is skipped, and they miss what it says.',
      check:
        "Run the accessibility audit and look for the code `accessible-label-missing`. A type's accessible name comes from the library's `accessibility` data: a label taken from a field such as `label`, `title` or `text`. An icon-only control (`ui/icon-button`, `ui/floating-action`) needs a non-empty `label`, and so does a `ui/image` that carries meaning. A decorative image needs none. Read the `accessibility` data of the annotation with `get_marking` to see which field is used.",
      good: [
        'ui/app-bar "Team" (slot top)',
        '  ui/icon-button (icon search; label "Search members")',
        '  ui/icon-button (icon add; label "Invite member")',
        'ui/list-item (title "Amara Okafor"; subtitle "Owner")',
      ].join('\n'),
      bad: [
        'ui/app-bar "Team" (slot top)',
        '  ui/icon-button (icon search; label "")',
        '  ui/icon-button (icon add; no label)',
        'ui/list-item (title "Amara Okafor"; subtitle "Owner")',
      ].join('\n'),
      reference: 'WCAG 2.2 — 4.1.2 Name, Role, Value, A, and 1.1.1 Non-text Content, A',
    },
  },
};
