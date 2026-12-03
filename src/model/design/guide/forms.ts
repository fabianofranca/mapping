import type { TopicGuide } from './index';

export const FORMS_GUIDE: TopicGuide = {
  summary:
    'A form is a conversation: the screen asks, the person answers, and the screen says whether it understood. Fields that lose their label, errors that name no cause, or a submit action in the wrong place make the person guess, and a guess in a form means wrong data or an abandoned task. Label every field, order them the way the person thinks and put each message where the eye already is.',
  rules: {
    'forms.visible-label': {
      why: 'A placeholder disappears when the person starts typing, so someone who is interrupted or reviews the form later cannot tell what a field was for. People who use magnifiers, and anyone with a memory difficulty, lose the question altogether. A label that stays visible keeps the purpose of the field in front of the person.',
      check:
        'Read each `ui/text-field` of the form with `get_marking`: its `label` field must be filled with the question ("Name", "Email"), and `placeholder` only an example of the format at most. Draw the container with `render_container` and confirm that a label shows above or beside every field while it holds a value. A field with an empty `label` and only a `placeholder` fails, and so does a label that only exists in an annotation\'s `accessibility` data.',
      reference: 'WCAG 2.2 — 3.3.2 Labels or Instructions, A',
      good: [
        'ui/column (gap small)',
        '  ui/text-field (label "Name"; placeholder "Amara Okafor")',
        '  ui/text-field (label "Email"; placeholder "name@company.com")',
        'ui/button "Invite member" (primary)',
      ].join('\n'),
      bad: [
        'ui/column (gap small)',
        '  ui/text-field (label empty; placeholder "Name")',
        '  ui/text-field (label empty; placeholder "Email")',
        'ui/button "Invite member" (primary)',
      ].join('\n'),
    },
    'forms.error-identified': {
      why: 'A red outline or a general "Something went wrong" tells the person that a field failed but not which one or why. People who cannot tell colors apart, or who use a screen reader, may not notice it at all. Text next to the field, saying what is wrong and how to fix it, lets the person correct it on the first try.',
      check:
        'Set the `error` of the field and read the result with `render_container`: the message must sit next to the same field, in text and not only in color, and must say both the cause and the fix ("Enter an email like name@company.com"). A single `ui/banner` at the top for every field fails when it does not name the field. The field must also carry the error in its accessibility data, so a screen reader announces it with the field.',
      reference: 'WCAG 2.2 — 3.3.1 Error Identification, A',
      good: [
        'ui/column (gap small)',
        '  ui/text-field (label "Name"; value "Jonas Berg")',
        '  ui/text-field (label "Email"; value "jonas.berg"; error "Enter a full address, like jonas@company.com")',
        'ui/button "Invite member" (primary)',
      ].join('\n'),
      bad: [
        'ui/column (gap small)',
        '  ui/text-field (label "Name"; value "Jonas Berg")',
        '  ui/text-field (label "Email"; value "jonas.berg"; red outline only; no error text)',
        'ui/button "Invite member" (primary)',
      ].join('\n'),
    },
    'forms.grouped-ordered': {
      why: 'A form that jumps between subjects makes the person look for the next field and return to a topic they already left. Fields that belong together, in the order the person would say them aloud, are filled faster and with fewer omissions. A scattered order also hides which fields are optional extras.',
      check:
        'Read the fields of the form in reading order (top to bottom in the marking rects) and name the subject of each. Fields about the same subject must be next to each other and separated from other subjects by a `gap` of `space-24` or a `ui/section` title. The order must follow the person\'s thinking: who they are (Name, Email) first, then the choices (role), then the options ("Send a welcome message"). It passes when no subject is split by another.',
      good: [
        'ui/column (gap large)',
        '  ui/section (title "Who")',
        '    ui/text-field (label "Name")',
        '    ui/text-field (label "Email")',
        '  ui/section (title "Role")',
        '    ui/chip "Designer" (selected on)',
        '    ui/chip "Engineer" (selected off)',
        '  ui/checkbox (label "Send a welcome message"; checked on)',
      ].join('\n'),
      bad: [
        'ui/column (gap large)',
        '  ui/text-field (label "Name")',
        '  ui/checkbox (label "Send a welcome message"; checked on)',
        '  ui/chip "Designer" (selected on)',
        '  ui/text-field (label "Email")',
        '  ui/chip "Engineer" (selected off)',
      ].join('\n'),
    },
    'forms.required-marked': {
      why: 'If the person cannot tell which fields must be filled, they either skip one and see the form rejected, or spend time on fields that did not matter. Two ways of marking in one form make it worse, because the person has to learn each one. One mark used across the whole form is understood at once.',
      check:
        'List the fields and read how each is marked: a suffix in the label such as "(optional)", or an asterisk with a legend. Within one form the same method must be used for every field, and a legend must explain a symbol. Compare the `label` fields of the `ui/text-field`s: "Name *" with an asterisk and "Job title (optional)" with a suffix, in one form, fail. Unmarked fields are fine when a legend says that fields are required unless marked optional. It passes when one convention covers the whole form.',
      good: [
        'ui/column (gap small)',
        '  ui/text (role caption; "All fields are required unless marked optional")',
        '  ui/text-field (label "Name")',
        '  ui/text-field (label "Email")',
        '  ui/text-field (label "Job title (optional)")',
      ].join('\n'),
      bad: [
        'ui/column (gap small)',
        '  ui/text-field (label "Name *")',
        '  ui/text-field (label "Email"; marked required with a red dot)',
        '  ui/text-field (label "Job title (optional)")',
        '  ui/text-field (label "Phone"; no mark at all)',
      ].join('\n'),
    },
    'forms.helper-under-field': {
      why: 'Help that sits far from its field is easy to miss or to read for the wrong field. When the error appears in a different place from the helper, the person has to look for it, and a field that jumps loses their position. Keeping both in the same spot under the field means the eye already is where the message arrives.',
      check:
        'Read the `helper` and the `error` fields of the `ui/text-field`: they are drawn under the field, and the error replaces the helper in the same space. Do not place helper text as a separate `ui/text` above the field or far below, and do not draw both at once in two different places. Draw the container with and without the `error` using `render_container` and compare: the field below must not move, or the space must be reserved.',
      good: [
        'ui/column (gap small)',
        '  ui/text-field (label "Name")',
        '  ui/text-field (label "Email"; helper "We send the invitation here")',
        'ui/button "Invite member" (primary)',
      ].join('\n'),
      bad: [
        'ui/column (gap small)',
        '  ui/text-field (label "Name")',
        '  ui/text (role caption; "We send the invitation here"; placed above the field)',
        '  ui/text-field (label "Email")',
        '  ui/text (role caption; error text shown at the end of the form)',
        'ui/button "Invite member" (primary)',
      ].join('\n'),
    },
    'forms.primary-at-end': {
      why: 'People work through a form from top to bottom, and the action that sends it is where they expect to arrive last. A primary action above the fields, or in the middle, can be pressed before the form is filled or can be missed at the end. Putting it after the last field matches the order of the task.',
      check:
        'Find the primary action of the form in the library value `actions.primary` (read it with `get_design_guidance` and look at its `source`). If the source is `unknown` or the neutral `default`, do not guess: ask which action is the primary one, or count only what is drawn (the `ui/button` with `variant` primary), and the library could declare it. Then compare the marking rects: the action must be below the last field, in reading order, and close after it (for example a `gap` of `space-24`). Fields that follow the action fail.',
      good: [
        'ui/column (gap small)',
        '  ui/text-field "Name"',
        '  ui/text-field "Email"',
        '  ui/checkbox "Send a welcome message"',
        'ui/button "Invite member" (primary; 24 below the column)',
      ].join('\n'),
      bad: [
        'ui/column (gap small)',
        '  ui/text-field "Name"',
        '  ui/button "Invite member" (primary; between the fields)',
        '  ui/text-field "Email"',
        '  ui/checkbox "Send a welcome message"',
      ].join('\n'),
    },
  },
};
