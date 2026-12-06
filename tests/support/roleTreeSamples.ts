import type { RoleNode } from '../../src/model';

// The four sample role trees of stage #3591 (decision 25), used on both shared libraries of #3584. No sample
// names a library or shows a case of the screen-quality benchmark: they use the neutral vocabulary of the
// roles and the component kinds.

/** 1. Team by roles. */
export const TEAM_BY_ROLES: RoleNode = {
  kind: 'screen',
  children: [
    { kind: 'app-bar' },
    { role: 'searchbox' },
    {
      kind: 'list',
      children: [{ kind: 'list-item' }, { kind: 'list-item' }, { kind: 'list-item' }],
    },
    { role: 'button', emphasis: 'high' },
  ],
};

/** 2. Team with substitutes: the roles a library may lack carry an `otherwise`. */
export const TEAM_WITH_SUBSTITUTES: RoleNode = {
  kind: 'screen',
  children: [
    { kind: 'app-bar' },
    { role: 'searchbox', otherwise: [{ role: 'textbox' }] },
    {
      kind: 'list',
      otherwise: [{ kind: 'column' }],
      children: [{ kind: 'list-item' }, { kind: 'list-item' }, { kind: 'list-item' }],
    },
    { role: 'button', emphasis: 'high' },
  ],
};

/** 3. Deep: five levels, each inside the one before. */
export const DEEP: RoleNode = {
  kind: 'screen',
  children: [
    {
      kind: 'section',
      children: [
        {
          kind: 'card',
          children: [
            {
              kind: 'row',
              children: [
                { role: 'button', emphasis: 'high' },
                { role: 'button', emphasis: 'low' },
              ],
            },
          ],
        },
      ],
    },
  ],
};

/** 4. With a given type: sample 1 with the list items written as the library's own type, and one unknown. */
export function withGivenType(listItemType: string): RoleNode {
  return {
    kind: 'screen',
    children: [
      { kind: 'app-bar' },
      { role: 'searchbox' },
      {
        kind: 'list',
        children: [
          { type: listItemType },
          { type: listItemType },
          { type: listItemType },
          { type: 'nope' },
        ],
      },
      { role: 'button', emphasis: 'high' },
    ],
  };
}
