import type { TopicGuide } from './index';

export const COMPONENTS_GUIDE: TopicGuide = {
  summary:
    "Components are the library's answer to a job: a button acts, a nav-bar moves between places, a chip or a switch picks a value. When one type is dressed up as another, the person cannot tell from its look what it will do, and tools that read the screen announce the wrong thing. Use the type made for the job, keep icons and bars consistent, and make risky actions hard to trigger by accident.",
  rules: {
    'components.right-type': {
      why: 'People learn what a control does from its type: a button runs something, a nav-bar item moves to another place, a chip or a switch changes a choice. A link dressed as a button, or a button used as a tab, behaves differently from what its look promises. Screen readers also announce the wrong role, so a person who cannot see the screen does not know what will happen.',
      check:
        'For each interactive marking, name the job (act, navigate, select) and compare it with the type in the library. Read the type of every marking in `get_container`: a "Members" item that only opens another view is a navigation (a nav-bar item) and not a `ui/button`, and a `ui/text` placed on top of a rectangle to act as a button fails. The `accessible-label-missing` audit only catches a missing label, so the types have to be read by you. A screen passes when no marking uses a type whose job differs from the job it performs.',
      good: [
        'ui/screen (Team)',
        '  ui/app-bar "Team"',
        '  ui/column (gap medium)',
        '    ui/chip "Owner" (selected on; picks the role filter)',
        '    ui/chip "Designer" (selected off)',
        '    ui/button "Invite member" (primary; runs the invite)',
        '  ui/nav-bar (items Home, Team, Settings; active Team)',
      ].join('\n'),
      bad: [
        'ui/screen (Team)',
        '  ui/app-bar "Team"',
        '  ui/column (gap medium)',
        '    ui/button "Owner" (variant secondary; used to pick the role filter)',
        '    ui/button "Designer" (variant secondary; used to pick the role filter)',
        '    ui/text "Invite member" (role label; styled like a button, taps run the invite)',
        '  ui/nav-bar (items Home, Team, Settings; active Team)',
      ].join('\n'),
    },
    'components.destructive-apart': {
      why: 'A person who taps "Remove member" next to "Edit role" by habit can delete someone in one slip, and may not be able to undo it. Placing the destructive action apart and asking for confirmation gives a moment to stop. Without it, a small miss costs the person real work or another person\'s access.',
      check:
        'Find the markings that remove, delete or reset something (the "Remove member" action of a member). Measure the distance to the nearest other action: it should be clearly apart (for example a `gap` of `space-24` or more), or the action should live in a separate place such as the end of the view. Then check that a confirmation exists: a `ui/banner` or a second view with a "Cancel" and a clearly named confirm button. It passes when the destructive action is apart and the next step asks to confirm.',
      good: [
        'ui/screen (member profile; context)',
        '  ui/column (gap medium)',
        '    ui/button "Edit role" (secondary)',
        '    ui/button "Send message" (secondary)',
        '  ui/divider',
        '  ui/button "Remove member" (ghost; 32 below the actions; opens a confirmation)',
        '  ui/banner (tone warning; "Remove Jonas Berg from the team?")',
        '  ui/button "Remove Jonas Berg" (primary; confirms)',
        '  ui/button "Cancel" (secondary)',
      ].join('\n'),
      bad: [
        'ui/screen (member profile; context)',
        '  ui/row (gap small)',
        '    ui/button "Edit role" (secondary)',
        '    ui/button "Remove member" (secondary; right next to Edit role; removes at once)',
        '    ui/button "Send message" (secondary)',
      ].join('\n'),
    },
    'components.one-icon-set': {
      why: 'Icons are read by shape, and a person learns the shapes of one set quickly. When line icons sit next to filled ones, or sizes change within one bar, the person has to stop and work out what each one means. Mixed styles also look like different states, such as active and inactive, when they are not.',
      check:
        'List the `ui/icon` and `ui/icon-button` markings of the screen with their `name` (or `icon`) field and size. Within one context, such as one bar or one list, all icons must come from the same library set, share one style (outline or filled) and have one size. Compare the sizes in the marking rects: a 24 by 24 icon beside a 16 by 16 one in the same bar fails. Use `render_container` to see the style differences.',
      good: [
        'ui/app-bar "Team"',
        '  ui/icon-button (icon search; label "Search"; 24 units)',
        '  ui/icon-button (icon add; label "Invite member"; 24 units)',
        '  ui/icon-button (icon settings; label "Settings"; 24 units)',
      ].join('\n'),
      bad: [
        'ui/app-bar "Team"',
        '  ui/icon-button (icon search; label "Search"; outline, 24 units)',
        '  ui/icon-button (icon add; label "Invite member"; filled, 32 units)',
        '  ui/icon-button (icon settings; label "Settings"; picture from another set, 28 units)',
      ].join('\n'),
    },
    'components.max-actions-in-bar': {
      why: 'A bar with many actions leaves each one small and crowded, so the person taps the wrong one or cannot find the one they came for. Past three the choices also compete for attention and none stands out. An overflow keeps the common actions in reach and the rest one tap away.',
      check:
        'Count the `ui/icon-button` markings in the `actions` slot of the `ui/app-bar` (the parameter `max` is 3). If there are more than three, the extra ones must be inside one overflow action, such as an `ui/icon-button` with a menu. Count each bar separately: the `top` slot and any bar inside the content. It passes when no bar has more than three actions.',
      good: [
        'ui/app-bar "Team"',
        '  ui/icon-button (icon search; label "Search")',
        '  ui/icon-button (icon add; label "Invite member")',
        '  ui/icon-button (icon menu; label "More"; holds Export list, Roles, Settings)',
      ].join('\n'),
      bad: [
        'ui/app-bar "Team"',
        '  ui/icon-button (icon search; label "Search")',
        '  ui/icon-button (icon add; label "Invite member")',
        '  ui/icon-button (icon settings; label "Settings")',
        '  ui/icon-button (icon info; label "Roles")',
        '  ui/icon-button (icon menu; label "Export list")',
      ].join('\n'),
    },
  },
};
