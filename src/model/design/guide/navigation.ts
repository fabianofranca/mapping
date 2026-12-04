import type { TopicGuide } from './index';

export const NAVIGATION_GUIDE: TopicGuide = {
  summary:
    'Navigation answers three questions on every view: where am I, where can I go, and how do I get back. When a view has no clear way back, too many destinations or no sign of the current place, people get lost and tap around to find their way. A screen that is easy to reach but hard to leave costs every visit.',
  rules: {
    'navigation.one-way-back': {
      why: "A person who opens a member's profile from the Team screen needs to know how to return. Without one visible way back, they hunt for it, use a gesture they may not know, or leave the product. Two competing ways back are as confusing as none, because the person cannot tell where each one leads.",
      check:
        'Read the `top` slot of the screen: a view that is not a root destination holds an `ui/app-bar` with one `ui/icon-button` (icon back) whose `label` says "Back". Count the controls whose only job is to go back (an icon button, a button or a link) on the view with `get_container`: exactly one passes, zero or two fail. A root destination reached from the `ui/nav-bar` needs no back control, because the bar is the way out. Confirm with `render_container` that exactly one back control is drawn, in the same place on every view.',
      good: [
        'ui/screen (Member profile)',
        '  ui/app-bar "Amara Okafor" (slot top)',
        '    ui/icon-button (icon back; label "Back")',
        '  ui/column (gap medium; slot content)',
        '    ui/avatar "AO"',
        '    ui/text (role body; "Owner")',
      ].join('\n'),
      bad: [
        'ui/screen (Member profile)',
        '  ui/app-bar "Amara Okafor" (slot top)',
        '    ui/icon-button (icon back; label "Back")',
        '  ui/column (gap medium; slot content)',
        '    ui/avatar "AO"',
        '    ui/text (role body; "Owner")',
        '    ui/button "Back to Team" (ghost; a second way back, in the content)',
      ].join('\n'),
    },
    'navigation.destination-count': {
      why: 'With only two destinations, a permanent bar adds little: the person gains nothing over a single switch. A bar with six or more makes each target narrow, so people miss taps, and it makes them read a long list before choosing. Three to five destinations stay easy to scan and wide enough to hit.',
      check:
        'Count the entries in the `items` field of the `ui/nav-bar`. Three to five passes (the rule\'s `min` is 3 and its `max` is 5); fewer or more fails. If the product has more places, keep the four most used in the bar and move the rest behind a fifth destination such as "More". Check with `render_container` that each item is still wide enough for a 24 by 24 touch target.',
      good: [
        'ui/screen (Team)',
        '  ui/nav-bar (slot bottom; active "Team"; items Home, Team, Settings)',
      ].join('\n'),
      bad: [
        'ui/screen (Team)',
        '  ui/nav-bar (slot bottom; active "Team"; items Home, Team, Reports, Billing, Activity, Settings, Help)',
      ].join('\n'),
    },
    'navigation.current-place': {
      why: 'A person who switches between Home, Team and Settings needs to confirm where they landed. If nothing marks the current destination, they tap the wrong item twice or doubt that the tap worked. A title that says what the screen is helps people who skim past the bar.',
      check:
        'Read the `active` field of the `ui/nav-bar`: it must name the destination that the screen belongs to ("Team" on the Team screen). Read the `title` of the `ui/app-bar`: it must say what the screen is. Then look at `render_container` and confirm the active item is drawn differently from the others, with more than a color change alone.',
      good: [
        'ui/screen (Team)',
        '  ui/app-bar "Team" (slot top)',
        '  ui/nav-bar (slot bottom; active "Team"; items Home, Team, Settings)',
      ].join('\n'),
      bad: [
        'ui/screen (Team)',
        '  ui/app-bar "Team" (slot top)',
        '  ui/nav-bar (slot bottom; active left at its default, so "Home" is marked on the Team screen; items Home, Team, Settings)',
      ].join('\n'),
    },
  },
};
