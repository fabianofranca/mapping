import type { TopicGuide } from './index';

export const ALIGNMENT_GUIDE: TopicGuide = {
  summary:
    'Alignment gives the eye straight lines to follow down a screen. When edges wander by a few units, the person feels the screen is unstable and reads more slowly. Shared edges also show which items belong to the same column or the same row.',
  rules: {
    'alignment.one-start-edge': {
      why: 'The eye scans a column along its start edge. When items start at different positions, the person has to search for the beginning of each line, reads more slowly and may skip a field. A shared edge makes a column quick to scan.',
      check:
        'For each column, read the left edge (the right edge in a right-to-left language) of every child rect. They must all be the same value. Look at the text, the fields and the buttons together: a button that starts 8 units further in than the field above it fails. Compare them in `render_container` along an imaginary vertical line.',
      good: [
        'ui/column (gap medium; all children start at x 16)',
        '  ui/text "Invite member" (role title)',
        '  ui/text-field "Name"',
        '  ui/text-field "Email"',
        '  ui/button "Invite member" (primary)',
      ].join('\n'),
      bad: [
        'ui/column (gap medium)',
        '  ui/text "Invite member" (role title; starts at x 16)',
        '  ui/text-field "Name" (starts at x 16)',
        '  ui/text-field "Email" (starts at x 28)',
        '  ui/button "Invite member" (primary; starts at x 16)',
      ].join('\n'),
    },
    'alignment.near-miss': {
      why: 'Edges that miss each other by a few units look like a mistake, not a choice, so the screen feels sloppy and the person cannot tell whether the offset means something. These small gaps are also too small to mean anything, so they only add noise to the eye.',
      check:
        'Compare the edges of neighboring markings (start, end, top, bottom) on their rects. When two edges are 1, 2 or 3 units apart, make them equal. A distance of 0 passes, and a distance above 3 is a deliberate offset and passes too. Check the list rows, the fields and the buttons in `render_container` for edges that almost line up. The server checks this: `audit_container` reports it as `alignment-near-miss`.',
      good: [
        'ui/column (gap medium)',
        '  ui/text-field "Name" (starts at x 16; ends at x 344)',
        '  ui/text-field "Email" (starts at x 16; ends at x 344)',
        '  ui/button "Invite member" (primary; starts at x 16; ends at x 344)',
      ].join('\n'),
      bad: [
        'ui/column (gap medium)',
        '  ui/text-field "Name" (starts at x 16; ends at x 344)',
        '  ui/text-field "Email" (starts at x 16; ends at x 342)',
        '  ui/button "Invite member" (primary; starts at x 16; ends at x 341)',
      ].join('\n'),
    },
    'alignment.center-short-only': {
      why: 'Centered text has a ragged start edge on every line, so the person has to hunt for the beginning of each line. This is fine for one or two short lines and tiring for a paragraph. Long centered text is slower to read, because every line starts in a different place.',
      check:
        'For each text with centered alignment, count its lines at the width it gets in the container. Two lines or fewer may stay centered. Text of more than two lines must align to the start. Check the empty state and the banners first, since their message is often centered and long.',
      good: [
        'ui/empty-state (centered; title "No members yet", 1 line; message "Invite people to start working together.", 2 lines)',
        '  ui/button "Invite member" (primary; slot action)',
      ].join('\n'),
      bad: [
        'ui/empty-state (centered; title "No members yet", 1 line; message "Invite people to start working together. Members can see the list, search it and open any profile. Owners can also change roles.", 4 lines)',
        '  ui/button "Invite member" (primary; slot action)',
      ].join('\n'),
    },
    'alignment.baseline': {
      why: 'Text of different sizes placed side by side that does not share a baseline looks like it is falling or floating, and the person reads the row as two unrelated pieces. An icon that is not centered on its label looks like it belongs to another row. A steady line makes a row easy to read as one thing.',
      check:
        'For each row, find the texts and compare the baseline of each text (the line the letters sit on). They must share one baseline. For icons and controls (an `icon`, an `icon-button`, a `button`, a `switch`), compare the vertical center of each with the center of the row: they must be equal. Check the app bar and the list rows first, and look at them in `render_container`.',
      good: [
        'ui/row (gap small)',
        '  ui/text "Team" (role title; baseline at y 32)',
        '  ui/text "3 members" (role caption; baseline at y 32)',
        '  ui/icon-button (icon add, label "Invite member"; centered on the row)',
      ].join('\n'),
      bad: [
        'ui/row (gap small)',
        '  ui/text "Team" (role title; baseline at y 32)',
        '  ui/text "3 members" (role caption; baseline at y 24)',
        '  ui/icon-button (icon add, label "Invite member"; 6 below the center of the row)',
      ].join('\n'),
    },
  },
};
