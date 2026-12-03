import type { TopicGuide } from './index';

export const CONTENT_GUIDE: TopicGuide = {
  summary:
    'The words on a screen are part of its interface: a button label tells people what will happen, a title tells them where they are, and a value tells them a fact. Vague verbs, shouting capitals, two names for one thing and raw numbers make people hesitate before they tap and misread what they see. Consistent, plain wording lets people act without reading twice.',
  rules: {
    'content.verbs-on-actions': {
      why: 'A button labeled "OK" or "Submit" makes the person guess what happens next. On the invite form, someone unsure that "Submit" sends an invitation may tap it twice or avoid it. A verb that names the result, such as "Invite member", lets them act with confidence.',
      check:
        'Read the `label` of every `ui/button` and `ui/floating-action` on the screen. Each must start with a verb and name the result: "Save", "Invite member", "Try again". Labels such as "OK", "Yes", "Submit" or a lone noun fail. For an `ui/icon-button`, read the `label` that gives its accessible name and apply the same test.',
      good: [
        'ui/column (gap small)',
        '  ui/text-field "Name"',
        '  ui/text-field "Email"',
        'ui/button "Invite member" (primary)',
      ].join('\n'),
      bad: [
        'ui/column (gap small)',
        '  ui/text-field "Name"',
        '  ui/text-field "Email"',
        'ui/button "Submit" (primary)',
      ].join('\n'),
    },
    'content.sentence-case': {
      why: 'Text in all capitals is slower to read because every word has the same block shape. Capitals on every word of a label hide which words are names, so people stop on each one. Sentence case, with a capital only on the first word and on names, reads at normal speed.',
      check:
        'Read the `title` of the `ui/app-bar` and of every `ui/section`, the `label` of buttons, fields, chips and checkboxes, and the `text` of every `ui/text` with role title or label. Only the first word and proper names start with a capital. "Invite Member" and "INVITE MEMBER" fail; "Invite member" passes. Do not fix the case by a drawing effect: write the text in sentence case.',
      good: [
        'ui/app-bar "Team" (slot top)',
        'ui/section (title "Team members")',
        '  ui/chip "Designer" (selected)',
        '  ui/chip "Engineer"',
        'ui/button "Invite member" (primary)',
      ].join('\n'),
      bad: [
        'ui/app-bar "TEAM" (slot top)',
        'ui/section (title "Team Members")',
        '  ui/chip "Designer" (selected)',
        '  ui/chip "Engineer"',
        'ui/button "INVITE MEMBER" (primary)',
      ].join('\n'),
    },
    'content.same-term': {
      why: 'When the list says "Members", the button says "Invite user" and the empty state says "teammates", the person wonders whether these are three different things. They may search for a feature that already exists under another name. One name for one thing removes that doubt and makes support and documentation match the screen.',
      check:
        'List every noun that names a thing of the product across the screen: titles, labels, buttons, helper text and messages. The same thing must use the same word in all of them: "member" everywhere, not "member", "user" and "teammate". Compare also with the other views of the product and with the names of the types and fields that the library declares.',
      good: [
        'ui/app-bar "Team" (slot top)',
        'ui/list-item (title "Amara Okafor"; subtitle "Owner")',
        'ui/button "Invite member" (primary)',
        'ui/empty-state "No members yet" (shown instead of the list when it is empty; message "Invite people to start working together.")',
      ].join('\n'),
      bad: [
        'ui/app-bar "Team" (slot top)',
        'ui/list-item (title "Amara Okafor"; subtitle "Owner")',
        'ui/button "Add user" (primary; the list calls them members)',
        'ui/empty-state "No teammates yet" (shown instead of the list when it is empty; message "Invite people to start working together.")',
      ].join('\n'),
    },
    'content.formatted-values': {
      why: 'A raw timestamp such as 2026-12-03T14:05:00Z or a number such as 1234567.8 forces the person to decode it. They may read a date in the wrong order or miscount the digits of an amount. A value shaped for the reader, such as "3 Dec 2026" or "1,234,567.80", is understood at a glance.',
      check:
        "Read the `text`, `subtitle` and `value` of every marking that shows a number, a date, a time or an amount. Dates, times, quantities and money must follow the reader's locale: separators, month names and a currency symbol. An ISO timestamp, a long run of digits with no separator, or a float with many decimals fails. Send the formatted string, not the raw value, to the marking.",
      good: [
        'ui/list-item (title "Jonas Berg"; subtitle "Designer, joined 3 Dec 2026")',
        'ui/list-item (title "Lucia Torres"; subtitle "Engineer, 1,248 comments")',
      ].join('\n'),
      bad: [
        'ui/list-item (title "Jonas Berg"; subtitle "Designer, joined 2026-12-03T14:05:00Z")',
        'ui/list-item (title "Lucia Torres"; subtitle "Engineer, 1248.0000 comments")',
      ].join('\n'),
    },
  },
};
