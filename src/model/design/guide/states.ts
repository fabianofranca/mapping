import type { TopicGuide } from './index';

export const STATES_GUIDE: TopicGuide = {
  summary:
    'A view with data is only one of several moments the person will see: before the data arrives, with nothing in it, when it fails, and when only part of it loaded. If only the happy moment is drawn, the others show up as a blank area or a frozen spinner, and the person thinks the product is broken. Draw every state, and let each one say what is going on and what to do next.',
  rules: {
    'states.covered': {
      why: 'When the list of members is still loading, empty or failed, a view designed only for data shows a blank page, and the person cannot tell waiting from broken. A missing success state leaves them unsure whether their invite went through. Each state drawn in advance tells the person which of these moments they are in.',
      check:
        'For each view that shows data, look for a container or a variant for every state: empty (`ui/empty-state`), loading (`ui/skeleton` or `ui/progress`), error (`ui/banner` with tone error), partial (some rows, a notice that more is loading or missing) and success (a confirmation such as a `ui/banner` with tone success). Use `list_markings` on the containers of the screen and compare against the five. It passes when all five exist for the Team list, or when the missing ones are justified in the view.',
      good: [
        'ui/screen (Team; five containers, one per state)',
        '  ui/list (data: Amara Okafor, Jonas Berg, Lucia Torres)',
        '  ui/empty-state (title "No members yet"; message "Invite people to start working together.")',
        '  ui/skeleton (lines 3; loading)',
        '  ui/banner (tone error; message "Couldn\'t load the team. Check your connection and try again.")',
        '  ui/banner (tone success; message "Invitation sent to Jonas Berg")',
      ].join('\n'),
      bad: [
        'ui/screen (Team; one container only)',
        '  ui/list (data: Amara Okafor, Jonas Berg, Lucia Torres)',
        '  ui/text (role caption; no empty, loading, error, partial or success container exists)',
      ].join('\n'),
    },
    'states.next-step': {
      why: 'An empty or failed view that only says "Nothing here" leaves the person with a dead end: they do not know whether it is normal, their fault or temporary. A line that says what happened and a button that moves forward gives them a way out. Without it they leave, or they retry blindly.',
      check:
        'Read the `ui/empty-state` and the error `ui/banner` of the view. Each must contain a sentence that says what happened ("No members yet", "Couldn\'t load the team") and an action that moves forward: a `ui/button` in the `action` slot of the empty state ("Invite member"), or a "Try again" button next to the error. A state with a title and no action fails, and so does a message that blames the person without a fix.',
      good: [
        'ui/empty-state (title "No members yet"; message "Invite people to start working together.")',
        '  ui/button "Invite member" (primary; in the action slot)',
        'ui/banner (tone error; message "Couldn\'t load the team. Check your connection and try again.")',
        'ui/button "Try again" (secondary)',
      ].join('\n'),
      bad: [
        'ui/empty-state (title "Nothing here"; message "No data.")',
        'ui/banner (tone error; message "Error 500")',
      ].join('\n'),
    },
    'states.disabled-vs-hidden': {
      why: 'A control that is missing without explanation makes the person look for it, while a disabled one tells them it exists and is not available now. The reverse also hurts: showing an action that never applies to this person, such as "Remove member" for a read-only viewer, invites taps that lead nowhere. Using each state for its meaning keeps the screen honest about what can be done.',
      check:
        'List the actions that depend on a condition. If they apply to this person later (an "Invite member" button until the name and email are filled), draw them with `state` disabled and keep them in place. If they never apply to this role or context (a "Remove member" action for a person without that right), leave them out. Check the `state` field of every `ui/button`: a disabled control with no way to enable it fails, and a hidden one that the person is waiting for fails too.',
      good: [
        'ui/column (gap small; role: viewer, cannot remove members)',
        '  ui/text-field (label "Name"; value empty)',
        '  ui/text-field (label "Email"; value empty)',
        'ui/button "Invite member" (primary; state disabled until Name and Email are filled)',
        'ui/text (role caption; no "Remove member" action is drawn for a viewer)',
      ].join('\n'),
      bad: [
        'ui/column (gap small; role: viewer, cannot remove members)',
        '  ui/text-field (label "Name"; value empty)',
        '  ui/text-field (label "Email"; value empty)',
        'ui/text (role caption; no "Invite member" action is drawn, the person must guess why)',
        'ui/button "Remove member" (secondary; state disabled; never applies to a viewer)',
      ].join('\n'),
    },
  },
};
