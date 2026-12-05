import type { TopicGuide } from './index';

export const HIERARCHY_GUIDE: TopicGuide = {
  summary:
    'Hierarchy tells the person what matters most on the screen, what to do first and what to read first. When everything looks equally loud, nothing stands out, and the person has to read every item to find the one that counts. A clear order of emphasis turns a screen into a path.',
  rules: {
    'hierarchy.one-primary-action': {
      why: 'When two actions look equally important, the person has to stop and decide which one the screen wants, and may pick the wrong one. On a form this can mean sending an invitation when they only wanted to cancel. One clear main action makes the next step obvious.',
      check:
        'Count the buttons with `variant` primary that are visible in the view (the container, with its slots). The count must be 1 at most, with no other control drawn as loud as that button. Read which action is the primary one with `get_design_guidance` (`actions.primary`) and look at its `source`. When the source is `unknown`, do not guess: ask which action is primary, or count only the primary buttons that are on the screen. When the source is the neutral `default`, say that the answer is a default. The library could declare its primary action. The server checks this: `audit_container` reports it as `primary-action-count`.',
      good: [
        'ui/column (gap medium)',
        '  ui/text-field "Name"',
        '  ui/text-field "Email"',
        '  ui/button "Invite member" (primary)',
        '  ui/button "Cancel" (ghost)',
      ].join('\n'),
      bad: [
        'ui/column (gap medium)',
        '  ui/text-field "Name"',
        '  ui/text-field "Email"',
        '  ui/button "Invite member" (primary)',
        '  ui/button "Cancel" (primary)',
      ].join('\n'),
    },
    'hierarchy.emphasis-order': {
      why: 'If a secondary action looks as strong as the main one, or stronger, the person is drawn to the wrong choice. They may tap the action that discards their work, or never notice the one the screen needs. The emphasis of each button must match how important it is.',
      check:
        'For each view, find the primary action (read `actions.primary` with `get_design_guidance` and look at its `source`). Compare the `variant` of every other action: they must be lower in order, from primary to secondary to ghost. When the source is `unknown`, ask for the primary action or compare only the buttons on the screen. When the source is the neutral `default`, say that the order is a default. The library could declare its primary action.',
      good: [
        'ui/row (gap small)',
        '  ui/button "Cancel" (ghost)',
        '  ui/button "Save draft" (secondary)',
        '  ui/button "Invite member" (primary)',
      ].join('\n'),
      bad: [
        'ui/row (gap small)',
        '  ui/button "Cancel" (primary)',
        '  ui/button "Save draft" (secondary)',
        '  ui/button "Invite member" (ghost)',
      ].join('\n'),
    },
    'hierarchy.text-levels': {
      why: 'Every text level asks the person to learn one more meaning of size and weight. With four or more levels, the person cannot tell which text is a title and which is a label, and the structure of the screen is lost. Three levels are enough to separate title, content and detail.',
      check:
        'List the type roles of every text on the screen (`display`, `title`, `body`, `label`, `caption`) and count the distinct looks they produce (size and weight together). The count must be 3 at most. If there are more, merge the closest levels: for example use `body` for what was `label`. Check the Team screen: the app bar title, the member name and the role caption make three levels.',
      good: [
        'ui/column (gap small)',
        '  ui/text "Team" (role title)',
        '  ui/text "Amara Okafor" (role body)',
        '  ui/text "Owner" (role caption)',
      ].join('\n'),
      bad: [
        'ui/column (gap small)',
        '  ui/text "Team" (role display)',
        '  ui/text "Members" (role title)',
        '  ui/text "Amara Okafor" (role body)',
        '  ui/text "Owner" (role caption)',
      ].join('\n'),
    },
    'hierarchy.size-or-weight': {
      why: 'A level that differs only by color depends on the person seeing that color. For someone with low vision or a color vision difference, or on a screen in bright light, the two levels look the same and the structure of the text disappears. Size or weight keeps the difference visible in any condition.',
      check:
        'Compare each pair of text levels on the screen (for example `title` and `body`, or `body` and `caption`). The roles must differ in size (`type-title` against `type-body`) or in weight, not only in color. If two texts use the same role but different colors to look like two levels, give them different roles. Look at `render_container` and imagine it in grayscale: the levels must still be distinct.',
      good: [
        'ui/column (gap small)',
        '  ui/text "Amara Okafor" (role title)',
        '  ui/text "Owner" (role caption; smaller size and lighter weight)',
      ].join('\n'),
      bad: [
        'ui/column (gap small)',
        '  ui/text "Amara Okafor" (role body; color on-surface)',
        '  ui/text "Owner" (role body; color on-surface-variant, same size and weight)',
      ].join('\n'),
    },
    'hierarchy.main-content-first': {
      why: 'The person scans a screen from the top, and a screen reader reads it in order. When the first things they meet are secondary items, they have to move past them to reach the reason they came, and a person who navigates by keyboard or by voice does so on every visit. The main content must come first.',
      check:
        'Read the order of the markings in the content slot (top to bottom, start to end). The first item after the app bar must be the main content of the view: on the Team screen, the member list, or the search that leads to it. Banners, promotions and secondary controls come after it, or at the bottom slot. Read the markings of the container with `get_container` and compare their order with `render_container`.',
      good: [
        'ui/screen',
        '  ui/app-bar "Team"',
        '  ui/search-field "Search members"',
        '  ui/list (members)',
        '  ui/banner (tone info; "Invite people to start working together.")',
        '  ui/nav-bar (items Home, Team, Settings; active Team)',
      ].join('\n'),
      bad: [
        'ui/screen',
        '  ui/app-bar "Team"',
        '  ui/banner (tone info; "Invite people to start working together.")',
        '  ui/search-field "Search members"',
        '  ui/list (members)',
        '  ui/nav-bar (items Home, Team, Settings; active Team)',
      ].join('\n'),
    },
  },
};
