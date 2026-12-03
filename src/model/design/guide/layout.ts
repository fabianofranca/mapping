import type { TopicGuide } from './index';

const lines = (...l: string[]) => l.join('\n');

export const LAYOUT_GUIDE: TopicGuide = {
  summary:
    'Layout decides how a screen fits the container it is shown in, and what stays put while the rest moves. A phone layout pasted on a wide container leaves long lines and empty sides, and controls that are too small or too close are missed by a finger. Fixed bars and a scrolling content keep the person oriented and the main action in reach.',
  rules: {
    'layout.per-container-class': {
      why: 'A layout built for a narrow container looks lost when it is stretched over a wide one. Lines run too long, controls spread far apart, and the person has to move the eyes and the pointer across empty space. A wide container has room for more, such as a list beside its detail, and wastes it when it only scales up.',
      check:
        'Compare the containers of the project by class: `compact` (below 600), `medium` (below 840) and `expanded`. Each class must have its own arrangement of the same content, not the same column scaled up. Use `render_container` on a `Phone` (360 x 800) and a `Desktop` (1280 x 800) and check that the wide one uses its width, for example with a row of two parts.',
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
        'In a container of class `expanded`, measure the width of each text block in its rect. A width of 720 units or less passes. A text block wider than 720 fails: set a maximum width and center or align the block, leaving the rest as margin or a side area.',
      good: lines(
        'ui/screen (Desktop 1280 x 800)',
        '  ui/column (gap medium; centered; width 720)',
        '    ui/text "About the team" (role title)',
        '    ui/text (role body; width 720)',
      ),
      bad: lines(
        'ui/screen (Desktop 1280 x 800)',
        '  ui/column (gap medium; width 1280)',
        '    ui/text "About the team" (role title)',
        '    ui/text (role body; width 1280)',
      ),
    },
    'layout.touch-target': {
      why: 'A target that is too small is hard to hit with a finger, a pointer or a tremor, so people tap the wrong thing or give up. Two small targets with no gap between them make the wrong tap even more likely. The target is at least 24 by 24 units, or the minimum the library declares.',
      check:
        "Read the rect of every control that can be tapped. The library's `accessibility.touchTarget` is where a library declares its own minimum; the rule uses it when it exists and 24 by 24 otherwise. Run the accessibility audit: `touch-target-small` marks a target below the minimum and `touch-target-overlap` marks two targets that overlap or touch with no gap. Enlarge the target or its hit area, or add a gap, until both codes are gone.",
      good: lines(
        'ui/row (gap small)',
        '  ui/link "Edit" (28 tall)',
        '  ui/link "Remove" (28 tall)',
      ),
      bad: lines(
        'ui/row (gap none)',
        '  ui/link "Edit" (20 tall)',
        '  ui/link "Remove" (20 tall)',
      ),
      reference: 'WCAG 2.2 — 2.5.8 Target Size (Minimum), AA',
    },
    'layout.scroll-and-fixed': {
      why: 'When the bars scroll away with the content, the person loses the title and the navigation and must scroll back to move on. When the primary action scrolls away, it becomes hard to find on a long list. Bars and the main action that stay in place are always within reach.',
      check:
        'Check where each element lives in the `ui/screen`. The `ui/app-bar` must be in the `top` slot and the `ui/nav-bar` in the `bottom` slot, which do not scroll, and the list must be in the `content` slot, which scrolls. A primary action that must stay visible goes in the `bottom` slot or in a `ui/floating-action`. Fail a screen where a bar sits inside the scrolling content.',
      good: lines(
        'ui/screen (Phone 360 x 800)',
        '  ui/app-bar (slot top; title "Team")',
        '  ui/list (slot content; scrolls)',
        '    ui/list-item "Amara Okafor"',
        '  ui/nav-bar (slot bottom; items Home, Team, Settings; active Team)',
      ),
      bad: lines(
        'ui/screen (Phone 360 x 800)',
        '  ui/list (slot content; scrolls)',
        '    ui/app-bar (inside the list, scrolls away; title "Team")',
        '    ui/list-item "Amara Okafor"',
        '    ui/nav-bar (inside the list, scrolls away; items Home, Team, Settings; active Team)',
      ),
    },
  },
};
