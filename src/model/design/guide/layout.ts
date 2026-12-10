import type { TopicGuide } from './index';

const lines = (...l: string[]) => l.join('\n');

export const LAYOUT_GUIDE: TopicGuide = {
  summary:
    'Layout decides how a screen fits the container it is shown in, and what stays put while the rest moves. A phone layout pasted on a wide container leaves long lines and empty sides, and controls that are too small or too close are missed by a finger. Fixed bars and a scrolling content keep the person oriented and the main action in reach.',
  rules: {
    'layout.per-container-class': {
      why: 'A layout built for a narrow container looks lost when it is stretched over a wide one. Lines run too long, controls spread far apart, and the person has to move the eyes and the pointer across empty space. A wide container has room for more, such as a list beside its detail, and wastes it when it only scales up.',
      check:
        'Compare the containers of the project by the classes the library declares (in the test library `ui`: `compact` below 600, `medium` below 840 and `expanded`). Each class must have its own arrangement of the same content, not the same column scaled up. Use `render_container` on a `Phone` (360 x 800) and a `Desktop` (1280 x 800) and check that the wide one uses its width, for example with a row of two parts.',
      good: lines(
        'ui/screen (Desktop 1280 x 800)',
        '  ui/row (gap large)',
        '    ui/list (Team members; width 420)',
        '    ui/card (member profile; width 720)',
      ),
      bad: lines(
        'ui/screen (Desktop 1280 x 800)',
        '  ui/column (gap medium; width 1280)',
        '    ui/list (Team members; the phone layout stretched to 1280)',
        '    ui/button "Invite member" (width 1240)',
      ),
    },
    'layout.max-content-width': {
      why: 'On a wide container, text that fills the whole width makes lines of well over 100 characters. The eye loses its place when it goes back to the start of the next line, so reading is slow and tiring. Limiting the width of the text content keeps lines in a comfortable length.',
      check:
        'In a container of the widest class of the library (`expanded` in `ui`), measure the width of each text block in its rect. A width of 720 units or less passes. A text block wider than 720 fails: set a maximum width and center or align the block, leaving the rest as margin or a side area. 720 is a ceiling: if `typography.line-length` applies, a narrower width may be needed.',
      good: lines(
        'ui/screen (Desktop 1280 x 800)',
        '  ui/column (gap medium; centered; width 560)',
        '    ui/text "About the team" (role title)',
        '    ui/text (role body; width 560)',
      ),
      bad: lines(
        'ui/screen (Desktop 1280 x 800)',
        '  ui/column (gap medium; width 1280)',
        '    ui/text "About the team" (role title)',
        '    ui/text (role body; width 1280)',
      ),
    },
    'layout.touch-target': {
      why: 'A target that is too small is hard to hit with a finger, a pointer or a tremor, so people tap the wrong thing or give up. Two small targets with no gap between them make the wrong tap even more likely. A target of 24 by 24 units, or the larger minimum the library declares, leaves room for the finger.',
      check:
        "Read the rect of every control that can be tapped. The library's `accessibility.touchTarget` is where a library declares its own minimum; the rule uses it when it exists and 24 by 24 otherwise. Run the accessibility audit: `touch-target-small` marks a target below the minimum. When the library accepts spacing, an undersized target passes only if a circle of the minimum, centered on it, touches no other target. `touch-target-overlap` marks two enlarged hit areas that overlap. Enlarge the target, add a gap, or shrink the hit area until the codes are gone.",
      good: lines(
        'ui/row (gap small)',
        '  ui/link "Edit" (28 tall, 40 wide)',
        '  ui/link "Remove" (28 tall, 56 wide)',
      ),
      bad: lines(
        'ui/row (gap none)',
        '  ui/link "Edit" (20 tall, 40 wide)',
        '  ui/link "Remove" (20 tall, 56 wide)',
      ),
      reference: 'WCAG 2.2 — 2.5.8 Target Size (Minimum), AA',
    },
    'layout.scroll-and-fixed': {
      why: 'When the bars scroll away with the content, the person loses the title and the navigation and must scroll back to move on. When the primary action scrolls away, it becomes hard to find on a long list. Bars and the main action that stay in place are always within reach.',
      check:
        'Check where each element lives in the screen. In the test library `ui`, the app bar must be in the `top` slot and the navigation bar in the `bottom` slot, which do not scroll, and the list must be in the `content` slot, which scrolls. A primary action that must stay visible goes in a fixed bar or in a floating action, never as the last row of a long list. Fail a screen where a bar or the primary action sits inside the scrolling content.',
      good: lines(
        'ui/screen (Phone 360 x 800)',
        '  ui/app-bar (slot top; title "Team")',
        '  ui/list (slot content; scrolls)',
        '    ui/list-item "Amara Okafor"',
        '  ui/floating-action (floats over the content and stays in place; icon add, label "Invite member")',
        '  ui/nav-bar (slot bottom; items Home, Team, Settings; active Team)',
      ),
      bad: lines(
        'ui/screen (Phone 360 x 800)',
        '  ui/app-bar (slot top; title "Team")',
        '  ui/list (slot content; scrolls)',
        '    ui/list-item "Amara Okafor"',
        '    ui/button "Invite member" (last row of the long list, scrolls away)',
        '  ui/nav-bar (slot bottom; items Home, Team, Settings; active Team)',
      ),
    },
    'layout.no-overlap': {
      why: 'When two siblings cover part of each other, the one underneath is cut off, its text is hidden and a tap may reach the wrong control. It also looks like a mistake, because the layout no longer shows which part belongs where. A part that must sit over others, such as a floating action, is placed over them on purpose and kept apart from the flow.',
      check:
        'Compare the rectangles of the components that share a parent and a slot, in the units of the container. Two siblings overlap when their rectangles intersect by more than 1 unit (the `tolerance` the library can change) on both axes: a touch of 1 unit passes. Run `audit_container`: `overlap` lists each pair with the size of the intersection. A component that floats over the others on purpose is anchored or decorative and is not counted, and neither are the children of a slot the library lays out with no layout of its own. Move the pair apart, or shrink one, until the codes are gone.',
      good: lines(
        'ui/screen (Phone 360 x 800)',
        '  ui/list (slot content; Team members)',
        '    ui/list-item "Amara Okafor" (y 0, 56 tall)',
        '    ui/list-item "Bruno Lima" (y 56, 56 tall)',
        '  ui/floating-action (floats over the content on purpose; icon add, label "Invite member")',
      ),
      bad: lines(
        'ui/screen (Phone 360 x 800)',
        '  ui/list (slot content; Team members)',
        '    ui/list-item "Amara Okafor" (y 0, 56 tall)',
        '    ui/list-item "Bruno Lima" (y 40, 56 tall; covers the last 16 units of the first row)',
      ),
    },
  },
};
