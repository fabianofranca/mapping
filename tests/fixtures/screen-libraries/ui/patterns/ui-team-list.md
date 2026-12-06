# Team list

A screen that lists the members of a team, finds one by name and invites another. It is the Team screen of the library: an app bar, a search field, a list of members and one main action.

## What each part is for

- The app bar names the screen: "Team".
- The search field filters the members by name.
- The list shows one row per member, with a name, a role and a chevron that opens the member. A divider sits between two rows.
- The button "Invite member" is the one primary action of the screen.
- The navigation bar at the bottom keeps "Team" active.

## The states

- **Empty:** nobody is in the team yet. The list and the search give way to an empty state that explains what to do, with the invite button inside it.
- **Loading:** the members are on their way. The search field stays and a skeleton takes the place of the list.
- **Error:** the team could not be loaded. A banner says so and a secondary "Try again" button follows it.

Each state is a screen of its own: create it in a container linked to the main one with `variantOf`.
