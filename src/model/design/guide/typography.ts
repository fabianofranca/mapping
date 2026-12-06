import type { TopicGuide } from './index';

const lines = (...l: string[]) => l.join('\n');

export const TYPOGRAPHY_GUIDE: TopicGuide = {
  summary:
    'Typography is how text is sized, set and measured so that people can read it and tell what matters. A screen that invents sizes, runs lines too long, shrinks text or shouts in capitals makes people squint, lose their place and miss the title among the details. The library declares a small set of type roles; the screen picks from them instead of making new styles.',
  rules: {
    'typography.roles-only': {
      why: 'Text that does not use a type role of the library has a size nobody chose on purpose. Two lines that mean the same thing then look different, and the person cannot tell a title from a detail by its size. When the library later changes its roles, the invented text stays behind and the screen looks broken.',
      check:
        "Read `get_design_guidance` for `typography.roles` and note its source. Open each text and each text value of a component, and check that its `role` (in the test library `ui`: display, title, body, label or caption) is one of the library's roles and that no size is typed by hand. If the source is `unknown`, do not guess the roles: ask for them, or count only the sizes that are on the screen, and say that the library could declare its roles. If the source is the neutral `default`, compare against those roles and say so in the rationale. The server checks this: `audit_container` reports it as `type-scale`.",
      good: lines(
        'ui/screen (Phone 360 x 800)',
        '  ui/app-bar (title "Team")',
        '  ui/column (gap medium)',
        '    ui/text "Members" (role title)',
        '    ui/text "Amara Okafor" (role body)',
        '    ui/text "Owner" (role caption)',
      ),
      bad: lines(
        'ui/screen (Phone 360 x 800)',
        '  ui/app-bar (title "Team")',
        '  ui/column (gap medium)',
        '    ui/text "Members" (size 23, no role)',
        '    ui/text "Amara Okafor" (role body)',
        '    ui/text "Owner" (role caption)',
      ),
    },
    'typography.max-sizes': {
      why: 'Every extra text size asks the person to work out what it means. With many sizes nothing stands out, because everything is a little bigger or smaller than its neighbor. A screen with few sizes lets the eye jump straight to the title and then to the details.',
      check:
        "List the distinct sizes of the roles used by the texts on the screen, using the library's `typography.roles` from `get_design_guidance`. Count them: at most 4 passes, 5 or more fails. If the source of the roles is `unknown`, count the distinct sizes you can see on the screen itself and ask the owner which roles the library should declare. If the source is the neutral `default`, count with those roles and mention it. The server checks this: `audit_container` reports it as `type-scale`.",
      good: lines(
        'ui/screen (Phone 360 x 800)',
        '  ui/app-bar (title "Team")',
        '  ui/column (gap medium)',
        '    ui/text "Members" (role title)',
        '    ui/text "Amara Okafor" (role body)',
        '    ui/text "Owner" (role body)',
        '    ui/button "Invite member" (role label)',
      ),
      bad: lines(
        'ui/screen (Phone 360 x 800)',
        '  ui/app-bar (title "Team")',
        '  ui/column (gap medium)',
        '    ui/text "Members" (role display)',
        '    ui/text "3 people" (role title)',
        '    ui/text "Amara Okafor" (role body)',
        '    ui/text "Owner" (role caption)',
        '    ui/button "Invite member" (role label)',
      ),
    },
    'typography.line-length': {
      why: 'When a line of body text is too long, the eye loses the start of the next line after the return. When it is too short, the person reads in jerks and the text breaks into many small pieces. A line of 45 to 75 characters keeps the reading steady.',
      check:
        'Take a block of body text, such as a text with the body role, and divide its width by the width of an average character, or count the characters of one full line in `render_container`. A full line of 45 to 75 characters passes. A line above 75 is too long: narrow the column or set a maximum width. A line below 45 in a long paragraph is too short: widen the block.',
      good: lines(
        'ui/screen (Phone 360 x 800)',
        '  ui/column (gap medium)',
        '    ui/text "About the team" (role title)',
        '    ui/text (role body; about 55 characters per line; text "Amara leads the team and Jonas designs the screens we ship.")',
      ),
      bad: lines(
        'ui/screen (Phone 360 x 800)',
        '  ui/column (gap medium)',
        '    ui/text "About the team" (role title)',
        '    ui/text (role body; about 110 characters per line; text "Amara leads the team and Jonas designs the screens we ship, while Lucia builds them and keeps them running.")',
      ),
    },
    'typography.min-size': {
      why: 'Text below 12 units is hard to read, most of all for people with weak sight or on a screen in sunlight. They either strain to read it or skip it, and miss what it says. Small text that carries information, such as a price, a date or a warning, is the most costly to lose.',
      check:
        'Read the size of every text role used on the screen and the size of text set by hand. Any text a person is expected to read must be 12 units or more. Pure decoration, such as a watermark, is exempt. Fix a smaller one by moving it to a larger role, or by raising the role in the library. The server checks this: `audit_container` reports it as `text-too-small`.',
      good: lines(
        'ui/list (Team members)',
        '  ui/list-item "Amara Okafor" (subtitle "Owner"; subtitle size 12)',
        '  ui/divider',
        '  ui/list-item "Jonas Berg" (subtitle "Designer"; subtitle size 12)',
      ),
      bad: lines(
        'ui/list (Team members)',
        '  ui/list-item "Amara Okafor" (subtitle "Owner"; subtitle size 9)',
        '  ui/divider',
        '  ui/list-item "Jonas Berg" (subtitle "Designer"; subtitle size 9)',
      ),
    },
    'typography.no-long-caps': {
      why: 'Text in capitals has the same height for every letter, so words lose their shape and take longer to recognize. A long sentence in capitals is tiring to read and feels like shouting. A short label of up to three words in capitals is acceptable.',
      check:
        "Search the screen's texts for runs written all in capitals, including ones the library turns into capitals with a style. Count the words of each run. Up to 3 words passes; more than 3 fails. Rewrite the longer text in normal case.",
      good: lines(
        'ui/screen (Phone 360 x 800)',
        '  ui/column (gap medium)',
        '    ui/text "TEAM" (role label)',
        '    ui/text "Invite people to start working together." (role body)',
      ),
      bad: lines(
        'ui/screen (Phone 360 x 800)',
        '  ui/column (gap medium)',
        '    ui/text "TEAM" (role label)',
        '    ui/text "INVITE PEOPLE TO START WORKING TOGETHER" (role body)',
      ),
    },
  },
};
