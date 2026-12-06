import type { TopicGuide } from './index';

export const SPACING_GUIDE: TopicGuide = {
  summary:
    'Spacing tells the person which things belong together and where one part of the screen ends and the next begins. When gaps are arbitrary or uneven, related items look unrelated, unrelated items look grouped, and the screen feels crowded or broken. Every gap, padding and margin comes from one small scale so the same distance always means the same thing.',
  rules: {
    'spacing.scale': {
      why: 'When gaps take any value, two distances that should be equal differ by a few units, and the person sees a screen that is slightly off without knowing why. Nearly equal distances also stop carrying meaning, so the person cannot tell a group boundary from an accident. A fixed scale keeps every distance deliberate.',
      check:
        'List every `gap` and `padding` of the containers and slots of the screen, and the distance between each marking and the edge of its container. Each value must be a step of the spacing scale (in the `ui` library `space-4`, `space-8`, `space-12`, `space-16`, `space-24`, `space-32`). Read the scale with `get_design_guidance` and look at its `source`. When the source is `unknown`, ask for the scale or compare only the values that are on the screen: the values that repeat are the scale in use. When the source is the neutral `default`, use it as a starting point and say so. The library could declare its scale so this check does not have to guess. The server checks this: `audit_container` reports it as `spacing-off-scale`.',
      good: [
        'ui/column (gap medium = space-16)',
        '  ui/search-field "Search members"',
        '  ui/list (gap none)',
        '    ui/list-item "Amara Okafor" (subtitle "Owner")',
        '    ui/divider',
        '    ui/list-item "Jonas Berg" (subtitle "Designer")',
        'ui/button "Invite member" (primary; 24 below the column = space-24)',
      ].join('\n'),
      bad: [
        'ui/column (gap 13)',
        '  ui/search-field "Search members"',
        '  ui/list (gap none)',
        '    ui/list-item "Amara Okafor" (subtitle "Owner")',
        '    ui/divider',
        '    ui/list-item "Jonas Berg" (subtitle "Designer")',
        'ui/button "Invite member" (primary; 19 below the column)',
      ].join('\n'),
    },
    'spacing.proximity': {
      why: 'People read things that sit close together as one group. When the space inside a group is about the same as the space between groups, the person cannot see where the member list ends and the invite form begins, and may type in the wrong field or miss a whole section. A clear difference lets the eye find groups without reading.',
      check:
        'For each group, take its inner gap (the `gap` of its column or row) and the gap to the next group (the space between the two groups, measured on the marking rects). Divide the space between groups by the space inside a group: the result must be at least 1.5. Check it with `render_container`: the groups should be visible at a glance. The server checks this: `audit_container` reports it as `spacing-proximity`.',
      good: [
        'ui/column (gap large = 24 between groups)',
        '  ui/column (gap small = 8 inside the group)',
        '    ui/text-field "Name"',
        '    ui/text-field "Email"',
        '  ui/column (gap small = 8 inside the group)',
        '    ui/checkbox "Send a welcome message"',
        '    ui/switch "Make admin"',
      ].join('\n'),
      bad: [
        'ui/column (gap small = 8 between groups)',
        '  ui/column (gap small = 8 inside the group)',
        '    ui/text-field "Name"',
        '    ui/text-field "Email"',
        '  ui/column (gap small = 8 inside the group)',
        '    ui/checkbox "Send a welcome message"',
        '    ui/switch "Make admin"',
      ].join('\n'),
    },
    'spacing.consistent': {
      why: 'When siblings of one group are spaced unevenly, the person reads the larger gap as a boundary that is not there and may think an item belongs elsewhere. Rows of a list that drift apart also look broken, and the person loses the rhythm that makes a list quick to scan.',
      check:
        'For each container, read the `gap` between its children and measure the real distance between consecutive sibling rects. All distances inside one group must be equal. A single child pushed away by a hand-placed offset, or a child whose margin differs from its neighbors, fails. Compare the list rows in `render_container`: their spacing should look like a steady beat. The server checks this: `audit_container` reports it as `spacing-inconsistent`.',
      good: [
        'ui/column (gap medium)',
        '  ui/text-field "Name" (16 below)',
        '  ui/text-field "Email" (16 below)',
        '  ui/checkbox "Send a welcome message"',
      ].join('\n'),
      bad: [
        'ui/column (gap medium)',
        '  ui/text-field "Name" (16 below)',
        '  ui/text-field "Email" (24 below)',
        '  ui/checkbox "Send a welcome message"',
      ].join('\n'),
    },
    'spacing.screen-margin': {
      why: 'Content that is closer to one side of the screen than the other looks cut off and makes the person suspect that something is hidden past the edge. A margin that changes from one view to the next makes the person re-orient on every view. A margin that is too small also makes content hard to tap near the edge of the screen.',
      check:
        'Measure the distance from the left and the right edge of the container to the content of the screen: both must be equal and must match the screen margin of the container class (`compact` below 600, `medium` below 840, `expanded` from 840). Read the margin with `get_design_guidance` and look at its `source`. When the source is `unknown`, ask for the margin or compare the screens that already exist: the value they share is the margin. When the source is the neutral `default`, apply it and say it is a default. The library could declare the margin of each class. The server checks this: `audit_container` reports it as `edge-crowded`.',
      good: [
        'ui/screen (Phone 360 wide, compact)',
        '  ui/app-bar "Team"',
        '  ui/column (16 left and 16 right of the screen)',
        '    ui/search-field "Search members"',
        '    ui/list-item "Amara Okafor" (subtitle "Owner")',
      ].join('\n'),
      bad: [
        'ui/screen (Phone 360 wide, compact)',
        '  ui/app-bar "Team"',
        '  ui/column (16 left and 4 right of the screen)',
        '    ui/search-field "Search members"',
        '    ui/list-item "Amara Okafor" (subtitle "Owner")',
      ].join('\n'),
    },
    'spacing.padding-contains': {
      why: 'When a container has less padding than the gap between its children, the content sits closer to the container edge than to its own neighbors. The person then reads the outer edge as a separator and the group looks squeezed into its box. The result is a card that feels cramped and hard to read.',
      check:
        'For each container with a visible surface (a `card`, a `section`, a list), compare its `padding` with its `gap`. The padding on every side must be greater than or equal to the gap. Also measure the real distance from the children to the container edge on the rects: it must not be smaller than the distance between two children.',
      good: [
        'ui/card (padding medium = 16)',
        '  ui/column (gap small = 8)',
        '    ui/text "Amara Okafor" (role title)',
        '    ui/text "Owner" (role caption)',
      ].join('\n'),
      bad: [
        'ui/card (padding 4)',
        '  ui/column (gap large = 24)',
        '    ui/text "Amara Okafor" (role title)',
        '    ui/text "Owner" (role caption)',
      ].join('\n'),
    },
    'spacing.edge-clearance': {
      why: 'Text that touches the edge of its surface is hard to read and looks clipped, so the person may miss the first or last letters. A control that touches the edge is also hard to tap without hitting the neighbor surface by mistake. A little clear space keeps content and surface apart.',
      check:
        'For every text and control, measure the distance from its rect to the edge of the surface that holds it (the container, the card, the banner or the bar). No distance may be 0, and the smallest should be a step of the spacing scale. Look for it first in banners, chips, buttons and list rows, where a label often sits flush against the border in `render_container`.',
      good: [
        'ui/banner (tone error; message "Couldn\'t load the team. Check your connection and try again."; padding 12, so the message is 12 from every edge)',
        'ui/button "Try again" (secondary)',
      ].join('\n'),
      bad: [
        'ui/banner (tone error; message "Couldn\'t load the team. Check your connection and try again."; padding 0, so the message is 0 from every edge)',
        'ui/button "Try again" (secondary)',
      ].join('\n'),
    },
    'spacing.vertical-rhythm': {
      why: 'When every section is separated by a different amount, the person cannot learn what a bigger or smaller break means and has to reread the screen to find its structure. A few repeated gaps make the screen predictable, so the eye jumps from one section to the next with no effort.',
      check:
        'Collect the vertical gaps that separate the sections of the screen (the `gap` of the main column and the space between section containers). Count the different values: there must be at most three. If you find four or more, merge the values that are close (for example 22 and 24) to one step of the spacing scale. Read the result in `render_container`: the sections should fall into a steady pattern.',
      good: [
        'ui/column (every gap between sections is 24)',
        '  ui/section "Members" (title)',
        '  ui/section "Pending invitations" (title; 24 below the previous section)',
        '  ui/section "Invite member" (title; 24 below the previous section)',
        '  ui/section "Roles" (title; 24 below the previous section)',
        '  ui/button "Invite member" (primary; 24 below the previous section)',
      ].join('\n'),
      bad: [
        'ui/column (the gaps between sections are 12, 16, 20 and 32)',
        '  ui/section "Members" (title)',
        '  ui/section "Pending invitations" (title; 12 below the previous section)',
        '  ui/section "Invite member" (title; 16 below the previous section)',
        '  ui/section "Roles" (title; 20 below the previous section)',
        '  ui/button "Invite member" (primary; 32 below the previous section)',
      ].join('\n'),
    },
  },
};
